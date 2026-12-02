import type { EntradaVinculo } from "./precios-fuente-repo"

// Validación del body de /api/admin/precios-fuente/vinculos (pura, sin base). Textos en usted.

export const MSG_BODY_VINCULO = "Los datos enviados no son válidos. Recargue la página e inténtelo nuevamente."
export const MSG_ELIJA_LISTA_ALEGRA = "Seleccione una lista de Alegra."

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type Lectura<T> = { ok: true; valor: T } | { ok: false; error: string; campo: string }

/** `{ listaId, cuentaId, alegraPriceListId }`; `alegraPriceListId: null` quita el vínculo. */
export function leerEntradaVinculo(body: Record<string, unknown>): Lectura<EntradaVinculo> {
  const { listaId, cuentaId, alegraPriceListId } = body
  if (typeof listaId !== "string" || !UUID.test(listaId)) return { ok: false, error: MSG_BODY_VINCULO, campo: "listaId" }
  if (typeof cuentaId !== "string" || !UUID.test(cuentaId)) return { ok: false, error: MSG_BODY_VINCULO, campo: "cuentaId" }
  if (alegraPriceListId === null) return { ok: true, valor: { listaId, cuentaId, alegraPriceListId: null } }
  const id = typeof alegraPriceListId === "number" && Number.isInteger(alegraPriceListId) ? String(alegraPriceListId) : alegraPriceListId
  if (typeof id !== "string" || !/^[0-9A-Za-z_-]{1,40}$/.test(id.trim())) return { ok: false, error: MSG_ELIJA_LISTA_ALEGRA, campo: "alegraPriceListId" }
  return { ok: true, valor: { listaId, cuentaId, alegraPriceListId: id.trim() } }
}

/** `{ cuentaId, sitioOrigen }`; `sitioOrigen` vacío o null = sin sitio (sólo la principal). */
export function leerEntradaSitio(body: Record<string, unknown>): Lectura<{ cuentaId: string; sitioOrigen: string | null }> {
  const { cuentaId, sitioOrigen } = body
  if (typeof cuentaId !== "string" || !UUID.test(cuentaId)) return { ok: false, error: MSG_BODY_VINCULO, campo: "cuentaId" }
  if (sitioOrigen !== null && sitioOrigen !== undefined && (typeof sitioOrigen !== "string" || sitioOrigen.length > 300)) {
    return { ok: false, error: MSG_BODY_VINCULO, campo: "sitioOrigen" }
  }
  return { ok: true, valor: { cuentaId, sitioOrigen: typeof sitioOrigen === "string" ? sitioOrigen : null } }
}
