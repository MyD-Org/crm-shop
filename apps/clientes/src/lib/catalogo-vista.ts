/**
 * Textos y derivaciones de PRESENTACIÓN del catálogo: migas, título,
 * contador, chips de filtros activos, etiqueta de stock, indexabilidad.
 *
 * Módulo puro (sin React ni DB): el Shop no tiene tests de render (vitest en
 * node), así que todo lo que el catálogo muestra y se puede calcular vive
 * acá, con tests. Los componentes de src/components/catalogo sólo lo pintan
 * con el design system.
 *
 * Copy en español formal de usted (CLAUDE.md).
 */
import type { BreadcrumbItem, ProductStock } from "@myd-org/ui";
import { esAPedido } from "@/lib/venta-sin-stock";
import type { Product } from "@/data/products";
import { fmtPesosEnteros } from "@/lib/format";
import { formatMarca, formatRubro } from "@/lib/formato-rubro";
import { nombreAtributo } from "@/lib/catalogo-atributos";
import { carDeClave, etiquetaCar } from "@/lib/catalogo-car";
import { etiquetaValor, type FacetaClave } from "@/lib/catalogo-facetas-registro";
import {
  ORDEN_DEFAULT,
  SOLO_STOCK_DEFAULT,
  VISTA_DEFAULT,
  consultaInterpretada,
  rangoEfectivo,
  type EstadoCatalogo,
  type OrdenCatalogo,
  type RangoPrecio,
} from "@/lib/catalogo-url";

/** Pesos sin decimales, para los bordes del filtro de precio (ver `fmtPesosEnteros`). */
export const fmtPesos = fmtPesosEnteros;

const miles = new Intl.NumberFormat("es-AR");

/**
 * Ubicación: Inicio / Catálogo [/ rubro | / Resultados]. El rubro sólo con
 * UNA categoría tildada (con dos no hay un "dónde estoy" único); con búsqueda
 * el último tramo es "Resultados". El DS marca el último ítem como actual.
 */
export function migas(estado: EstadoCatalogo): BreadcrumbItem[] {
  const items: BreadcrumbItem[] = [
    { label: "Inicio", href: "/" },
    { label: "Catálogo", href: "/catalogo" },
  ];
  if (estado.query || interpretacionVigente(estado)) items.push({ label: "Resultados" });
  else if (estado.soloOfertas && estado.categorias.length === 0) items.push({ label: TEXTOS_OFERTAS.titulo });
  else if (estado.categorias.length === 1)
    items.push({ label: formatRubro(estado.categorias[0]) });
  return items;
}

/**
 * Opciones de orden, en el orden en que se ofrecen. Vive acá y no en un
 * componente porque la usan los dos lugares donde se elige el orden: los
 * controles de la grilla en desktop y la hoja de filtros en mobile.
 *
 * Sin "Más vendidos": nunca hubo un dato de ventas detrás (ordenaba por nombre).
 */
export const ORDENES: { label: string; value: OrdenCatalogo }[] = [
  { label: "Relevancia", value: "relevancia" },
  { label: "Destacados", value: "destacados" },
  { label: "Nombre A-Z", value: "nombre" },
  { label: "Precio: menor a mayor", value: "precio-asc" },
  { label: "Precio: mayor a menor", value: "precio-desc" },
  { label: "Mayor descuento", value: "descuento" },
];

/** Etiqueta corta del orden para la pastilla «Ordenar» del celular (la lista completa usa `label`). */
export const ORDEN_CORTO: Record<OrdenCatalogo, string> = {
  relevancia: "Relevancia",
  destacados: "Destacados",
  nombre: "Nombre",
  "precio-asc": "Menor precio",
  "precio-desc": "Mayor precio",
  descuento: "Descuento",
};

