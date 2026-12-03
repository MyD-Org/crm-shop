// Precios de las etiquetas de precio: se le piden al Shop del tenant para que sean EXACTAMENTE los
// de la card del catálogo (precio de lista online con IVA, medio destacado, campañas), sin duplicar
// esa lógica acá. Contrato CRM → Shop: POST {shop}/api/internal/etiquetas/precios, Bearer con el
// secreto del destino (`resolverDestinoShop`: SHOP_CRM_SECRET_<SLUG> o el par histórico), body
// `{ ids }`, respuesta `{ precios: { [alegraId]: PrecioEtiqueta } }`. Doc del contrato: repo
// MyD-Org/platform (crm-shop-base).
//
// Por tienda (precios-desde-listas-alegra, E6): cada tienda del tenant puede vender con los precios
// de otra cuenta de Alegra, así que el precio se le pide al Shop de la tienda ELEGIDA en el selector
// de etiquetas. Del navegador llega sólo la ETIQUETA del destino ("principal" o la de un sitio
// extra): URL y secreto salen de la configuración del tenant de la sesión (`resolverDestinosShop`),
// con el secreto de ESE destino. Una etiqueta que no está configurada se rechaza; si el destino no
// tiene secreto o su Shop falla, error: NUNCA se piden (ni se imprimen) los precios de otra tienda.

import type { PrecioEtiqueta } from "@/lib/etiquetas/trabajos"
import { parsearDestinosExtra, resolverDestinosShop } from "@/lib/shop-destino"
import { leerFilaShop } from "@/lib/shop-destino-db"

const PATH = "/api/internal/etiquetas/precios"
export const PRECIOS_TIMEOUT_MS = 15_000
/** Mismo tope que el Shop (y que "Agregar todos los de la marca"). */
export const MAX_IDS_PRECIOS = 1000

export const DESTINO_PRINCIPAL = "principal"
/** Misma forma que la etiqueta de un destino extra (shop-destino.ts). */
const DESTINO_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/

/** La etiqueta tiene forma válida (no dice si está configurada). */
export const esEtiquetaDestino = (v: unknown): v is string => typeof v === "string" && v.length <= 24 && DESTINO_RE.test(v)

export type ResultadoPreciosShop =
  | { ok: true; precios: Record<string, PrecioEtiqueta> }
  | { ok: false; motivo: "sin-shop" | "error" | "destino-invalido" }

const esNumero = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n)

/** Valida lo que contesta el Shop: descarta entradas mal formadas en vez de imprimir basura. */
export function leerPrecios(cuerpo: unknown, ids: readonly string[]): Record<string, PrecioEtiqueta> | null {
  const crudo = (cuerpo as { precios?: unknown } | null)?.precios
  if (typeof crudo !== "object" || crudo === null || Array.isArray(crudo)) return null
  const out: Record<string, PrecioEtiqueta> = {}
  for (const id of ids) {
    const p = (crudo as Record<string, unknown>)[id] as { precioLista?: unknown; precioMedio?: unknown } | undefined
    if (!p || typeof p !== "object") continue
    const m = p.precioMedio as { nombre?: unknown; rotulo?: unknown; precio?: unknown } | null | undefined
    out[id] = {
      precioLista: esNumero(p.precioLista) ? p.precioLista : null,
      precioMedio:
        m && typeof m === "object" && esNumero(m.precio) && typeof m.nombre === "string"
          ? { nombre: m.nombre, rotulo: typeof m.rotulo === "string" ? m.rotulo : `con ${m.nombre}`, precio: m.precio }
          : null,
    }
  }
  return out
}

export async function preciosEtiquetasDelShop(
  tenantId: string,
  ids: readonly string[],
  etiquetaDestino: string = DESTINO_PRINCIPAL,
): Promise<ResultadoPreciosShop> {
  if (!esEtiquetaDestino(etiquetaDestino)) return { ok: false, motivo: "destino-invalido" }
  const fila = await leerFilaShop(tenantId)
  const { destinos } = resolverDestinosShop(tenantId, fila, process.env)
  const destino = destinos.find((d) => d.etiqueta === etiquetaDestino)
  if (!destino) {
    // Configurado pero inutilizable (sin secreto, sin URL) = "sin-shop"; desconocido = inválido.
    const configurado =
      etiquetaDestino === DESTINO_PRINCIPAL ||
      parsearDestinosExtra(fila.shopDestinosExtra, [fila.shopUrl, fila.shopInternalUrl]).validos.some((e) => e.etiqueta === etiquetaDestino)
    return { ok: false, motivo: configurado ? "sin-shop" : "destino-invalido" }
  }
  if (!destino.urlInterna || !destino.secret) return { ok: false, motivo: "sin-shop" }
  if (ids.length === 0) return { ok: true, precios: {} }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), PRECIOS_TIMEOUT_MS)
  try {
    const res = await fetch(`${destino.urlInterna}${PATH}`, {
      method: "POST",
      headers: { authorization: `Bearer ${destino.secret}`, "content-type": "application/json" },
      body: JSON.stringify({ ids }),
      signal: controller.signal,
      cache: "no-store",
    })
    if (!res.ok) {
      console.warn(`[etiquetas/precios] el Shop (${destino.etiqueta}) respondió ${res.status}`)
      return { ok: false, motivo: "error" }
    }
    const precios = leerPrecios(await res.json().catch(() => null), ids)
    if (!precios) {
      console.warn("[etiquetas/precios] el Shop respondió sin el JSON esperado")
      return { ok: false, motivo: "error" }
    }
    return { ok: true, precios }
  } catch (err) {
    console.warn(`[etiquetas/precios] pedido al Shop falló: ${err instanceof Error ? err.name : "error"}`)
    return { ok: false, motivo: "error" }
  } finally {
    clearTimeout(timer)
  }
}
