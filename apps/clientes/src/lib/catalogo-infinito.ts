/**
 * Catálogo con scroll infinito en el celular (diseño 3A, tanda 2 de navegación mobile).
 *
 * Debajo de `lg` la paginación se reemplaza por tandas: al acercarse al final llegan los 24
 * siguientes del mismo estado del catálogo (`/api/shop/catalogo/tanda`) y la grilla acumula.
 * Desktop sigue con la paginación de siempre.
 *
 * `?hasta=N` (sólo lo escribe el cliente, con `history.replaceState`) dice hasta qué página se
 * cargó, para que al RECARGAR la página renderice `pagina..N` juntas y el scroll del navegador caiga
 * en su lugar. Volver desde una ficha no lo necesita: Next conserva la ruta con `<Activity>` y la
 * grilla acumulada sigue viva.
 *
 * `hasta` vive FUERA de `EstadoCatalogo` a propósito: `leerEstado` no lo lee y `hrefCatalogo` no lo
 * escribe, así que no entra en el canonical, ni en `indexable`, ni en la comparación de desfase de
 * `CatalogoClient` (que dispararía `router.refresh()` y la silueta en cada tanda), y ningún enlace
 * armado desde el estado lo arrastra (cambiar un filtro vuelve a empezar).
 *
 * Módulo puro: lo usan la página, la ruta y el cliente.
 */
import { hrefCatalogo, type EstadoCatalogo, type ParamCrudo } from "@/lib/catalogo-url";
import { textosDe, type ElegirTexto } from "@/lib/registro";

/** Productos por tanda: los de una página del catálogo (`PRODUCTOS_POR_PAGINA`, lo fija un test). */
export const POR_TANDA = 24;

/**
 * Tope de páginas que la página renderiza juntas con `?hasta=` (cada una es una lectura más). Más
 * allá, la recarga muestra las primeras 10 desde `pagina` y el resto vuelve a llegar por tandas.
 */
export const TOPE_PAGINAS_JUNTAS = 10;

/** Parámetro de la URL con la última página cargada. */
export const PARAM_HASTA = "hasta";

/** Ruta de la tanda siguiente (mismos parámetros que `/catalogo`). */
export const RUTA_TANDA = "/api/shop/catalogo/tanda";

/**
 * Última página a renderizar leída de `?hasta=`: entero mayor que `pagina`, recortado al tope de
 * páginas juntas. Basura, menor o igual a `pagina` ⇒ `undefined` (una página sola, como siempre).
 */
export function leerHasta(v: ParamCrudo, pagina: number): number | undefined {
  const n = Number(Array.isArray(v) ? v[0] : v);
  if (!Number.isFinite(n)) return undefined;
  const hasta = Math.trunc(n);
  if (hasta <= pagina) return undefined;
  return Math.min(hasta, pagina + TOPE_PAGINAS_JUNTAS - 1);
}

/** Páginas que la página suma a `pagina` por `?hasta=` (`pagina+1..hasta`; vacío sin `hasta`). */
export function paginasExtra(pagina: number, hasta: ParamCrudo): number[] {
  const h = leerHasta(hasta, pagina);
  return h ? Array.from({ length: h - pagina }, (_, i) => pagina + 1 + i) : [];
}

/**
 * Junta la página pedida con las de `?hasta=` (`extras`, leídas en paralelo; `null` = falló): sólo
 * páginas seguidas y tal como se pidieron (la lectura recorta una página de más a la última, que ya
 * estaría repetida), sin productos repetidos. Corta en la primera que falla o no coincide: lo que
 * falta vuelve a llegar por tandas. `hasta` es la última página incluida.
 */
export function juntarPaginas<P extends { id: string }>(
  primera: { pagina: number; productos: P[] },
  extras: readonly number[],
  siguientes: readonly ({ pagina: number; productos: P[] } | null)[],
): { productos: P[]; hasta: number } {
  let hasta = primera.pagina;
  let productos = primera.productos;
  for (const [i, s] of siguientes.entries()) {
    if (!s || s.pagina !== extras[i] || extras[i] !== hasta + 1) break;
    productos = acumular(productos, s.productos);
    hasta = s.pagina;
  }
  return { productos, hasta };
}

/**
 * La URL actual con `hasta` puesto (o quitado con `null`), sin tocar el resto de los parámetros: se
 * reemplaza la entrada del historial tal como está, no se reconstruye desde el estado.
 */
