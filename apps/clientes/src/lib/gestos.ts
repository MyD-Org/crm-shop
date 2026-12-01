/**
 * Decisiones de los gestos táctiles de la tienda (menú inferior, visor de fotos y carrito).
 * Módulo PURO (sin DOM ni React): el hook que escucha el dedo es `lib/use-gesto.ts`.
 *
 * Mismo criterio que la hoja del DS (`@myd-org/ui`, `sheetDrag`): nada se decide hasta que el dedo
 * se mueve `INTENCION_PX`, y ahí el eje dominante dice de quién es el gesto. Así un scroll vertical
 * nunca se confunde con un deslizamiento de costado.
 */

/** Lo que tiene que moverse el dedo antes de decidir el eje. */
export const INTENCION_PX = 8;

export type Eje = "x" | "y";

/** Eje dominante del gesto, o `null` mientras el dedo no se movió lo suficiente. */
export function decidirEje(dx: number, dy: number): Eje | null {
  if (Math.hypot(dx, dy) < INTENCION_PX) return null;
  return Math.abs(dx) > Math.abs(dy) ? "x" : "y";
}

/**
 * Menú inferior: el ítem que queda bajo el dedo, por su posición horizontal. Fuera de la isla vale
 * el extremo más cercano, y en el hueco entre dos pastillas, la más cercana.
 */
export function indiceBajoDedo(x: number, bordes: readonly { left: number; right: number }[]): number {
  if (bordes.length === 0) return -1;
  let mejor = 0;
  let distancia = Infinity;
  for (let i = 0; i < bordes.length; i++) {
    const { left, right } = bordes[i];
    if (x >= left && x < right) return i;
    const d = x < left ? left - x : x - right;
    if (d < distancia) {
      distancia = d;
      mejor = i;
    }
  }
  return mejor;
}

/** Carrito: cuánto hay que correr la línea a la izquierda para que al soltar se quite. */
export function umbralQuitarLinea(ancho: number): number {
  return Math.max(96, ancho * 0.35);
}

/**
 * Carrito: ¿al soltar se quita la línea? `dx` negativo = hacia la izquierda; `vx` en px/ms (un
 * tirón rápido hacia la izquierda alcanza con menos recorrido).
 */
export function debeQuitarLinea(dx: number, ancho: number, vx: number): boolean {
  if (dx >= 0) return false;
  if (-dx >= umbralQuitarLinea(ancho)) return true;
  return vx <= -0.5 && -dx >= 40;
}

/** Visor de fotos: ¿al soltar se cierra? `dy` positivo = hacia abajo; `vy` en px/ms. */
export function debeCerrarVisor(dy: number, alto: number, vy: number): boolean {
  if (dy <= 0) return false;
  if (dy >= Math.max(100, alto * 0.18)) return true;
  return vy >= 0.5 && dy >= 40;
}

/** Visor de fotos: progreso del cierre (0 = quieto, 1 = a punto de cerrarse), para el fundido. */
export function progresoCierre(dy: number, alto: number): number {
  if (dy <= 0) return 0;
  return Math.min(1, dy / Math.max(200, alto * 0.4));
}
