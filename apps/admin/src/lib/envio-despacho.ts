import { and, eq, ne } from "drizzle-orm"
import { getDb } from "@/db"
import { shopEnvios, shopOrdersEntrega } from "@/db/shop-schema"
import { separarDireccion } from "@/lib/direccion-partes"
import { transporteDePedido } from "@/lib/envio-snapshot"
import type { PedidoRow } from "@/lib/pedidos-repo"
import { provinciaCanonica } from "@/lib/provincias"
import { resolverDestinoDeSitio } from "@/lib/shop-destino"
import { leerFilaShop } from "@/lib/shop-destino-db"

// Despacho de un pedido por un transportista (change `envios-multiproveedor`). El CRM lee `shop.envios` y arma el
// formulario; quien habla con el transportista y escribe la tabla es SIEMPRE el Shop donde se hizo el pedido:
//   POST  {shop}/api/internal/envios             → { estado, referencia, error }
//   PATCH {shop}/api/internal/envios/[pedidoId]  → { ok, tracking }

export type EstadoEnvio = "cargando" | "cargado" | "sin_confirmar" | "error"

/** Lo que el operador revisa antes de cargar. Todo texto: es un formulario. */
export interface FormularioDespacho {
  nombre: string
  telefono: string
  email: string
  calle: string
  altura: string
  piso: string
  depto: string
  ciudad: string
  /** `claveProvincia`. */
  provincia: string
  cp: string
  pesoG: string
  altoCm: string
  anchoCm: string
  largoCm: string
}

export interface DespachoDto {
  /** null = todavía no se cargó. */
  envio: {
    estado: EstadoEnvio
    referencia: string
    tracking: string | null
    error: string | null
    cargadoPor: string | null
    cargadoEn: string | null
  } | null
  /** Los datos del último intento o, si no hubo, los del pedido. */
  formulario: FormularioDespacho
  /** Algún peso o medida salió de los valores típicos de la categoría. */
  bultoEstimado: boolean
}

const obj = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {})
const txt = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "")

/** Datos guardados del intento anterior → formulario. */
function formularioDeDatos(datos: unknown): FormularioDespacho {
  const d = obj(datos)
  const [de, di, bu] = [obj(d.destinatario), obj(d.direccion), obj(d.bulto)]
  return {
    nombre: txt(de.nombre), telefono: txt(de.telefono), email: txt(de.email),
    calle: txt(di.calle), altura: txt(di.altura), piso: txt(di.piso), depto: txt(di.depto),
    ciudad: txt(di.ciudad), provincia: txt(di.provincia), cp: txt(di.cp),
    pesoG: txt(bu.pesoG), altoCm: txt(bu.altoCm), anchoCm: txt(bu.anchoCm), largoCm: txt(bu.largoCm),
  }
}

type PedidoDespacho = Pick<
  PedidoRow,
  | "id" | "envioMetodo" | "envioDetalle" | "contactoNombre" | "contactoTelefono" | "clienteEmail"
  | "entregaCiudad" | "entregaDireccion"
>

/** null = el pedido no va por un transportista. */
export async function leerDespacho(tenantId: string, pedido: PedidoDespacho): Promise<DespachoDto | null> {
  const transporte = transporteDePedido(pedido)
  if (!transporte) return null
  const [fila] = await getDb()
    .select()
    .from(shopEnvios)
    .where(and(eq(shopEnvios.tenantId, tenantId), eq(shopEnvios.orderId, pedido.id), ne(shopEnvios.estado, "reemplazado")))
    .limit(1)
  const [entrega] = await getDb()
    .select()
    .from(shopOrdersEntrega)
    .where(and(eq(shopOrdersEntrega.tenantId, tenantId), eq(shopOrdersEntrega.id, pedido.id)))
    .limit(1)
  const b = transporte.bulto
  return {
    envio: fila
      ? {
          estado: fila.estado as EstadoEnvio,
          referencia: fila.referencia,
          tracking: fila.tracking,
          error: fila.error,
          cargadoPor: fila.cargadoPor,
          cargadoEn: fila.cargadoEn?.toISOString() ?? null,
        }
      : null,
    formulario: fila
      ? formularioDeDatos(fila.datos)
      : {
          nombre: pedido.contactoNombre,
          telefono: pedido.contactoTelefono,
          email: pedido.clienteEmail ?? "",
          // A sucursal no hay calle del comprador: `entrega_direccion` es la de la sucursal del transportista.
          ...(transporte.entrega === "sucursal" ? { calle: "", altura: "" } : separarDireccion(pedido.entregaDireccion)),
          piso: entrega?.entregaPiso ?? "",
          depto: entrega?.entregaDepto ?? "",
          ciudad: pedido.entregaCiudad ?? "",
          provincia: provinciaCanonica(entrega?.entregaProvincia)?.clave ?? "",
          cp: entrega?.entregaCp ?? "",
          pesoG: String(b.pesoG),
          altoCm: String(b.altoCm),
          anchoCm: String(b.anchoCm),
          largoCm: String(b.largoCm),
        },
    bultoEstimado: !fila && b.estimado,
  }
}

