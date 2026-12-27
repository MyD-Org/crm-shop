// Piezas puras de lo que la API del Mostrador le manda a la pantalla.

import { urlPublicaFoto } from "@/lib/shop-media"

/** Una foto en sus tres usos; con menos medidas cargadas, se repiten. */
export interface FotoProducto {
  /** Miniatura. */
  chica: string
  /** La del carrusel de la ficha. */
  media: string
  /** La de pantalla completa. */
  grande: string
}

const ANCHO_MEDIA = 640

/** Todas las fotos del producto, en el orden en que se cargaron. */
export function fotosDeProducto(fotos: { key: string; w: number }[] | null, base: string | null): FotoProducto[] {
  if (!fotos || !base) return []
  // Las medidas de una misma foto comparten la key salvo el ancho final (`…-320.webp`).
  const porFoto = new Map<string, { key: string; w: number }[]>()
  for (const f of fotos) {
    const prefijo = f.key.replace(/-\d+\.\w+$/, "")
    porFoto.set(prefijo, [...(porFoto.get(prefijo) ?? []), f])
  }
  return [...porFoto.values()].map((medidas) => {
    const orden = medidas.sort((a, b) => a.w - b.w)
    const mayor = orden[orden.length - 1]
    const url = (f: { key: string }) => urlPublicaFoto(f.key, base)!
    return { chica: url(orden[0]), media: url(orden.find((f) => f.w >= ANCHO_MEDIA) ?? mayor), grande: url(mayor) }
  })
}

export interface PromoWeb {
  pct: number
  /** ISO 8601. */
  hasta: string
}

/** La campaña de la tienda online que está corriendo (las entradas vienen ordenadas por inicio). */
export function promoVigente(entradas: unknown, ahora: Date): PromoWeb | null {
  if (!Array.isArray(entradas)) return null
  for (const e of entradas as { pct?: unknown; inicio?: unknown; fin?: unknown }[]) {
    const pct = Number(e?.pct)
    const inicio = Date.parse(String(e?.inicio))
    const fin = Date.parse(String(e?.fin))
    if (pct > 0 && inicio <= ahora.getTime() && ahora.getTime() < fin) return { pct, hasta: new Date(fin).toISOString() }
  }
  return null
}

/** Valor de un atributo del catálogo para mostrar (la unidad va en la etiqueta). */
export function valorAtributo(texto: string | null, num: string | null): string {
  return texto ?? (num === null ? "" : String(Number(num)).replace(".", ","))
}