/** Textos de «Solo ofertas» (neutros: sirven a las dos marcas): chip, título, bajada y la página vacía. */
export const TEXTOS_OFERTAS = {
  titulo: "Ofertas",
  chip: "Solo ofertas",
  bajada: (n: number) => `${miles.format(n)} ${n === 1 ? "producto" : "productos"} con precio especial`,
  vacioTitulo: "Por ahora no hay ofertas",
  vacioDescripcion: "Cuando haya productos con precio especial, aparecerán aquí.",
  vacioAccion: "Ver el catálogo",
} as const;

/**
 * ¿Es un orden de verdad? El Select (Radix) a veces avisa un cambio a "" al navegar fuera del
 * catálogo; tomarlo como elección navegaba con el estado viejo (filtros anteriores + `orden=`).
 */
export function esOrden(v: string): v is OrdenCatalogo {
  return ORDENES.some((o) => o.value === v);
}

/**
 * Órdenes que se ofrecen para un estado: "Relevancia" sólo con búsqueda y
 * "Destacados" sólo sin búsqueda, salvo que sea el orden vigente (con
 * `filtrosSinBusqueda` el panel recibe el estado sin `query`, y el Select no
 * puede quedar sin la opción elegida).
 */
export function ordenesPara(estado: Pick<EstadoCatalogo, "query" | "orden" | "soloOfertas">) {
  const fueraDeCaso: OrdenCatalogo = estado.query ? "destacados" : "relevancia";
  // «Mayor descuento» sólo tiene sentido mirando ofertas (o si ya es el orden elegido).
  return ORDENES.filter(
    (o) => (o.value !== fueraDeCaso || o.value === estado.orden) && (o.value !== "descuento" || estado.soloOfertas || estado.orden === "descuento"),
  );
}

/**
 * La consulta original de una búsqueda interpretada (`?ia=`), mientras siga
 * habiendo algo de lo que salió de ella (texto, categorías o atributos). Si el
 * visitante quitó todo, el estado ya no es "lo que entendimos" de nada.
 */
export function interpretacionVigente(estado: EstadoCatalogo): string | undefined {
  const consulta = consultaInterpretada(estado);
  if (!consulta) return undefined;
  return estado.query || estado.categorias.length || estado.atributos.length ? consulta : undefined;
}

/**
 * Título de la página: la búsqueda gana (la que escribió el visitante, aunque
 * se haya interpretado en filtros); si no, la categoría única.
 */
export function tituloCatalogo(estado: EstadoCatalogo): string {
  const interpretada = interpretacionVigente(estado);
  if (interpretada) return `Resultados para "${interpretada}"`;
  if (estado.query) return `Resultados para "${estado.query}"`;
  if (estado.categorias.length === 1) return formatRubro(estado.categorias[0]);
  if (estado.soloOfertas) return TEXTOS_OFERTAS.titulo;
  return "Catálogo";
}

const productos = (n: number) =>
  `${miles.format(n)} ${n === 1 ? "producto" : "productos"}`;

/** Total de resultados: "8.016 productos" (la fila del catálogo en la barra que vuelve al subir). */
export const textoProductos = productos;

/** Bajada del título: "2.626 productos · página 2 de 110". */
export function contadorProductos(total: number, pagina: number, paginas: number): string {
  if (total === 0) return "Sin productos";
  return paginas > 1
    ? `${productos(total)} · página ${pagina} de ${paginas}`
    : productos(total);
}

/** Texto del `role="status"` para lectores de pantalla. */
export function anuncioResultados(
  mostrados: number,
  total: number,
  pagina: number,
  paginas: number
): string {
  if (total === 0) return "Sin resultados";
  return `Mostrando ${mostrados} de ${productos(total)}, página ${pagina} de ${paginas}`;
}

/**
 * Etiqueta de stock cuando quedan pocas unidades y se sabe cuántas: "Quedan
 * 3", un dato y no una alarma. En el resto de los casos `undefined`: el DS
 * pone "Últimas unidades" / "Sin stock" (las cards ya no muestran "En
 * stock": ver `mostrarStockEnCard`).
 */
