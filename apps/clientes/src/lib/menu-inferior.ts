/**
 * Menú inferior del celular (debajo de `lg`, diseño 2B de la tanda 2 de
 * navegación mobile): qué ítem está activo según la ruta, en qué páginas no
 * se muestra y los textos que dependen de un número. Módulo PURO (sin
 * `next/*` ni DOM): lo usa `components/navegacion/MenuInferior.tsx`.
 */

export type IdItemMenuInferior = "inicio" | "catalogo" | "carrito" | "cuenta";

/** Hub de la cuenta (con y sin sesión). `/mi-cuenta` exige sesión: ver `app/cuenta/page.tsx`. */
export const HREF_CUENTA = "/cuenta";
export const HREF_CARRITO = "/carrito";
/** Ítem «Catálogo»: el catálogo entero (las categorías están en sus filtros). */
export const HREF_CATALOGO = "/catalogo";

/** Pathname sin query, hash ni barra final ("/" queda "/"). */
function limpiar(pathname: string): string {
  const sinQuery = pathname.split(/[?#]/)[0];
  const sinBarra = sinQuery.replace(/\/+$/, "");
  return sinBarra === "" ? "/" : sinBarra;
}

/** ¿`ruta` es `base` o algo debajo de `base`? (`/marcas` y `/marcas/x`, pero no `/marcasx`). */
function bajo(ruta: string, base: string): boolean {
  return ruta === base || ruta.startsWith(`${base}/`);
}

/**
 * Páginas sin menú: la ficha y el carrito tienen su propia barra de compra
 * abajo, y el checkout (y el pago por enlace, `/pagar/<token>`) es un embudo
 * que no se interrumpe. Nunca dos barras fijas abajo.
 *
 * Es el mecanismo principal (el componente no se pinta). La regla de CSS sobre
 * `[data-barra-compra]` / `[data-sin-footer-mobile]` en globals.css queda de
 * respaldo para cualquier página nueva con barra propia.
 */
export function ocultaMenuInferior(pathname: string, carritoConProductos = true): boolean {
  const ruta = limpiar(pathname);
  return (
    ruta.startsWith("/producto/") ||
    // El carrito sólo tiene su barra de compra con productos: vacío, el menú es la salida.
    (bajo(ruta, HREF_CARRITO) && carritoConProductos) ||
    bajo(ruta, "/checkout") ||
    ruta.startsWith("/pagar/")
  );
}

/**
 * Rutas sin la barra que vuelve al subir: el checkout y el pago por enlace son un embudo (sin
 * buscador que distraiga del pago). `null` = ruta todavía desconocida (shell): se muestra.
 */
export function ocultaBarraAlSubir(pathname: string | null): boolean {
  if (pathname === null) return false;
  const ruta = limpiar(pathname);
  return bajo(ruta, "/checkout") || ruta.startsWith("/pagar/");
}

/**
 * Ítem marcado como página actual. Catálogo vale para todo lo que es
 * recorrer el catálogo (catálogo, búsqueda, marcas, ofertas); Cuenta, para el
 * hub, Mi cuenta y el ingreso. Cualquier otra ruta, ninguno.
 */
export function itemActivo(pathname: string): IdItemMenuInferior | null {
  const ruta = limpiar(pathname);
  if (ruta === "/") return "inicio";
  if (["/catalogo", "/buscar", "/marcas", "/ofertas"].some((b) => bajo(ruta, b))) return "catalogo";
  if (bajo(ruta, HREF_CARRITO)) return "carrito";
  if ([HREF_CUENTA, "/mi-cuenta", "/ingresar", "/registro"].some((b) => bajo(ruta, b))) return "cuenta";
  return null;
}

/** Número del contador del carrito: unidades, con tope visual. 0 = sin contador. */
export function textoContadorCarrito(unidades: number): string | null {
  if (unidades <= 0) return null;
  return unidades > 99 ? "99+" : String(unidades);
}

/** Nombre accesible del ítem Carrito: el contador visual no se lee solo. */
export function etiquetaCarrito(unidades: number): string {
  if (unidades <= 0) return "Carrito";
  return unidades === 1 ? "Carrito, 1 unidad" : `Carrito, ${unidades} unidades`;
}

/**
 * Vistas con la flecha «Volver» en el header del celular: todas menos las que son pestañas del menú
 * inferior (Inicio, Catálogo y la búsqueda, Carrito, Cuenta), que se recorren con el menú. `null`
 * (ruta todavía desconocida): sin flecha.
 */
export function conFlechaVolver(pathname: string | null): boolean {
  if (pathname === null) return false;
  const ruta = limpiar(pathname);
  return !["/", "/catalogo", "/buscar", HREF_CARRITO, HREF_CUENTA].includes(ruta);
}

/**
 * A dónde lleva «Volver» cuando no hay una página anterior de la tienda (se entró directo, por
 * ejemplo desde Google o un link de WhatsApp): la sección madre de la vista.
 */
export function destinoVolver(pathname: string): string {
  const ruta = limpiar(pathname);
  if (ruta.startsWith("/producto/") || bajo(ruta, "/marcas") || bajo(ruta, "/ofertas")) return HREF_CATALOGO;
  if (bajo(ruta, "/mi-cuenta") || bajo(ruta, "/favoritos")) return HREF_CUENTA;
  if (bajo(ruta, "/checkout")) return HREF_CARRITO;
  return "/";
}
