import { CELDAS_POR_HOJA, CELDAS_PRECIO_POR_HOJA, type Omitido, type TipoEtiqueta } from "./trabajos"

// Lo que se avisa ANTES de imprimir (precios-desde-listas-alegra, E6): qué productos quedan sin
// etiqueta (sin precio en la tienda elegida, cantidad inválida…) y cuántos lugares quedan vacíos en
// la última fila u hoja, para que se pueda completar con otros productos antes de gastar papel.

/** Etiquetas por fila (rollo 29x20) u hoja (100x150) de cada tipo. */
export const LUGARES_POR_TANDA: Record<TipoEtiqueta, number> = {
  "codigos-29x20": 3,
  "precio-29x20": 3,
  "qr-6up": CELDAS_POR_HOJA,
  "precio-4up": CELDAS_PRECIO_POR_HOJA,
  "precio-55x45": 1,
  grande: 1,
}

/** Lugares vacíos en la última fila u hoja (0 = completa). */
export function lugaresVacios(tipo: TipoEtiqueta, etiquetas: number): number {
  const k = LUGARES_POR_TANDA[tipo]
  if (etiquetas <= 0 || k <= 1) return 0
  return (k - (etiquetas % k)) % k
}

const esHoja = (tipo: TipoEtiqueta) => tipo === "qr-6up" || tipo === "precio-4up"

/** "Quedan 2 lugares vacíos en la última hoja. Puede agregar productos para completarla." */
export function textoVacios(tipo: TipoEtiqueta, vacios: number): string | null {
  if (vacios <= 0) return null
  const donde = esHoja(tipo) ? "hoja" : "fila"
  const cuantos = vacios === 1 ? "Queda 1 lugar vacío" : `Quedan ${vacios} lugares vacíos`
  return `${cuantos} en la última ${donde}. Si desea completarla, cancele y agregue más productos a la lista.`
}

/** "3 productos quedan sin etiqueta en Luz Atlántica:" (null = ninguno). */
export function textoSinEtiqueta(omitidos: readonly Omitido[], tienda: string | null): string | null {
  if (omitidos.length === 0) return null
  const cuantos = omitidos.length === 1 ? "1 producto queda sin etiqueta" : `${omitidos.length} productos quedan sin etiqueta`
  return tienda ? `${cuantos} en ${tienda}:` : `${cuantos}:`
}