export function etiquetaStock(
  p: Pick<Product, "stock" | "stockQty" | "ventaSinStock">
): string | undefined {
  if (esAPedido(p)) return p.ventaSinStock?.texto;
  const n = unidadesPositivas(p);
  if (p.stock !== "low" || n == null) return undefined;
  return n === 1 ? "Queda 1" : `Quedan ${miles.format(n)}`;
}

/**
 * ¿La card muestra el estado de stock? Sólo cuando es una excepción (pocas
 * unidades o sin stock): "En stock" en cada card de la grilla es ruido.
 */
export function mostrarStockEnCard(p: Pick<Product, "stock">): boolean {
  return p.stock !== "in";
}

/**
 * Cantidad que se puede mostrar: conocida y mayor a cero, y sólo si el
 * producto no figura sin stock.
 */
function unidadesPositivas(p: Pick<Product, "stock" | "stockQty">): number | undefined {
  const n = p.stockQty;
  return p.stock !== "out" && n != null && Number.isFinite(n) && n > 0 ? n : undefined;
}

/** "12 disponibles" / "1 disponible" junto al estado de stock de la ficha; si no, nada. */
export function textoUnidadesDisponibles(
  p: Pick<Product, "stock" | "stockQty">
): string | undefined {
  const n = unidadesPositivas(p);
  if (n == null) return undefined;
  return `${miles.format(n)} ${n === 1 ? "disponible" : "disponibles"}`;
}

/** Tope de los selectores de cantidad cuando no se conoce el stock. */
export const CANTIDAD_MAXIMA = 999;

/**
 * Cuántas unidades deja elegir el selector de cantidad: las disponibles si se
 * conocen; si no (ítem no inventariable), el tope general.
 */
export function maxCantidad(p: Pick<Product, "stock" | "stockQty" | "ventaSinStock">): number {
  if (p.ventaSinStock) return CANTIDAD_MAXIMA;
  return unidadesPositivas(p) ?? CANTIDAD_MAXIMA;
}

/**
 * Tope del selector de cantidad de una línea del carrito: con modalidad sin stock (o stock
 * desconocido) el tope general; si no, el stock.
 */
export function topeCantidad(l: { stockDisponible: number | null; aceptaSinStock?: boolean }): number {
  if (l.aceptaSinStock || l.stockDisponible == null) return CANTIDAD_MAXIMA;
  return l.stockDisponible;
}

/**
 * Estado de stock que se le pasa a la card del DS: un producto a pedido va en tono `low` (ámbar,
 * "demora"); el DS no tiene tono neutro.
 */
export function stockParaCard(p: Pick<Product, "stock" | "ventaSinStock">): ProductStock {
  return esAPedido(p) ? "low" : p.stock;
}

/** Un chip de filtro activo y el cambio de estado que lo quita. */
export interface ChipFiltro {
  /** Única entre los chips: sirve de `key`. */
  clave: string;
  etiqueta: string;
  removeLabel: string;
  cambios: Partial<EstadoCatalogo>;
}

const hayPrecio = (e: Pick<EstadoCatalogo, "precioMin" | "precioMax">) =>
  e.precioMin != null || e.precioMax != null;

const hayPotencia = (e: Pick<EstadoCatalogo, "potenciaMin" | "potenciaMax">) =>
  e.potenciaMin != null || e.potenciaMax != null;

const watts = (n: number) => `${n.toLocaleString("es-AR")} W`;

/** "Potencia: 10 – 50 W", "Potencia: desde 10 W", "Potencia: hasta 50 W". */
function etiquetaPotencia(estado: EstadoCatalogo): string {
  if (estado.potenciaMin != null && estado.potenciaMax != null)
    return `Potencia: ${estado.potenciaMin.toLocaleString("es-AR")} – ${watts(estado.potenciaMax)}`;
  return estado.potenciaMin != null
    ? `Potencia: desde ${watts(estado.potenciaMin)}`
    : `Potencia: hasta ${watts(estado.potenciaMax ?? 0)}`;
}

