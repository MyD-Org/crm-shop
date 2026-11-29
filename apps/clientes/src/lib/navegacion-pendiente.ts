/**
 * Navegaciones en curso de toda la tienda (módulo puro, sin React).
 *
 * El router de Next hace cada navegación como una transición: mientras el servidor arma la página
 * nueva, la vieja queda quieta y nada dice que algo está pasando. Cada componente que navega con
 * `useNavegarConCarga` anota acá su navegación mientras está pendiente; la barra de progreso de
 * arriba (`BarraProgresoNavegacion`) y la grilla del catálogo leen este registro. Así la búsqueda
 * del header (otro árbol de componentes) también hace que el catálogo muestre su esqueleto.
 */

export type Pendiente = { activo: boolean; destino: string | null };

/** Sin navegaciones en curso (también la foto del servidor para `useSyncExternalStore`). */
export const NINGUNA: Pendiente = { activo: false, destino: null };

export function crearRegistro() {
  const enCurso = new Map<string, string>();
  const suscriptores = new Set<() => void>();
  // Misma referencia entre cambios: `useSyncExternalStore` compara con `Object.is`.
  let actual: Pendiente = NINGUNA;

  const recalcular = () => {
    const destinos = [...enCurso.values()];
    actual = destinos.length ? { activo: true, destino: destinos[destinos.length - 1] } : NINGUNA;
    for (const fn of suscriptores) fn();
  };

  return {
    iniciar(id: string, destino: string) {
      // Un Map conserva el orden de inserción: el último iniciado es el destino visible.
      enCurso.delete(id);
      enCurso.set(id, destino);
      recalcular();
    },
    terminar(id: string) {
      if (enCurso.delete(id)) recalcular();
    },
    leer(): Pendiente {
      return actual;
    },
    suscribir(fn: () => void): () => void {
      suscriptores.add(fn);
      return () => {
        suscriptores.delete(fn);
      };
    },
  };
}

/** El registro de la pestaña (uno por documento). */
export const registroNavegacion = crearRegistro();

/** Rutas que dibujan la grilla del catálogo (`/buscar` redirige a `/catalogo`). */
const RUTAS_CATALOGO = /^\/(?:catalogo|buscar|marcas\/[^/]+)\/?$/;

/** Si la navegación lleva a una grilla de productos (el catálogo o la tienda de una marca). */
export function esDestinoCatalogo(href: string): boolean {
  try {
    return RUTAS_CATALOGO.test(new URL(href, "http://x.example").pathname);
  } catch {
    return false;
  }
}

type ClicDeEnlace = Pick<MouseEvent, "button" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey" | "defaultPrevented">;

/**
 * Un clic que la página puede manejar ella misma: el botón principal sin teclas. Con cmd/ctrl
 * (pestaña nueva), shift (ventana nueva), alt (descargar) o el botón del medio, lo resuelve el
 * navegador con el `href` del enlace, como siempre.
 */
export function esClicSimple(e: ClicDeEnlace): boolean {
  return !e.defaultPrevented && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
}
