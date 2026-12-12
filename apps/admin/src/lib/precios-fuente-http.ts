import { HUELLA_RE } from "./precios-fuente-informe-calc"
import type { EntradaVinculo } from "./precios-fuente-repo"

// Validación del body de /api/admin/precios-fuente/vinculos (pura, sin base). Textos en usted.

export const MSG_BODY_VINCULO = "Los datos enviados no son válidos. Recargue la página e inténtelo nuevamente."
export const MSG_ELIJA_LISTA_ALEGRA = "Seleccione una lista de Alegra."
export const MSG_GENERE_INFORME = "Genere el informe de comparación antes de aprobarlo."
export const MSG_ELIJA_CUENTA = "Seleccione una cuenta de Alegra."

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

/** `?cuentaId=` de una URL (uuid) o null. */
export function cuentaDeUrl(url: string): string | null {
  const v = new URL(url).searchParams.get("cuentaId")
  return v && UUID.test(v) ? v : null
}

/** `{ cuentaId, modo: 'calculo' | 'alegra', confirmar: true }`. */
export function leerEntradaModo(body: Record<string, unknown>): Lectura<{ cuentaId: string; modo: "calculo" | "alegra"; confirmar: boolean }> {
  const { cuentaId, modo, confirmar } = body
  if (typeof cuentaId !== "string" || !UUID.test(cuentaId)) return { ok: false, error: MSG_BODY_VINCULO, campo: "cuentaId" }
  if (modo !== "calculo" && modo !== "alegra") return { ok: false, error: MSG_BODY_VINCULO, campo: "modo" }
  if (confirmar !== undefined && typeof confirmar !== "boolean") return { ok: false, error: MSG_BODY_VINCULO, campo: "confirmar" }
  return { ok: true, valor: { cuentaId, modo, confirmar: confirmar === true } }
}

/** `{ cuentaId, huella }` de la aprobación del informe. */
export function leerEntradaAprobar(body: Record<string, unknown>): Lectura<{ cuentaId: string; huella: string }> {
  const { cuentaId, huella } = body
  if (typeof cuentaId !== "string" || !UUID.test(cuentaId)) return { ok: false, error: MSG_BODY_VINCULO, campo: "cuentaId" }
  if (typeof huella !== "string" || !HUELLA_RE.test(huella)) return { ok: false, error: MSG_GENERE_INFORME, campo: "huella" }
  return { ok: true, valor: { cuentaId, huella } }
}

export const MSG_INDIQUE_TIENDA = "Indique la tienda."
export const MSG_INDIQUE_STOCK_PROPIO = "Indique si la tienda usa sólo el stock de sus sucursales."

/** `{ cuentaId, stockSoloPropio: boolean }` del interruptor de stock propio (tiendas-separadas, S1). */
export function leerEntradaStockPropio(body: Record<string, unknown>): Lectura<{ cuentaId: string; stockSoloPropio: boolean }> {
  const { cuentaId, stockSoloPropio } = body
  if (typeof cuentaId !== "string" || !UUID.test(cuentaId)) return { ok: false, error: MSG_INDIQUE_TIENDA, campo: "cuentaId" }
  if (typeof stockSoloPropio !== "boolean") return { ok: false, error: MSG_INDIQUE_STOCK_PROPIO, campo: "stockSoloPropio" }
  return { ok: true, valor: { cuentaId, stockSoloPropio } }
}
