// Llamadas de la pantalla del Mostrador a su API.

import type { Asociacion, EntradaAsociar } from "@/lib/mostrador/codigos"
import type { ClienteMostrador, ResultadoClientes } from "@/lib/mostrador/clientes"
import type { PapelLista } from "@/lib/mostrador/config"
import { escribirFiltros, type FiltrosCatalogo, type InicioCatalogo } from "@/lib/mostrador/catalogo"
import type { ResultadoCatalogo } from "@/lib/mostrador/catalogo-repo"
import type { ItemPedido, PedidoMostrador, RenglonPedido } from "@/lib/mostrador/pedido"
import type { ResumenLinea } from "@/lib/mostrador/lineas"
import type { LineaConProductos } from "@/lib/mostrador/lineas-repo"
import type { FichaMostrador, ProductoMostrador, ResultadoBusqueda } from "@/lib/mostrador/repo"

export type Motivo = "sesion" | "no_existe" | "error"
export type Respuesta<T> = { ok: true; valor: T } | { ok: false; motivo: Motivo }

const motivoDe = (status: number): Motivo => (status === 401 ? "sesion" : status === 404 ? "no_existe" : "error")

async function leer<T>(url: string, signal: AbortSignal, body?: unknown): Promise<Respuesta<T>> {
  try {
    const res = await fetch(url, {
      signal,
      cache: "no-store",
      ...(body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    })
    if (res.ok) return { ok: true, valor: (await res.json()) as T }
    return { ok: false, motivo: motivoDe(res.status) }
  } catch (e) {
    if (signal.aborted) throw e
    return { ok: false, motivo: "error" }
  }
}

export const buscar = (q: string, sucursal: string, signal: AbortSignal) =>
  leer<ResultadoBusqueda>(`/api/admin/mostrador/productos?${new URLSearchParams({ q, sucursal })}`, signal)

const LINEAS = "/api/admin/mostrador/lineas"

export const leerLineas = (sucursal: string, signal: AbortSignal) =>
  leer<{ lineas: ResumenLinea[] }>(`${LINEAS}?${new URLSearchParams({ sucursal })}`, signal)

export const leerLinea = (slug: string, sucursal: string, signal: AbortSignal) =>
  leer<LineaConProductos>(`${LINEAS}/${encodeURIComponent(slug)}?${new URLSearchParams({ sucursal })}`, signal)

const CATALOGO = "/api/admin/mostrador/catalogo"

export const leerInicio = (sucursal: string, signal: AbortSignal) =>
  leer<InicioCatalogo>(`${CATALOGO}/inicio?${new URLSearchParams({ sucursal })}`, signal)

export function verCatalogo(f: FiltrosCatalogo, sucursal: string, signal: AbortSignal) {
  const p = escribirFiltros(f)
  p.set("sucursal", sucursal)
  return leer<ResultadoCatalogo>(`${CATALOGO}?${p}`, signal)
}

/** Los productos que siguen, por id (hasta una página). */
export const seguirCatalogo = (ids: string[], sucursal: string, signal: AbortSignal) =>
  leer<{ items: ProductoMostrador[] }>(`${CATALOGO}?${new URLSearchParams([["sucursal", sucursal], ...ids.map((id) => ["id", id])])}`, signal)

export const leerFicha = (id: string, sucursal: string, signal: AbortSignal) =>
  leer<FichaMostrador>(`/api/admin/mostrador/productos/${encodeURIComponent(id)}?${new URLSearchParams({ sucursal })}`, signal)

/** `leido`: el código o la dirección del QR, tal cual. Sin productos, `items` vuelve vacío. */
export const buscarCodigo = (leido: string, sucursal: string, signal: AbortSignal) =>
  leer<{ items: ProductoMostrador[] }>(`/api/admin/mostrador/codigo?${new URLSearchParams({ c: leido, sucursal })}`, signal)

const CODIGOS = "/api/admin/mostrador/codigos"

export const leerAsociacion = (codigo: string, sucursal: string, signal: AbortSignal) =>
  leer<{ asociacion: Asociacion | null }>(`${CODIGOS}?${new URLSearchParams({ c: codigo, sucursal })}`, signal)

const PEDIDOS = "/api/admin/mostrador/pedidos"

export interface Pedidos {
  /** Los que se están armando, en espera o en algún dispositivo. */
  abiertos: PedidoMostrador[]
  enCaja: PedidoMostrador[]
  cerrados: PedidoMostrador[]
}

export const listarPedidos = (sucursal: string, signal: AbortSignal) =>
  leer<Pedidos>(`${PEDIDOS}?${new URLSearchParams({ sucursal })}`, signal)

export const cotizar = (items: ItemPedido[], sucursal: string, signal: AbortSignal) =>
  leer<{ renglones: RenglonPedido[]; faltan: string[] }>(`${PEDIDOS}/cotizar?${new URLSearchParams({ sucursal })}`, signal, { items })

/** `error`: el texto para mostrar; `faltan`: productos que ya no se pueden vender; `pedido`: con `conflicto`, cómo está ahora. */
export type Guardado =
  | { ok: true; pedido: PedidoMostrador }
  | { ok: false; error: string; code: string; faltan: string[]; pedido: PedidoMostrador | null }

const SIN_RED = "No pudimos guardar el pedido. Revise la conexión e inténtelo nuevamente."

/** El texto para mostrar cuando no se pudo guardar. */
function textoError(status: number, datos: { error?: unknown } | null, sinRed: string): string {
  if (status === 401) return "La sesión venció. Ingrese nuevamente para continuar."
  return status < 500 && typeof datos?.error === "string" ? datos.error : sinRed
}

export async function asociarCodigo(sucursal: string, entrada: EntradaAsociar): Promise<{ ok: true } | { ok: false; error: string }> {
  const sinRed = "No pudimos guardar el código. Revise la conexión e inténtelo nuevamente."
  try {
    const res = await fetch(`${CODIGOS}?${new URLSearchParams({ sucursal })}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(entrada),
    })
    return res.ok ? { ok: true } : { ok: false, error: textoError(res.status, await res.json().catch(() => null), sinRed) }
  } catch {
    return { ok: false, error: sinRed }
  }
}

const CLIENTES = "/api/admin/mostrador/clientes"

/** Sin `q`, los últimos usados. `alegra`: antes los trae de Alegra. */
export const buscarClientes = (q: string, sucursal: string, signal: AbortSignal, alegra = false) =>
  leer<ResultadoClientes>(`${CLIENTES}?${new URLSearchParams({ q, sucursal, ...(alegra && { alegra: "1" }) })}`, signal)

interface DatosCliente {
  id: string
  nombre: string
  documento: string
  iva?: string
  telefono: string
}

/** `existente`: ya hay uno con ese documento. */
export type AltaCliente = { ok: true; cliente: ClienteMostrador } | { ok: false; error: string; existente: ClienteMostrador | null }

export async function crearCliente(sucursal: string, d: DatosCliente): Promise<AltaCliente> {
  const sinRed = "No pudimos guardar el cliente. Revise la conexión e inténtelo nuevamente."
  try {
    const res = await fetch(`${CLIENTES}?${new URLSearchParams({ sucursal })}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(d),
    })
    const datos = await res.json().catch(() => null)
    if (res.ok && datos?.cliente) return { ok: true, cliente: datos.cliente as ClienteMostrador }
    return { ok: false, error: textoError(res.status, datos, sinRed), existente: (datos?.cliente as ClienteMostrador) ?? null }
  } catch {
    return { ok: false, error: sinRed, existente: null }
  }
}

