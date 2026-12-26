// Llamadas de la pantalla del Mostrador a su API.

import type { PapelLista } from "@/lib/mostrador/config"
import type { ItemPedido, PedidoMostrador, RenglonPedido } from "@/lib/mostrador/pedido"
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

export const leerFicha = (id: string, sucursal: string, signal: AbortSignal) =>
  leer<FichaMostrador>(`/api/admin/mostrador/productos/${encodeURIComponent(id)}?${new URLSearchParams({ sucursal })}`, signal)

/** `leido`: el código o la dirección del QR, tal cual. Sin productos, `items` vuelve vacío. */
export const buscarCodigo = (leido: string, sucursal: string, signal: AbortSignal) =>
  leer<{ items: ProductoMostrador[] }>(`/api/admin/mostrador/codigo?${new URLSearchParams({ c: leido, sucursal })}`, signal)

const PEDIDOS = "/api/admin/mostrador/pedidos"

export interface PedidosDeCaja {
  enCaja: PedidoMostrador[]
  cerrados: PedidoMostrador[]
}

export const listarPedidos = (sucursal: string, signal: AbortSignal) =>
  leer<PedidosDeCaja>(`${PEDIDOS}?${new URLSearchParams({ sucursal })}`, signal)

export const cotizar = (items: ItemPedido[], sucursal: string, signal: AbortSignal) =>
  leer<{ renglones: RenglonPedido[]; faltan: string[] }>(`${PEDIDOS}/cotizar?${new URLSearchParams({ sucursal })}`, signal, { items })

/** `error`: el texto para mostrar; `faltan`: productos que ya no se pueden vender. */
export type Guardado = { ok: true; pedido: PedidoMostrador } | { ok: false; error: string; code: string; faltan: string[] }

const SIN_RED = "No pudimos guardar el pedido. Revise la conexión e inténtelo nuevamente."

async function guardar(ruta: string, method: "POST" | "PUT" | "PATCH", sucursal: string, body: unknown): Promise<Guardado> {
  try {
    const res = await fetch(`${PEDIDOS}${ruta}?${new URLSearchParams({ sucursal })}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
    const datos = await res.json().catch(() => null)
    if (res.ok && datos) return { ok: true, pedido: datos as PedidoMostrador }
    const error = res.status === 401
      ? "La sesión venció. Ingrese nuevamente para continuar."
      : res.status < 500 && typeof datos?.error === "string" ? datos.error : SIN_RED
    return { ok: false, error, code: datos?.code ?? "error", faltan: datos?.faltan ?? [] }
  } catch {
    return { ok: false, error: SIN_RED, code: "error", faltan: [] }
  }
}

interface DatosPedido {
  nombre: string
  medio: PapelLista
  items: ItemPedido[]
}

export const enviarPedido = (sucursal: string, id: string, d: DatosPedido) => guardar("", "POST", sucursal, { id, ...d })

export const modificarPedido = (sucursal: string, id: string, version: number, d: DatosPedido) =>
  guardar(`/${id}`, "PUT", sucursal, { version, ...d })

export const cambiarEstado = (
  sucursal: string,
  p: PedidoMostrador,
  cambio: { estado: "cobrado"; medio: PapelLista } | { estado: "anulado" | "en_caja" },
) => guardar(`/${p.id}`, "PATCH", sucursal, { version: p.version, ...cambio })
