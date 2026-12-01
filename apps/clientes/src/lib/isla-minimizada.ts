/**
 * Cuándo se minimiza la isla del menú inferior (como la barra de pestañas de iOS 26 al bajar).
 * Lógica pura: `navegacion/MenuInferior.tsx` la llama una vez por cuadro de scroll y sólo vuelve a
 * pintar cuando cambia algo.
 *
 * Histéresis a propósito: para minimizar hay que BAJAR `BAJADA_MINIMIZAR_PX` seguidos (un vaivén del
 * dedo no la cierra) y para abrir alcanza con SUBIR `SUBIDA_ABRIR_PX` (la intención de volver
 * alcanza). Igual que `decidirBarra` (lib/barra-al-subir.ts), lo que cuenta es el recorrido desde
 * el `ancla`, no lo que se movió en un cuadro.
 *
 * Siempre abierta cerca del principio (`ZONA_ARRIBA_PX`) y al llegar al final (`ZONA_FINAL_PX`: el
 * footer se ve con el menú entero). `bloqueada` (diálogo, hoja o buscador abierto): no cambia, y el
 * ancla sigue a la posición para que el salto de ese momento no cuente.
 */

export const BAJADA_MINIMIZAR_PX = 24;
export const SUBIDA_ABRIR_PX = 8;
export const ZONA_ARRIBA_PX = 120;
export const ZONA_FINAL_PX = 80;

export interface EstadoIsla {
  minimizada: boolean;
  /** Donde empezó el tramo actual: la posición más alta vista abierta, la más baja minimizada. */
  ancla: number;
}

export interface LecturaIsla {
  y: number;
  /** Scroll máximo (alto del documento menos el de la ventana). */
  max: number;
  bloqueada?: boolean;
}

export function estadoInicialIsla(y: number): EstadoIsla {
  return { minimizada: false, ancla: Math.max(y, 0) };
}

/** ¿La página está en su final? (Ahí la isla va abierta y sin el desvanecido de abajo.) */
export function alFinal(y: number, max: number): boolean {
  return max - y < ZONA_FINAL_PX;
}

/** Próximo estado. Devuelve el MISMO objeto si nada cambió (para comparar por referencia). */
export function decidirIsla(prev: EstadoIsla, lectura: LecturaIsla): EstadoIsla {
  // El rebote de iOS lleva `scrollY` fuera de [0, max]: volver del rebote no es subir ni bajar.
  const max = Math.max(lectura.max, 0);
  const y = Math.min(Math.max(lectura.y, 0), max);
  const con = (minimizada: boolean, ancla: number): EstadoIsla =>
    minimizada === prev.minimizada && ancla === prev.ancla ? prev : { minimizada, ancla };

  if (y < ZONA_ARRIBA_PX || alFinal(y, max)) return con(false, y);
  if (lectura.bloqueada) return con(prev.minimizada, y);

  if (prev.minimizada) {
    if (y < prev.ancla - SUBIDA_ABRIR_PX) return con(false, y);
    return con(true, Math.max(prev.ancla, y));
  }
  if (y > prev.ancla + BAJADA_MINIMIZAR_PX) return con(true, y);
  return con(false, Math.min(prev.ancla, y));
}