async function guardar(id: string, method: "PUT" | "PATCH", sucursal: string, body: unknown): Promise<Guardado> {
  try {
    const res = await fetch(`${PEDIDOS}/${id}?${new URLSearchParams({ sucursal })}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
    const datos = await res.json().catch(() => null)
    if (res.ok && datos) return { ok: true, pedido: datos as PedidoMostrador }
    return { ok: false, error: textoError(res.status, datos, SIN_RED), code: datos?.code ?? "error", faltan: datos?.faltan ?? [], pedido: datos?.pedido ?? null }
  } catch {
    return { ok: false, error: SIN_RED, code: "error", faltan: [], pedido: null }
  }
}

interface DatosPedido {
  cliente: string | null
  medio: PapelLista
  items: ItemPedido[]
}

export const guardarPedido = (sucursal: string, id: string, d: DatosPedido & { toma: string; enviar: boolean }) =>
  guardar(id, "PUT", sucursal, d)

export const accionPedido = (sucursal: string, id: string, accion: "tomar" | "soltar" | "descartar", toma: string) =>
  guardar(id, "PATCH", sucursal, { accion, toma })

export const cambiarCliente = (sucursal: string, p: PedidoMostrador, cliente: string | null) =>
  guardar(p.id, "PATCH", sucursal, { version: p.version, cliente })

export const cambiarEstado = (
  sucursal: string,
  p: PedidoMostrador,
  cambio: { estado: "cobrado"; medio: PapelLista } | { estado: "anulado" | "en_caja" },
) => guardar(p.id, "PATCH", sucursal, { version: p.version, ...cambio })