function etiquetaPrecio(estado: EstadoCatalogo, rango: RangoPrecio | null): string {
  if (rango) {
    const [min, max] = rangoEfectivo(estado, rango);
    return `Precio: ${fmtPesos(min)} – ${fmtPesos(max)}`;
  }
  // Sin rango real (conjunto vacío) no hay límites contra qué completar.
  if (estado.precioMin != null && estado.precioMax != null)
    return `Precio: ${fmtPesos(estado.precioMin)} – ${fmtPesos(estado.precioMax)}`;
  return estado.precioMin != null
    ? `Precio: desde ${fmtPesos(estado.precioMin)}`
    : `Precio: hasta ${fmtPesos(estado.precioMax ?? 0)}`;
}

/**
 * "Solo con stock" apagado es el default y no se muestra como chip. Prendido
 * sí: el chip "Solo con stock" permite volver al default.
 */
const ETIQUETA_SOLO_CON_STOCK = "Solo con stock";

/** ¿"Solo con stock" está fuera de su default? (cuenta como filtro activo). */
const stockFueraDeDefault = (e: Pick<EstadoCatalogo, "soloStock">) =>
  e.soloStock !== SOLO_STOCK_DEFAULT;

/** Local de retiro para el filtro "Con stock en <local>" (slug + nombre para el texto). */
export interface LocalFiltro {
  slug: string;
  nombre: string;
}

/**
 * Chips de filtros activos, en el orden del panel: categorías → marcas →
 * características (atributos y `car` por tipo) → potencia → precio → stock.
 * `locales` pone el nombre del local en el chip de "Con stock en"; sin él se muestra el slug.
 */
export function chipsActivos(
  estado: EstadoCatalogo,
  rango: RangoPrecio | null,
  locales: LocalFiltro[] = [],
): ChipFiltro[] {
  const chip = (clave: string, etiqueta: string, cambios: Partial<EstadoCatalogo>) => ({
    clave,
    etiqueta,
    removeLabel: `Quitar filtro ${etiqueta}`,
    cambios,
  });
  return [
    ...(estado.soloOfertas ? [chip("ofertas", TEXTOS_OFERTAS.chip, { soloOfertas: undefined })] : []),
    ...estado.categorias.map((c) =>
      chip(`categoria:${c}`, formatRubro(c), {
        categorias: estado.categorias.filter((x) => x !== c),
      })
    ),
    ...estado.marcas.map((m) =>
      chip(`marca:${m}`, `Marca: ${formatMarca(m)}`, { marcas: estado.marcas.filter((x) => x !== m) })
    ),
    ...estado.atributos.map((a) =>
      chip(`atributo:${a}`, nombreAtributo(a), { atributos: estado.atributos.filter((x) => x !== a) })
    ),
    ...estado.caracteristicas.map((c) =>
      chip(`car:${c}`, etiquetaCar(c), { caracteristicas: estado.caracteristicas.filter((x) => x !== c) })
    ),
    ...(hayPotencia(estado)
      ? [chip("potencia", etiquetaPotencia(estado), { potenciaMin: undefined, potenciaMax: undefined })]
      : []),
    ...(hayPrecio(estado)
      ? [
          chip("precio", etiquetaPrecio(estado, rango), {
            precioMin: undefined,
            precioMax: undefined,
          }),
        ]
      : []),
    ...(estado.retiroEn
      ? [
          chip(
            "retiro",
            `Con stock en ${locales.find((l) => l.slug === estado.retiroEn)?.nombre ?? estado.retiroEn}`,
            { retiroEn: undefined },
          ),
        ]
      : stockFueraDeDefault(estado)
        ? [chip("stock", ETIQUETA_SOLO_CON_STOCK, { soloStock: SOLO_STOCK_DEFAULT })]
        : []),
  ];
}

/**
 * Cambios que vuelven los filtros a su default ("Solo con stock" apagado).
 * La búsqueda, el orden y la vista no se nombran, así que `hrefCon` los
 * conserva.
 */