export type AccionDespacho = "cargar" | "reintentar" | "reemplazar"
export const esAccionDespacho = (v: unknown): v is AccionDespacho => v === "cargar" || v === "reintentar" || v === "reemplazar"

/** Productos con IVA, sin el envío: lo que se declara al transportista. Sale del pedido, nunca del navegador. */
export const valorDeclarado = (p: Pick<PedidoRow, "total" | "costoEnvio">): number =>
  Math.round((Number(p.total) - Number(p.costoEnvio)) * 100) / 100

export function cuerpoDespacho(
  pedido: Pick<PedidoRow, "id" | "total" | "costoEnvio">,
  accion: AccionDespacho,
  formulario: unknown,
  operador: string,
  /** Al reemplazar: el envío que el operador vio y anuló. El Shop lo rechaza si ya no es el vigente. */
  referencia?: unknown,
): Record<string, unknown> {
  const f = obj(formulario)
  const n = (v: unknown) => Number(txt(v).trim() || NaN)
  return {
    pedidoId: pedido.id,
    accion,
    destinatario: { nombre: txt(f.nombre), telefono: txt(f.telefono), email: txt(f.email) },
    direccion: {
      calle: txt(f.calle), altura: txt(f.altura), piso: txt(f.piso), depto: txt(f.depto),
      ciudad: txt(f.ciudad), provincia: txt(f.provincia), cp: txt(f.cp),
    },
    bulto: { pesoG: n(f.pesoG), altoCm: n(f.altoCm), anchoCm: n(f.anchoCm), largoCm: n(f.largoCm) },
    valorDeclarado: valorDeclarado(pedido),
    operador,
    ...(accion === "reemplazar" ? { referencia: txt(referencia) } : {}),
  }
}

export type RespuestaShop =
  | { ok: true; cuerpo: Record<string, unknown> }
  | { ok: false; status: number; code: string; error: string; campo?: string }

const TIMEOUT_MS = 50_000

/** Le pide algo al Shop del pedido. Nunca tira. Un 4xx suyo llega con su mensaje, ya redactado para el operador. */
export async function pedirAlShop(
  tenantId: string,
  sitioOrigen: string | null,
  metodo: "POST" | "PATCH",
  ruta: string,
  cuerpo: unknown,
): Promise<RespuestaShop> {
  const destino = resolverDestinoDeSitio(tenantId, await leerFilaShop(tenantId), process.env, sitioOrigen)
  if (!destino) {
    return { ok: false, status: 422, code: "sin_tienda", error: "La tienda donde se hizo el pedido no está conectada con el sistema." }
  }
  let res: Response
  try {
    res = await fetch(`${destino.urlInterna}${ruta}`, {
      method: metodo,
      headers: { authorization: `Bearer ${destino.secret}`, "content-type": "application/json" },
      body: JSON.stringify(cuerpo),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
      redirect: "error",
    })
  } catch (err) {
    console.error(`[envio-despacho] el Shop ${destino.etiqueta} de ${tenantId} no respondió: ${err instanceof Error ? err.name : "error"}`)
    return { ok: false, status: 504, code: "sin_respuesta", error: "La tienda no respondió. Actualice la página para ver si el envío se cargó." }
  }
  const datos = obj(await res.json().catch(() => null))
  // Un 2xx sin la respuesta del contrato (la portada «Próximamente», un proxy) no es un sí: no se sabe si se hizo.
  if (res.ok) {
    if (metodo === "POST" ? typeof datos.estado === "string" : datos.ok === true) return { ok: true, cuerpo: datos }
    console.error(`[envio-despacho] el Shop ${destino.etiqueta} de ${tenantId} respondió ${res.status} sin el contrato`)
    return { ok: false, status: 502, code: "respuesta_invalida", error: "La tienda no confirmó la operación. Actualice la página para ver si se registró." }
  }
  if ((res.status === 400 || res.status === 409) && typeof datos.motivo === "string" && typeof datos.error === "string") {
    return { ok: false, status: res.status, code: datos.motivo, error: datos.error, ...(typeof datos.campo === "string" ? { campo: datos.campo } : {}) }
  }
  console.error(`[envio-despacho] el Shop ${destino.etiqueta} de ${tenantId} respondió ${res.status}`)
  return { ok: false, status: 502, code: "tienda", error: "La tienda no pudo procesar el envío. Inténtelo nuevamente." }
}
