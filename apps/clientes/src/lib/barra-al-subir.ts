/**
 * Cuándo se ve la barra que vuelve al subir (header 1A, debajo de `lg`): una barra fija arriba con
 * el buscador y, en el catálogo, la fila de Filtros / Ordenar / total. Lógica pura: el componente
 * (navegacion/BarraAlSubir.tsx) la llama una vez por cuadro de scroll y sólo toca el DOM cuando cambia `visible`.
 *
 * - Mientras el header real está a la vista (`y < inicio`) no se muestra: ya está el header.
 * - Pasado el header, aparece al subir más de `umbral` px y se esconde al bajar más de `umbral` px.
 *   Lo que se compara es el recorrido acumulado desde el `ancla` (el punto donde empezó el tramo
 *   actual), no lo que se movió en un cuadro: arrastrando despacio cada cuadro mueve 1–3 px.
 * - `bloqueada` (buscador con foco, hoja de filtros u otro diálogo abierto, buscador a pantalla
 *   completa): pasado el header no cambia nada, pero el ancla sigue a la posición; así el teclado o
 *   el bloqueo de scroll no la esconden, y al soltarse no se cuenta como recorrido el salto de ese
 *   momento. En la zona del header se esconde igual.
 */

/** Recorrido mínimo (px) en un sentido para mostrar o esconder la barra. */
export const UMBRAL_BARRA_PX = 8;

export interface EstadoBarra {
  visible: boolean;
  /** Posición donde empezó el tramo actual: la más alta vista con la barra a la vista, la más baja sin ella. */
  ancla: number;
}

export interface LecturaScroll {
  /** `scrollY` actual. */
  y: number;
  /** Scroll máximo de la página (alto del documento menos el de la ventana). */
  max: number;
  /** Posición desde la que el header real ya no se ve (su borde inferior en el documento). */
  inicio: number;
  /** No decidir: algo tiene la barra o el scroll tomados (ver arriba). */
  bloqueada?: boolean;
  umbral?: number;
}

export function estadoInicialBarra(y: number): EstadoBarra {
  return { visible: false, ancla: Math.max(y, 0) };
}

/**
 * Próximo estado de la barra. Devuelve el MISMO objeto si nada cambió, para que quien llama pueda
 * comparar por referencia.
 */
export function decidirBarra(prev: EstadoBarra, lectura: LecturaScroll): EstadoBarra {
  const umbral = lectura.umbral ?? UMBRAL_BARRA_PX;
  // El rebote de iOS lleva `scrollY` por debajo de 0 o más allá del final: volver del rebote del
  // fondo no es "subir" y no tiene que mostrar la barra.
  const y = Math.min(Math.max(lectura.y, 0), Math.max(lectura.max, 0));
  const con = (visible: boolean, ancla: number): EstadoBarra =>
    visible === prev.visible && ancla === prev.ancla ? prev : { visible, ancla };

  // Primero el header: aunque algo tenga el scroll tomado, si una navegación llevó la página arriba
  // la barra no puede quedar encima del header real (nada la reevaluaría hasta el próximo scroll).
  if (y < lectura.inicio) return con(false, y);
  if (lectura.bloqueada) return con(prev.visible, y);

  if (prev.visible) {
    if (y > prev.ancla + umbral) return con(false, y);
    return con(true, Math.min(prev.ancla, y));
  }
  if (y < prev.ancla - umbral) return con(true, y);
  return con(false, Math.max(prev.ancla, y));
}