export function limpiarFiltros(): Partial<EstadoCatalogo> {
  return {
    categorias: [],
    marcas: [],
    atributos: [],
    caracteristicas: [],
    precioMin: undefined,
    precioMax: undefined,
    potenciaMin: undefined,
    potenciaMax: undefined,
    soloStock: SOLO_STOCK_DEFAULT,
    retiroEn: undefined,
    soloOfertas: undefined,
  };
}

/**
 * «Solo ofertas» que da 0 sin otro filtro ni búsqueda que lo explique: no hay ofertas vigentes.
 * Con otros filtros, el 0 puede ser de la combinación y va el «sin resultados» de siempre.
 */
export function ofertasVacias(estado: EstadoCatalogo): boolean {
  return !!estado.soloOfertas && !estado.query && contarFiltrosActivos(estado) === 1;
}

/** ¿Hay algún filtro del panel aplicado? (la búsqueda no cuenta). */
export function hayFiltros(estado: EstadoCatalogo): boolean {
  return contarFiltrosActivos(estado) > 0;
}

/** Filtros activos para el contador del botón "Filtros" en mobile. */
export function contarFiltrosActivos(estado: EstadoCatalogo): number {
  return (
    estado.categorias.length +
    estado.marcas.length +
    estado.atributos.length +
    estado.caracteristicas.length +
    (hayPrecio(estado) ? 1 : 0) +
    (hayPotencia(estado) ? 1 : 0) +
    (estado.retiroEn || stockFueraDeDefault(estado) ? 1 : 0) +
    (estado.soloOfertas ? 1 : 0)
  );
}

/**
 * Nombre accesible del botón "Filtros" de mobile: "Filtros (5)" con filtros
 * activos, "Filtros" sin ellos. El número también se ve en un `Badge`.
 */
export function etiquetaBotonFiltros(activos: number): string {
  return activos > 0 ? `Filtros (${activos})` : "Filtros";
}

/**
 * ¿Esta combinación merece estar en el índice de los buscadores? Sólo
 * `/catalogo`, una categoría y sus páginas (con "Solo con stock" en su
 * default); el resto (búsquedas, marcas, precio, incluir sin stock, orden,
 * vista, varias categorías) queda `noindex, follow`:
 * siguen siendo URLs compartibles, pero no se multiplican en el índice.
 */
export function indexable(estado: EstadoCatalogo): boolean {
  return (
    !estado.query &&
    !estado.ia &&
    estado.marcas.length === 0 &&
    estado.atributos.length === 0 &&
    estado.caracteristicas.length === 0 &&
    !hayPrecio(estado) &&
    !hayPotencia(estado) &&
    !stockFueraDeDefault(estado) &&
    !estado.soloOfertas &&
    estado.orden === ORDEN_DEFAULT &&
    estado.vista === VISTA_DEFAULT &&
    estado.categorias.length <= 1
  );
}

/**
 * Ítems de una faceta con su tilde. Un valor tildado que la faceta ya no trae
 * (porque, cruzado con los otros filtros, cuenta cero) se agrega primero con
 * cuenta 0: si desapareciera del panel, sólo se podría quitar desde el chip.
 */
/**
 * Marcas del panel: las que cuentan con los filtros vigentes (en su orden) y, detrás, el resto de
 * las marcas del catálogo con 0, así el panel lista siempre todas (una marca sin stock sigue
 * apareciendo con "Solo con stock" prendido).
 */
export function completarMarcas<F extends { label: string; count: number }>(
  filtradas: F[],
  todas: readonly { label: string; count: number }[],
): (F | { label: string; count: number })[] {
  const presentes = new Set(filtradas.map((m) => m.label));
  const faltantes = todas.filter((m) => !presentes.has(m.label)).map((m) => ({ label: m.label, count: 0 }));
  return [...filtradas, ...faltantes];
}

