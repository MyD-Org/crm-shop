// Llamadas de la pantalla del Mostrador a su API (sólo lectura).

import type { FichaMostrador, ResultadoBusqueda } from "@/lib/mostrador/repo"

export type Respuesta<T> = { ok: true; valor: T } | { ok: false; motivo: "sesion" | "no_existe" | "error" }

async function leer<T>(url: string, signal: AbortSignal): Promise<Respuesta<T>> {
  try {
    const res = await fetch(url, { signal, cache: "no-store" })
    if (res.ok) return { ok: true, valor: (await res.json()) as T }
    return { ok: false, motivo: res.status === 401 ? "sesion" : res.status === 404 ? "no_existe" : "error" }
  } catch (e) {
    if (signal.aborted) throw e
    return { ok: false, motivo: "error" }
  }
}

export const buscar = (q: string, sucursal: string, signal: AbortSignal) =>
  leer<ResultadoBusqueda>(`/api/admin/mostrador/productos?${new URLSearchParams({ q, sucursal })}`, signal)

export const leerFicha = (id: string, sucursal: string, signal: AbortSignal) =>
  leer<FichaMostrador>(`/api/admin/mostrador/productos/${encodeURIComponent(id)}?${new URLSearchParams({ sucursal })}`, signal)
