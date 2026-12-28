// Dónde va la foto de una escena en la pantalla y dónde lo que se lee (puro). La foto se ve entera: lo
// que se vende puede estar en cualquier borde, así que ni se recorta ni se tapa con texto.

export interface Caja {
  x: number
  y: number
  w: number
  h: number
  /** `entera`: llena todo. `lado`: el texto en una columna a la izquierda. `arriba`: el texto va debajo. */
  modo: "entera" | "lado" | "arriba"
  /** Ancho de la columna de texto, en `lado`. */
  columna: number
}

const ANGOSTA = 768
/** Lo que ocupa el encabezado; en el celular las secciones van en un segundo renglón. */
const encabezado = (ancho: number) => (ancho < ANGOSTA ? 136 : 80)
/** Lo mínimo que se le deja al texto debajo de la foto. */
const PIE = { angosta: 300, ancha: 280 }
const MARGEN = 16
/** Los botones que quedan cuando se ve sólo la foto. */
const BOTONES = 84

/** `sola`: sin texto, lo más grande que entre. */
export function encuadrar(ancho: number, alto: number, foto: { w: number; h: number }, sola = false): Caja {
  const r = foto.w / foto.h
  const arriba = encabezado(ancho)
  const entra = (w: number, h: number) => { const e = Math.min(w / r, h); return { w: Math.round(e * r), h: Math.round(e) } }
  if (sola) {
    const libre = alto - arriba - BOTONES
    const f = entra(ancho, libre)
    return { ...f, x: Math.round((ancho - f.w) / 2), y: arriba + Math.round((libre - f.h) / 2), modo: "arriba", columna: 0 }
  }
  const columna = Math.round(Math.min(420, Math.max(330, ancho * 0.29)))
  const lado = entra(ancho - columna - MARGEN, alto - arriba - MARGEN)
  const debajo = entra(ancho, Math.max(alto * 0.3, alto - arriba - (ancho < ANGOSTA ? PIE.angosta : PIE.ancha)))
  // Gana la que muestra la foto más grande.
  if (ancho >= ANGOSTA && lado.w > debajo.w) {
    return { ...lado, x: ancho - MARGEN - lado.w, y: arriba + Math.round((alto - arriba - lado.h) / 2), modo: "lado", columna: ancho - MARGEN - lado.w }
  }
  return { ...debajo, x: Math.round((ancho - debajo.w) / 2), y: arriba, modo: "arriba", columna: 0 }
}

/** La foto de fondo de la portada: llena todo y se recorta. */
export const llenar = (w: number, h: number): Caja => ({ x: 0, y: 0, w, h, modo: "entera", columna: 0 })