export function itemsDeFaceta<F extends { label: string; count: number }>(
  facetas: F[],
  tildados: string[],
): ((F | { label: string; count: number }) & { checked: boolean })[] {
  const presentes = new Set(facetas.map((f) => f.label));
  const ausentes = tildados
    .filter((t) => !presentes.has(t))
    .map((label) => ({ label, count: 0, checked: true }));
  return [
    ...ausentes,
    ...facetas.map((f) => ({ ...f, checked: tildados.includes(f.label) })),
  ];
}

/**
 * Regla de ceros del panel (no aplica a categorías ni a marcas, que se listan completas): un ítem con conteo 0 se
 * oculta, salvo que esté tildado (`itemsDeFaceta` lo antepone, con su 0, para poder destildarlo) o
 * sea madre de un ítem que se ve (en el árbol de categorías una madre sin productos directos sigue
 * mostrándose si alguna descendiente cuenta). Un ítem sin conteo (medida activa) no se oculta.
 * `depth` es el nivel del árbol (0 = raíz); los ítems van en orden de lectura.
 */
export function itemsVisibles<T extends { count?: number; checked: boolean; depth?: number }>(
  items: T[],
): T[] {
  const seVe = (i: T) => i.checked || i.count !== 0;
  return items.filter((item, i) => {
    if (seVe(item)) return true;
    const nivel = item.depth ?? 0;
    for (let j = i + 1; j < items.length && (items[j].depth ?? 0) > nivel; j++) {
      if (seVe(items[j])) return true;
    }
    return false;
  });
}

/** Índices de las hijas directas de `facetas[i]` (orden de lectura). */
function hijasDirectas(facetas: { label: string; nivel?: number }[], i: number): number[] {
  const nivel = facetas[i].nivel ?? 1;
  const hijas: number[] = [];
  for (let j = i + 1; j < facetas.length && (facetas[j].nivel ?? 1) > nivel; j++) {
    if ((facetas[j].nivel ?? 1) === nivel + 1) hijas.push(j);
  }
  return hijas;
}

/** Índices de las madres de `facetas[i]`, de la más cercana a la raíz. */
function madresDe(facetas: { label: string; nivel?: number }[], i: number): number[] {
  const madres: number[] = [];
  let nivel = facetas[i].nivel ?? 1;
  for (let j = i - 1; j >= 0 && nivel > 1; j--) {
    const n = facetas[j].nivel ?? 1;
    if (n < nivel) {
      madres.push(j);
      nivel = n;
    }
  }
  return madres;
}

/**
 * Nueva selección de categorías al tildar o destildar `valor`. Tildar una
 * madre ya filtra por toda su rama (ver `filtroCategoriasSql`), así que sus
 * hijas tildadas se sacan: quedarían repetidas en la URL y en los chips.
 * `facetas` va en orden de lectura (cada madre seguida de sus hijas).
 *
 * Destildar una hija que está cubierta por una madre tildada (el filtro la
 * muestra tildada y clicable) saca a la madre y deja tildadas las demás
 * hermanas de cada nivel del camino: "toda Iluminación menos Tubos".
 */
export function alternarCategoria(
  facetas: { label: string; nivel?: number }[],
  seleccion: string[],
  valor: string,
  tildado: boolean,
): string[] {
  if (!tildado) {
    if (seleccion.includes(valor)) return seleccion.filter((x) => x !== valor);
    const iValor = facetas.findIndex((f) => f.label === valor);
    if (iValor < 0) return seleccion;
    const madres = madresDe(facetas, iValor);
    const cubridora = madres.find((m) => seleccion.includes(facetas[m].label));
    if (cubridora == null) return seleccion;
    // Camino desde la madre tildada hasta la hija: en cada nivel quedan
    // tildadas las hermanas que no están en el camino.
    const camino = new Set([...madres, iValor]);
    const agregadas: string[] = [];
    let actual = cubridora;
    while (actual !== iValor) {
      const hijas = hijasDirectas(facetas, actual);
      const siguiente = hijas.find((h) => camino.has(h));
      for (const h of hijas) if (h !== siguiente) agregadas.push(facetas[h].label);
      if (siguiente == null) break;
      actual = siguiente;
    }
    return [...seleccion.filter((x) => x !== facetas[cubridora].label), ...agregadas];
  }
  const i = facetas.findIndex((f) => f.label === valor);
  const hijas = new Set<string>();
  if (i >= 0) {
    const nivel = facetas[i].nivel ?? 1;
    for (let j = i + 1; j < facetas.length && (facetas[j].nivel ?? 1) > nivel; j++) {
      hijas.add(facetas[j].label);
    }
  }
  return [...seleccion.filter((x) => x !== valor && !hijas.has(x)), valor];
}

