// Piezas puras de lo que la API del Mostrador le manda a la pantalla.

import { urlPublicaFoto } from "@/lib/shop-media"

export interface FotosMostrador {
  /** La variante más chica de la primera foto (miniatura). */
  fotoUrl: string | null
  /** La más grande de la misma foto (ampliar). Con una sola variante es la misma URL. */
  fotoGrandeUrl: string | null
}

export function fotosDeProducto(fotos: { key: string; w: number }[] | null, base: string | null): FotosMostrador {
  const primera = fotos?.[0]
  if (!primera || !base) return { fotoUrl: null, fotoGrandeUrl: null }
  // Las medidas de una misma foto comparten la key salvo el ancho final (`…-320.webp`).
  const prefijo = (key: string) => key.replace(/-\d+\.\w+$/, "")
  const variantes = fotos.filter((f) => prefijo(f.key) === prefijo(primera.key)).sort((a, b) => a.w - b.w)
  return {
    fotoUrl: urlPublicaFoto(variantes[0].key, base),
    fotoGrandeUrl: urlPublicaFoto(variantes[variantes.length - 1].key, base),
  }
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
