/**
 * Cargar un envío en el transportista y anotar su número de seguimiento (lo pide el operador desde el CRM). SOLO
 * servidor.
 *
 * La fila de `shop.envios` se reserva ANTES de llamar: el índice `envios_vivo_uq` deja un envío vivo por pedido, así
 * dos clics no cargan dos. Después:
 *   cargado        el transportista lo aceptó (o, al repetir, contestó que ya lo tenía);
 *   error          lo rechazó: no se creó nada, se corrige y se reintenta con la MISMA referencia;
 *   sin_confirmar  no se sabe si entró: se repite idéntico, nunca se edita. Al repetir, sólo «cargado» o «ya la
 *                  tengo» lo resuelven; cualquier otra respuesta deja la duda donde estaba.
 * Reemplazar usa una referencia nueva y vale desde los tres: es la salida del operador cuando ya miró en la web del
 * transportista (el envío no está, está anulado, o ese número lo usó otro envío).
 */
import { and, desc, eq, isNull, lt, ne } from "drizzle-orm";
import { getDb } from "@/db";
import { envios, orders } from "@/db/schema";
import { esDetalleTransporte } from "../envio-snapshot";
import { PROVINCIAS_AR } from "../provincias";
import { claveProvincia } from "../sucursales";
import { shopTenantId } from "../tenant";
import { dentroDeLimites } from "./bulto";
import { cp4 } from "./cp";
import { limitesProveedorEnvio, proveedorEnvio } from "./index";
import { ErrorTransportista, type DatosDespacho } from "./tipos";

export type AccionEnvio = "cargar" | "reintentar" | "reemplazar";
/** Lo que manda el operador. Servicio, entrega y sucursal salen del pedido congelado, nunca del pedido HTTP. */
export type EntradaDespacho = Pick<DatosDespacho, "destinatario" | "direccion" | "bulto" | "valorDeclarado">;

export type ResultadoDespacho =
  | { ok: true; estado: "cargado" | "error" | "sin_confirmar"; referencia: string; error: string | null }
  | { ok: false; status: 400 | 404 | 409; motivo: string; error: string; campo?: string };

/** Una fila `cargando` más vieja que esto quedó de un proceso que murió: no se sabe si entró. */
const CARGANDO_VENCIDO_MS = 2 * 60_000;
const REEMPLAZABLES = ["cargado", "sin_confirmar", "error"];
const ESTADOS_DESPACHABLES = ["confirmado", "preparacion"];
const PROVINCIAS = new Set(PROVINCIAS_AR.map((p) => claveProvincia(p)));

const falla = (status: 400 | 404 | 409, motivo: string, error: string, campo?: string): ResultadoDespacho => ({
  ok: false,
  status,
  motivo,
  error,
  ...(campo ? { campo } : {}),
});

const obj = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {});
const texto = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Puro. Lee y valida lo que mandó el operador; `campo` dice cuál corregir. */
export function leerEntradaDespacho(
  cuerpo: unknown,
  entrega: DatosDespacho["entrega"],
): { ok: true; datos: EntradaDespacho } | { ok: false; campo: string; error: string } {
  const c = obj(cuerpo);
  const de = obj(c.destinatario);
  const di = obj(c.direccion);
  const bu = obj(c.bulto);
  const datos: EntradaDespacho = {
    destinatario: { nombre: texto(de.nombre, 80), telefono: texto(de.telefono, 30), email: texto(de.email, 120) },
    direccion: {
      calle: texto(di.calle, 80),
      altura: texto(di.altura, 10),
      piso: texto(di.piso, 10),
      depto: texto(di.depto, 10),
      ciudad: texto(di.ciudad, 80),
      provincia: texto(di.provincia, 60),
      cp: cp4(di.cp) ?? "",
    },
    bulto: { pesoG: Number(bu.pesoG), altoCm: Number(bu.altoCm), anchoCm: Number(bu.anchoCm), largoCm: Number(bu.largoCm) },
    valorDeclarado: Number(c.valorDeclarado),
  };
  const mal = (campo: string, error: string) => ({ ok: false as const, campo, error });
  if (!datos.destinatario.nombre) return mal("nombre", "Indique el nombre de quien recibe.");
  if (!datos.destinatario.telefono) return mal("telefono", "Indique el teléfono de quien recibe.");
  if (entrega === "domicilio") {
    if (!datos.direccion.calle) return mal("calle", "Indique la calle.");
    if (!datos.direccion.altura) return mal("altura", "Indique la altura.");
    // Largo que admite el transportista: se avisa en vez de recortar, una dirección cortada llega mal.
    if (datos.direccion.piso.length > 3) return mal("piso", "El piso admite hasta 3 caracteres.");
    if (datos.direccion.depto.length > 3) return mal("depto", "El departamento admite hasta 3 caracteres.");
    if (!datos.direccion.ciudad) return mal("ciudad", "Indique la ciudad.");
    if (!PROVINCIAS.has(datos.direccion.provincia)) return mal("provincia", "Seleccione la provincia.");
    if (!datos.direccion.cp) return mal("cp", "Indique un código postal de 4 dígitos.");
  }
  for (const k of ["pesoG", "altoCm", "anchoCm", "largoCm"] as const) {
    if (!Number.isInteger(datos.bulto[k]) || datos.bulto[k] <= 0) return mal(k, "Indique un número entero mayor que cero.");
  }
  // 0 vale: un pedido con los productos bonificados al 100 % también se despacha.
  if (!Number.isFinite(datos.valorDeclarado) || datos.valorDeclarado < 0) return mal("valorDeclarado", "Indique el valor declarado.");
  return { ok: true, datos };
}