/**
 * Avisos del panel de características por tipo. Neutros, sin trato (CLAUDE.md, «Registro por
 * marca»): son rótulos del panel y así sirven igual a la tienda de vos y a la de usted.
 */
export const AVISO_ELEGIR_CATEGORIA = "Al elegir una categoría aparecen más filtros";
export const AVISO_ELEGIR_CATEGORIA_ESPECIFICA = "Al elegir una categoría más específica aparecen más filtros";

/**
 * Qué muestra el panel de características entre Disponibilidad y Precio:
 * - `grupos`: las facetas elegidas para el conjunto;
 * - `aviso`: no hay grupos pero conviene decir por qué: sin categoría ni búsqueda ("Elija una
 *   categoría..."), o una categoría raíz (o una búsqueda) sin ninguna clave elegible ("...más específica...");
 * - `vacio`: una categoría hoja sin claves elegibles, o `porClave` ausente (la tabla de atributos no se
 *   puede leer o la consulta falló): no hay nada que decir.
 * Un `car` activo mantiene sus grupos aunque no haya categoría ni búsqueda: hay que poder quitarlo.
 */
export type PanelPorTipo =
  | { modo: "grupos"; grupos: FacetaClave[] }
  | { modo: "aviso"; texto: string }
  | { modo: "vacio" };

export function panelPorTipo(
  porClave: FacetaClave[] | undefined,
  estado: Pick<EstadoCatalogo, "categorias" | "query" | "caracteristicas">,
  categorias: { label: string; nivel?: number }[],
): PanelPorTipo {
  if (porClave === undefined) return { modo: "vacio" };
  if (porClave.length > 0) return { modo: "grupos", grupos: porClave };
  if (estado.categorias.length === 0 && !estado.query) return { modo: "aviso", texto: AVISO_ELEGIR_CATEGORIA };
  // Con categorías elegidas, "más específica" sólo tiene sentido si alguna tiene subcategorías.
  const conHijas = estado.categorias.some((c) => {
    const i = categorias.findIndex((f) => f.label === c);
    return i >= 0 && (categorias[i + 1]?.nivel ?? 1) > (categorias[i].nivel ?? 1);
  });
  return estado.categorias.length === 0 || conHijas
    ? { modo: "aviso", texto: AVISO_ELEGIR_CATEGORIA_ESPECIFICA }
    : { modo: "vacio" };
}

/**
 * Ítems de una faceta por tipo de lista con su tilde (`car` de esa clave). Un valor tildado que la faceta
 * ya no trae (cruzado con los otros filtros cuenta 0) se antepone con 0, como en el resto del panel.
 */
export function itemsDeFacetaClave(
  faceta: Extract<FacetaClave, { control: "lista" }>,
  car: readonly string[],
): { value: string; label: string; count: number; checked: boolean }[] {
  const tildados = carDeClave(car, faceta.clave);
  const items = itemsDeFaceta(
    faceta.items.map((i) => ({ label: i.valor, count: i.count, etiqueta: i.etiqueta })),
    tildados,
  );
  return items.map((i) => ({
    value: i.label,
    label: "etiqueta" in i ? i.etiqueta : etiquetaValor(faceta.clave, i.label),
    count: i.count,
    checked: i.checked,
  }));
}