export function urlConHasta(pathname: string, search: string, hasta: number | null): string {
  const sp = new URLSearchParams(search);
  if (hasta == null) sp.delete(PARAM_HASTA);
  else sp.set(PARAM_HASTA, String(hasta));
  const qs = sp.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

/** URL de la ruta que trae la página `pagina` del estado (mismos parámetros que el catálogo). */
export function hrefTanda(estado: EstadoCatalogo, pagina: number): string {
  const href = hrefCatalogo({ ...estado, pagina });
  const i = href.indexOf("?");
  return i < 0 ? RUTA_TANDA : `${RUTA_TANDA}${href.slice(i)}`;
}

/**
 * Qué tandas pertenecen a qué grilla. Cambia con otro estado (filtros, orden, búsqueda, vista,
 * página de inicio), con otra cantidad de páginas renderizadas por el servidor (una recarga o un
 * `router.refresh()` con `?hasta=`) y con una entrada nueva a la ruta (`bfcacheId` de Next: cambia
 * con un push desde otra página y se mantiene con atrás/adelante). Las tandas de otra clave se
 * descartan al renderizar.
 */
export function claveTandas(estado: EstadoCatalogo, hastaServidor: number, entrada: string): string {
  return `${hrefCatalogo(estado)}|${hastaServidor}|${entrada}`;
}

/** Suma `nuevos` a `previos` sin repetir productos (por id), en orden de llegada. */
export function acumular<P extends { id: string }>(previos: readonly P[], nuevos: readonly P[]): P[] {
  const vistos = new Set(previos.map((p) => p.id));
  const sumados: P[] = [];
  for (const p of nuevos) {
    if (vistos.has(p.id)) continue;
    vistos.add(p.id);
    sumados.push(p);
  }
  return sumados.length ? [...previos, ...sumados] : [...previos];
}

/** Lo que responde la ruta de la tanda. */
export interface RespuestaTanda<P> {
  productos: P[];
  /** Página efectiva (la ruta la recorta a la última que existe). */
  pagina: number;
  paginas: number;
  total: number;
}

/** Tandas traídas por el cliente sobre lo que renderizó el servidor. */
export interface Tandas<P> {
  clave: string;
  /** Sólo lo que llegó por tandas: lo del servidor viene en las props (puede refrescarse). */
  extras: P[];
  /** Última página cargada. */
  hasta: number;
  /** No hay nada más que pedir (llegó la última página, o la respuesta ya no trae nada nuevo). */
  fin: boolean;
}

/**
 * Aplica la respuesta de la página `pedida`. Termina (sin sumar) si la ruta recortó la página —el
 * catálogo se achicó entre tandas— o si no llegó ningún producto nuevo: así nunca se vuelve a pedir
 * lo mismo en un loop.
 */
export function aplicarTanda<P extends { id: string }>(
  t: Tandas<P>,
  base: readonly P[],
  pedida: number,
  r: RespuestaTanda<P>,
): Tandas<P> {
  if (r.pagina !== pedida) return { ...t, fin: true };
  const todos = acumular([...base, ...t.extras], r.productos);
  const nuevos = todos.slice(base.length + t.extras.length);
  if (nuevos.length === 0) return { ...t, hasta: pedida, fin: true };
  return { ...t, extras: [...t.extras, ...nuevos], hasta: pedida, fin: pedida >= r.paginas };
}

/** Si queda algo por traer. */
export function hayMas(hasta: number, paginas: number, fin: boolean): boolean {
  return !fin && hasta < paginas;
}

/**
 * Si el observador del final tiene que pedir la tanda siguiente: sólo en el celular, con el final a
 * la vista, sin otro pedido en vuelo, sin un error pendiente (ése se reintenta a mano) y con algo
 * más para traer.
 */
export function debePedir(a: {
  activo: boolean;
  visible: boolean;
  enVuelo: boolean;
  error: boolean;
  hasta: number;
  paginas: number;
  fin: boolean;
}): boolean {
  return a.activo && a.visible && !a.enVuelo && !a.error && hayMas(a.hasta, a.paginas, a.fin);
}

/** «Mostrando 48 de 8.016» (es-AR), con «· cargando más…» mientras llega la tanda. */
export function textoMostrando(mostrados: number, total: number, cargando = false): string {
  const n = (x: number) => x.toLocaleString("es-AR");
  return `Mostrando ${n(Math.min(mostrados, total))} de ${n(total)}${cargando ? " · cargando más…" : ""}`;
}

/** Textos del final de la grilla, con el trato de la marca (`lib/registro.ts`). */
export const textosInfinito = (r: ElegirTexto) =>
  ({
    verMas: "Ver más productos",
    error: r(
      "No se pudieron cargar más productos. Revise su conexión e inténtelo de nuevo.",
      "No se pudieron cargar más productos. Revisá tu conexión y probá de nuevo.",
    ),
    reintentar: "Reintentar",
    volverArriba: "Volver arriba",
  }) as const;

/** La versión de usted, la de siempre (los textos neutros sirven a cualquier marca). */
export const TEXTOS_INFINITO = textosInfinito(textosDe("usted"));

/**
 * Página e índice (dentro de su página) del producto `indice` de la grilla acumulada, que arranca
 * en `paginaInicial`: lo que espera la telemetría del clic en un resultado.
 */
export function posicionEnPagina(paginaInicial: number, indice: number): { pagina: number; indice: number } {
  return { pagina: paginaInicial + Math.floor(indice / POR_TANDA), indice: indice % POR_TANDA };
}