const numeroPedido = (n: number) => `PED-${String(n).padStart(8, "0")}`;
const esDuplicadoDeBase = (err: unknown): boolean => {
  const e = err as { code?: string; cause?: { code?: string } } | null;
  return e?.code === "23505" || e?.cause?.code === "23505";
};
const EN_CURSO = () => falla(409, "en_curso", "El envío ya se está cargando. Actualice la página en unos segundos.");

export async function despacharEnvio(a: {
  pedidoId: string;
  accion: AccionEnvio;
  cuerpo: unknown;
  operador: string;
  ahora?: Date;
}): Promise<ResultadoDespacho> {
  const db = getDb();
  const tenantId = shopTenantId();
  const ahora = a.ahora ?? new Date();
  const [pedido] = await db
    .select({ numero: orders.numero, estado: orders.estado, detalle: orders.envioDetalle })
    .from(orders)
    .where(and(eq(orders.id, a.pedidoId), eq(orders.tenantId, tenantId)))
    .limit(1);
  if (!pedido) return falla(404, "no_encontrado", "El pedido no existe.");
  const detalle = pedido.detalle;
  if (!esDetalleTransporte(detalle)) return falla(409, "sin_transportista", "El pedido no va por un transportista.");
  if (!ESTADOS_DESPACHABLES.includes(pedido.estado)) {
    return falla(409, "estado", "El pedido tiene que estar confirmado o en preparación para cargar el envío.");
  }
  const proveedor = proveedorEnvio(detalle.proveedor, detalle.cuenta);
  if (!proveedor?.crearEnvio || !proveedor.configurado()) {
    return falla(409, "sin_credenciales", "Faltan las credenciales del transportista para la sucursal que despacha.");
  }

  const [ultimo] = await db
    .select()
    .from(envios)
    .where(and(eq(envios.orderId, a.pedidoId), eq(envios.tenantId, tenantId)))
    .orderBy(desc(envios.intento))
    .limit(1);
  const vivo = ultimo && ultimo.estado !== "reemplazado" ? ultimo : null;
  const vencido = vivo?.estado === "cargando" && vivo.updatedAt.getTime() < ahora.getTime() - CARGANDO_VENCIDO_MS;
  // Sin confirmación se repite lo guardado: el transportista puede tenerlo ya con esos datos.
  const repetir = a.accion === "reintentar" && (vivo?.estado === "sin_confirmar" || vencido);

  let datos: DatosDespacho;
  if (repetir) datos = vivo!.datos;
  else {
    const leida = leerEntradaDespacho(a.cuerpo, detalle.entrega);
    if (!leida.ok) return falla(400, "dato_invalido", leida.error, leida.campo);
    const limites = limitesProveedorEnvio(detalle.proveedor);
    if (limites && !dentroDeLimites({ ...leida.datos.bulto, estimado: false }, limites)) {
      return falla(400, "dato_invalido", "El paquete supera el peso o las medidas que acepta el transportista.", "pesoG");
    }
    datos = { ...leida.datos, servicio: detalle.servicio, entrega: detalle.entrega, sucursal: detalle.sucursal?.codigo ?? null };
  }

  // --- Reserva de la fila ---
  let reservado: { id: string; referencia: string } | undefined;
  if (a.accion === "reintentar") {
    if (!vivo || !(repetir || vivo.estado === "error")) return vivo?.estado === "cargando" ? EN_CURSO() : falla(409, "nada_que_reintentar", "No hay una carga para reintentar.");
    [reservado] = await db
      .update(envios)
      .set({ estado: "cargando", datos, error: null, updatedAt: ahora })
      .where(
        and(
          eq(envios.id, vivo.id),
          eq(envios.estado, vivo.estado),
          vencido ? lt(envios.updatedAt, new Date(ahora.getTime() - CARGANDO_VENCIDO_MS)) : undefined,
        ),
      )
      .returning({ id: envios.id, referencia: envios.referencia });
  } else {
    if (a.accion === "cargar" && vivo) {
      return vivo.estado === "cargando" ? EN_CURSO() : falla(409, "ya_existe", "El pedido ya tiene un envío. Actualice la página.");
    }
    if (a.accion === "reemplazar") {
      if (!vivo || !REEMPLAZABLES.includes(vivo.estado)) {
        return vivo ? EN_CURSO() : falla(409, "nada_que_reemplazar", "No hay un envío para reemplazar.");
      }
      // El operador anuló o revisó ESE envío. Si otro ya lo reemplazó, reemplazar el nuevo dejaría dos vivos.
      if (vivo.referencia !== obj(a.cuerpo).referencia) {
        return falla(409, "cambio", "Otro operador ya volvió a cargar este envío. Revise los datos nuevos.");
      }
    }
    const intento = (ultimo?.intento ?? 0) + 1;
    const numero = numeroPedido(pedido.numero);
    try {
      reservado = await db.transaction(async (tx) => {
        if (vivo) {
          const [r] = await tx
            .update(envios)
            .set({ estado: "reemplazado", updatedAt: ahora })
            .where(and(eq(envios.id, vivo.id), eq(envios.estado, vivo.estado)))
            .returning({ id: envios.id });
          if (!r) return undefined;
        }
        const [nuevo] = await tx
          .insert(envios)
          .values({
            tenantId,
            orderId: a.pedidoId,
            intento,
            proveedor: detalle.proveedor,
            cuenta: detalle.cuenta,
            referencia: intento === 1 ? numero : `${numero}-${intento}`,
            estado: "cargando",
            datos,
            updatedAt: ahora,
          })
          .returning({ id: envios.id, referencia: envios.referencia });
        return nuevo;
      });
    } catch (err) {
      if (!esDuplicadoDeBase(err)) throw err;
    }
  }
  if (!reservado) return EN_CURSO();

  // --- Llamada al transportista, fuera de toda transacción ---
  let estado: "cargado" | "error" | "sin_confirmar";
  let error: string | null = null;
  let tracking: string | null = null;
  try {
    ({ tracking } = await proveedor.crearEnvio({ ...datos, referencia: reservado.referencia, numeroPedido: numeroPedido(pedido.numero) }));
    estado = "cargado";
  } catch (err) {
    const motivo = err instanceof ErrorTransportista ? err.motivo : "sin_respuesta";
    error = err instanceof ErrorTransportista ? err.detalle : "El transportista no respondió.";
    // Al repetir una carga sin confirmar, «ya la tengo» es la confirmación que faltaba. Con cualquier otro rechazo
    // (credenciales, límite de pedidos, un dato) se sigue sin saber si la primera entró.
    if (repetir && motivo === "duplicado") {
      estado = "cargado";
      error = null;
    } else if (motivo === "sin_respuesta" || repetir) estado = "sin_confirmar";
    else estado = "error";
  }
  await db
    .update(envios)
    .set({
      estado,
      error,
      updatedAt: new Date(),
      ...(estado === "cargado" ? { cargadoEn: new Date(), cargadoPor: a.operador.slice(0, 120) || null, ...(tracking ? { tracking } : {}) } : {}),
    })
    .where(and(eq(envios.id, reservado.id), eq(envios.estado, "cargando")));
  return { ok: true, estado, referencia: reservado.referencia, error };
}

