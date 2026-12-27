// Dónde va la foto de una escena en la pantalla (puro).

export interface Caja {
  w: number
  h: number
  /** `entera`: llena todo. `lado`: a la derecha, con el texto al costado. `arriba`: el texto va debajo. */
  modo: "entera" | "lado" | "arriba"
}

/** Hasta cuánto se puede recortar una foto antes de achicarla: una vertical casi nada. */
const MIN_ALTO = { vertical: 0.95, horizontal: 0.66 }
const MIN_ANCHO = 0.55

export function encuadrar(ancho: number, alto: number, foto: { w: number; h: number }): Caja {
  const r = foto.w / foto.h
  const minAlto = r < 1 ? MIN_ALTO.vertical : MIN_ALTO.horizontal
  if (ancho / alto > r / minAlto) return { w: Math.round((alto * r) / minAlto), h: alto, modo: "lado" }
  if (ancho / alto < r * MIN_ANCHO) return { w: ancho, h: Math.round(ancho / (r * MIN_ANCHO)), modo: "arriba" }
  return { w: ancho, h: alto, modo: "entera" }
}