/** Número de seguimiento saneado (letras y números, 6 a 40), o null. */
export function leerTracking(v: unknown): string | null {
  const t = typeof v === "string" ? v.replace(/[\s-]+/g, "").toUpperCase() : "";
  return /^[A-Z0-9]{6,40}$/.test(t) ? t : null;
}

/**
 * Anota o corrige el número. `avisar` = es el primero de este envío: quien llama manda el mail (una sola vez, por la
 * marca `avisado_en`). Al corregirlo se borran los eventos del número anterior.
 */
export async function anotarTracking(pedidoId: string, tracking: string): Promise<{ ok: boolean; avisar: boolean }> {
  const db = getDb();
  const vivo = and(eq(envios.orderId, pedidoId), eq(envios.tenantId, shopTenantId()), eq(envios.estado, "cargado"));
  const [fila] = await db.select({ id: envios.id, tracking: envios.tracking }).from(envios).where(vivo).limit(1);
  if (!fila) return { ok: false, avisar: false };
  if (fila.tracking !== tracking) {
    await db.update(envios).set({ tracking, eventos: [], consultadoEn: null, updatedAt: new Date() }).where(and(eq(envios.id, fila.id), ne(envios.estado, "reemplazado")));
  }
  const [marcado] = await db
    .update(envios)
    .set({ avisadoEn: new Date() })
    .where(and(eq(envios.id, fila.id), isNull(envios.avisadoEn)))
    .returning({ id: envios.id });
  return { ok: true, avisar: Boolean(marcado) };
}
