/**
 * Lecturas PÚBLICAS del catálogo cacheadas (Cache Components,
 * `'use cache: remote'` = Runtime Cache de Vercel, compartida entre
 * instancias). Las usan los huecos por request del header (nav), la home
 * (destacados), el catálogo y la ficha: así un visitante anónimo no despierta
 * la base y el listado sale en milisegundos.
 *
 * Reglas (ver docs/arquitectura-integraciones.md, "Caché de datos"):
 * - Sólo datos que son iguales para todos: precio de la lista principal,
 *   stock disponible, curaduría. Nada del visitante (identidad, lista de
 *   precios del cliente, favoritos) entra en la clave ni en el valor. El
 *   carrito, la cotización, el checkout y el pedido NO pasan por acá: cotizan
 *   del espejo en vivo (src/lib/cotizacion.ts).
 * - Los flags llegan como argumento (`flagsPublicos()`, evaluado por request
 *   afuera): son parte de la clave.
 * - La cuenta de precios del despliegue (`shopCuentaPrecios()`, change
 *   `precios-desde-listas-alegra`) se resuelve en la función pública, AFUERA del
 *   scope cacheado, y entra como primer argumento de cada función cacheada que lee
 *   productos: el entorno no es parte de la clave, el argumento sí. Lo vigila
 *   `cache-guardas.test.ts`.
 * - Con el flag `disponibilidad-sucursal`, la sucursal de la zona del visitante
 *   (y sus reglas) llega como argumento `disp` (`ContextoDisponibilidad`): NUNCA
 *   se lee la cookie adentro de un scope cacheado. Una entrada por sucursal de
 *   zona; sin `disp` (flag apagado) la clave y el resultado son los de siempre.
 * - Tag `catalogo` (src/lib/cache-tags.ts) y perfil `catalogo` de
 *   next.config.ts (expire 15 min = TTL de seguridad). Lo invalidan el aviso
 *   del CRM (`/api/internal/catalogo/revalidar`, al terminar la sync o un
 *   drenaje de stock con cambios, y al guardar overlay/categorías) y los
 *   pedidos del Shop (reservan o liberan stock).
 * - Las lecturas con muchos valores posibles (búsqueda por texto, rango de
 *   precio) NO se cachean: cada una sería una entrada nueva que casi nunca se
 *   vuelve a pedir (sólo gasta escrituras de la cuota).
 * - Cada función loguea `[cache] <nombre> miss` en su cuerpo: sólo corre
 *   cuando no hubo acierto. Es la forma de verificar la caché en los logs.
 *
 * - Si la lectura cacheada misma falla (la Runtime Cache tiró "Connection
 *   closed." en prod), se lee lo mismo sin caché (`conRespaldoSinCache`).
 *
 * Plan B (cuota de Runtime Cache): cambiar `'use cache: remote'` por
 * `'use cache'` en este archivo. Sigue siendo
 * correcto; sólo baja el acierto entre instancias.
 */
import { cacheLife, cacheTag } from "next/cache";
import type { Product } from "@/data/products";
import { esIdProducto } from "./id-producto";
import { frasesDeNombres, type FraseCatalogo } from "./buscador-frases";
import { SINONIMOS } from "./busqueda-v2/entender/sinonimos";
import {
  getCatalogo,
  getProductosPorSkus,
  getCandidatosCategoria,
  getCandidatosHermanas,
  getCategoriaExacta,
  getCategorias,
  getProductosPorIds,
  getFacetas,
  getFacetaCategorias,
  getIdAlternativoDeVariante,
  getMarcasDelCatalogo,
  getNombresConStock,
  getPaginaCatalogo,
  getProducto,
  getRutaCategoriaPropia,
  type Faceta,
  type Facetas,
  type FiltrosCatalogo,
  type FiltrosSinTexto,
  type PaginaCatalogo,
} from "./catalog";
import { conRespaldoSinCache } from "./cache-respaldo";
import { shopCuentaPrecios } from "./cuenta-alegra";
import { MINIMO_RELACIONADOS, ordenarRelacionados } from "./relacionados-ranking";
import { TAG_CATALOGO } from "./cache-tags";
import { esMedidaId } from "./catalogo-atributos-medida";
import { leerIdCar } from "./catalogo-car";
import { SOLO_STOCK_DEFAULT, type OrdenCatalogo } from "./catalogo-url";
import { elegirDestacados } from "./destacados";
import type { ContextoDisponibilidad } from "./disponibilidad-contexto";
import type { MedioCuotas } from "./cuotas-sin-interes";

import { agotadoSinModalidad } from "./venta-sin-stock";
import { SIN_MEDIOS_PRECIO, type MedioPrecio, type MediosPrecio } from "./medios-precio";
import type { CampaniaActiva } from "./campanias/vigentes";

/** Categoría de Alegra que alimenta los destacados de la home. */
const CATEGORIA_DESTACADOS = "ILUMINACION";

/**
 * `agrupar` es el flag `variantes-selector` (un representante por modelo, overlay del ancla). Apagado
 * NO se pasa a la capa de consultas: las llamadas son las de siempre, byte a byte. Viaja siempre como
 * argumento (nunca se lee acá) para que sea parte de la clave de las cachés.
 */
const conAgrupar = (agrupar: boolean | undefined): { agrupar?: true } => (agrupar ? { agrupar: true } : {});

/**
 * ¿Vale la pena cachear esta combinación de filtros? No con búsqueda por
 * texto ni rango de precio: tienen demasiados valores posibles y casi nunca
 * se repiten (ver la guía de `use cache: remote`, "Cache key considerations").
 */
export function filtrosCacheables(filtros: FiltrosCatalogo): boolean {
  return (
    // El texto (`texto`) es una consulta libre, en cualquiera de sus formas (y el plan de la búsqueda
    // v2 sale de ella): tantas claves como búsquedas.
    !filtros.texto?.q.trim() &&
    !filtros.texto?.plan &&
    !filtros.texto?.tolerante &&
    !filtros.texto?.codigo &&
    // Una medida (`corriente_a:20`) tiene tantos valores posibles como el precio: una clave por cada uno.
    !filtros.atributos?.some(esMedidaId) &&
    filtros.precioMin == null &&
    filtros.precioMax == null &&
    // La potencia es un rango libre como el precio: multiplicaría las claves de la caché.
    filtros.potenciaMin == null &&
    filtros.potenciaMax == null &&
    // Un `car` de rango (`flujo_lm:800-1200`) es un rango libre; los de lista (`polos:2`) son pocos
    // valores por categoría y entran en la clave con el resto de los filtros (y la marca `facetasPorTipo`).
    !filtros.caracteristicas?.some((id) => leerIdCar(id)?.op === "rango")
  );
}

export interface ArgsPaginaPublica {
  filtros: FiltrosCatalogo;
  orden: OrdenCatalogo;
  pagina: number;
  soloVisibles: boolean;
  /** Flag `variantes-selector` (`flagsPublicos().variantes`). Ausente = apagado. */
  agrupar?: boolean;
  /** Flag `disponibilidad-sucursal` (ver `ContextoDisponibilidad`). */
  disp?: ContextoDisponibilidad;
  /**
   * Medio destacado ("$X con <Medio>" en las cards). Argumento y no lectura adentro: es parte de la
   * clave de la caché, así cambiar el enlace o el destacado se ve aunque el ping falle.
   */
  destacado?: MedioPrecio | null;
  /** Cuotas sin interés de las cards (flag `cuotas-cobro`): también parte de la clave de la caché. */
  cuotas?: MedioCuotas[] | null;
  /**
   * Campañas de precios activas en el request (`campaniasVigentes()`): parte de la clave de la caché,
   * así el precio de campaña aparece y desaparece en el minuto exacto del inicio y del fin.
   */
  campanias?: CampaniaActiva[] | null;
}

async function paginaCacheada(cuenta: string, args: ArgsPaginaPublica): Promise<PaginaCatalogo> {
  "use cache: remote";
  cacheTag(TAG_CATALOGO);
  cacheLife("catalogo");
  console.info("[cache] catalogo-pagina miss");
  return getPaginaCatalogo(cuenta, conMedios(args));
}

/** Los medios que dibujan las cards: el destacado y las cuotas sin interés (la ficha va aparte). */
function conMedios<
  T extends { destacado?: MedioPrecio | null; cuotas?: MedioCuotas[] | null; campanias?: CampaniaActiva[] | null },
>(args: T): Omit<T, "destacado" | "cuotas" | "campanias"> & { mediosPrecio?: MediosPrecio } {
  const { destacado, cuotas, campanias, ...resto } = args;
  return destacado || cuotas?.length || campanias?.length
    ? {
        ...resto,
        mediosPrecio: {
          ...SIN_MEDIOS_PRECIO,
          destacado: destacado ?? null,
          ...(cuotas?.length ? { cuotas } : {}),
          ...(campanias?.length ? { campanias } : {}),
        },
      }
    : resto;
}

/**
 * Una página del catálogo público. Si la base falla, TIRA (el error no se
 * cachea): la página muestra su error en vez de un catálogo vacío.
 */
export function paginaCatalogoPublica(args: ArgsPaginaPublica): Promise<PaginaCatalogo> {
  const cuenta = shopCuentaPrecios();
  const directa = () => getPaginaCatalogo(cuenta, conMedios(args));
  return filtrosCacheables(args.filtros)
    ? conRespaldoSinCache("catalogo-pagina", () => paginaCacheada(cuenta, args), directa)
    : directa();
}

/**
 * Una página del catálogo para una página de marca (`/marcas/<slug>`): los mismos filtros y caché
 * que `paginaCatalogoPublica`, pero SIN texto (el tipo no lo admite). El texto de una búsqueda lo
 * arma sólo el motor (`busqueda-v2/motor.ts`); una página de marca nunca busca.
 */
/**
 * Primera página de «Solo ofertas» con stock por mayor descuento (bloque de ofertas de la home), de
 * la misma caché que el catálogo: las campañas activas son parte de la clave. Sin texto.
 */
export function paginaOfertasPublica(args: Omit<ArgsPaginaPublica, "filtros" | "orden" | "pagina">): Promise<PaginaCatalogo> {
  return paginaCatalogoPublica({ ...args, filtros: { soloOfertas: true, soloStock: true }, orden: "descuento", pagina: 1 });
}

export function paginaMarcaPublica(args: Omit<ArgsPaginaPublica, "filtros"> & { filtros: FiltrosSinTexto }): Promise<PaginaCatalogo> {
  return paginaCatalogoPublica(args);
}

function leerFacetas(
  cuenta: string,
  filtros: FiltrosCatalogo,
  soloVisibles: boolean,
  disp: ContextoDisponibilidad | undefined,
  agrupar: boolean,
): Promise<Facetas> {
  if (agrupar) return getFacetas(cuenta, filtros, soloVisibles, disp, true);
  return disp ? getFacetas(cuenta, filtros, soloVisibles, disp) : getFacetas(cuenta, filtros, soloVisibles);
}

async function facetasCacheadas(
  cuenta: string,
  filtros: FiltrosCatalogo,
  soloVisibles: boolean,
  disp?: ContextoDisponibilidad,
  agrupar = false,
): Promise<Facetas> {
  "use cache: remote";
  cacheTag(TAG_CATALOGO);
  console.info("[cache] catalogo-facetas miss");
  const facetas = await leerFacetas(cuenta, filtros, soloVisibles, disp, agrupar);
  // Facetas por tipo pedidas que no salieron (la consulta falló y degradó): no se guardan por el TTL del catálogo.
  // Dos llamadas con el perfil literal: `cacheLife` tipa cada perfil por overload y no acepta la unión.
  if (filtros.facetasPorTipo && facetas.porClave === undefined) cacheLife("degradado");
  else cacheLife("catalogo");
  return facetas;
}

/** Facetas del catálogo público (mismo criterio de cacheo que la página). */
export function facetasPublicas(
  filtros: FiltrosCatalogo,
  soloVisibles: boolean,
  disp?: ContextoDisponibilidad,
  /** Flag `variantes-selector`: las facetas cuentan un producto por modelo. */
  agrupar = false,
): Promise<Facetas> {
  const cuenta = shopCuentaPrecios();
  const directa = () => leerFacetas(cuenta, filtros, soloVisibles, disp, agrupar);
  return filtrosCacheables(filtros)
    ? conRespaldoSinCache(
        "catalogo-facetas",
        () =>
          agrupar
            ? facetasCacheadas(cuenta, filtros, soloVisibles, disp, true)
            : facetasCacheadas(cuenta, filtros, soloVisibles, disp),
        directa,
      )
    : directa();
}

function leerCategoriasTotales(
  cuenta: string,
  soloVisibles: boolean,
  disp: ContextoDisponibilidad | undefined,
  agrupar: boolean,
) {
  const filtros = { soloStock: SOLO_STOCK_DEFAULT };
  if (agrupar) return getFacetaCategorias(cuenta, filtros, soloVisibles, disp, true);
  return disp
    ? getFacetaCategorias(cuenta, filtros, soloVisibles, disp)
    : getFacetaCategorias(cuenta, filtros, soloVisibles);
}

async function categoriasTotalesCacheadas(
  cuenta: string,
  soloVisibles: boolean,
  disp?: ContextoDisponibilidad,
  agrupar = false,
): Promise<Faceta[]> {
  "use cache: remote";
  cacheTag(TAG_CATALOGO);
  cacheLife("catalogo");
  console.info("[cache] catalogo-categorias-totales miss");
  return leerCategoriasTotales(cuenta, soloVisibles, disp, agrupar);
}

/**
 * El árbol de categorías del panel de filtros con el TOTAL FIJO de cada una: el del catálogo sin
 * búsqueda ni otros filtros (sólo visibilidad y el default de stock). No depende de lo que el
 * visitante busca ni filtre, así que es una sola clave de la caché compartida (tag `catalogo`) y
 * no suma consultas por request. Si la base falla, TIRA (no se cachea).
 */
export function categoriasTotalesPublicas(
  soloVisibles: boolean,
  disp?: ContextoDisponibilidad,
  /** Flag `variantes-selector`: el total de cada categoría cuenta un producto por modelo. */
  agrupar = false,
): Promise<Faceta[]> {
  const cuenta = shopCuentaPrecios();
  const directa = () => leerCategoriasTotales(cuenta, soloVisibles, disp, agrupar);
  return conRespaldoSinCache(
    "catalogo-categorias-totales",
    () =>
      agrupar
        ? categoriasTotalesCacheadas(cuenta, soloVisibles, disp, true)
        : categoriasTotalesCacheadas(cuenta, soloVisibles, disp),
    directa,
  );
}

async function marcasDelCatalogoCacheadas(
  cuenta: string,
  soloVisibles: boolean,
  disp?: ContextoDisponibilidad,
  agrupar = false,
): Promise<Faceta[]> {
  "use cache: remote";
  cacheTag(TAG_CATALOGO);
  cacheLife("catalogo");
  console.info("[cache] catalogo-marcas-todas miss");
  return getMarcasDelCatalogo(cuenta, soloVisibles, disp, agrupar);
}

/**
 * Todas las marcas del catálogo para el panel de filtros (sin búsqueda, filtros ni stock): una sola
 * clave de la caché compartida (tag `catalogo`), igual que `categoriasTotalesPublicas`.
 */
export function marcasDelCatalogoPublicas(
  soloVisibles: boolean,
  disp?: ContextoDisponibilidad,
  agrupar = false,
): Promise<Faceta[]> {
  const cuenta = shopCuentaPrecios();
  return conRespaldoSinCache(
    "catalogo-marcas-todas",
    () =>
      agrupar
        ? marcasDelCatalogoCacheadas(cuenta, soloVisibles, disp, true)
        : marcasDelCatalogoCacheadas(cuenta, soloVisibles, disp),
    () => getMarcasDelCatalogo(cuenta, soloVisibles, disp, agrupar),
  );
}

async function frasesCacheadas(
  cuenta: string,
  soloVisibles: boolean,
  disp?: ContextoDisponibilidad,
  agrupar = false,
): Promise<FraseCatalogo[]> {
  "use cache: remote";
  cacheTag(TAG_CATALOGO);
  cacheLife("catalogo");
  console.info("[cache] catalogo-frases miss");
  return leerFrases(cuenta, soloVisibles, disp, agrupar);
}

async function leerFrases(cuenta: string, soloVisibles: boolean, disp?: ContextoDisponibilidad, agrupar = false): Promise<FraseCatalogo[]> {
  return frasesDeNombres(await getNombresConStock(cuenta, soloVisibles, disp, agrupar), Object.keys(SINONIMOS));
}

/**
 * Frases para autocompletar el buscador del header (`buscador-frases.ts`): salen de los nombres de
 * los productos con stock y se recalculan cuando cambia el catálogo (tag `catalogo`), sin tabla ni
 * cron. Una sola clave por zona, igual que `marcasDelCatalogoPublicas`. Si la base falla, TIRA.
 */
export function frasesDelCatalogoPublicas(
  soloVisibles: boolean,
  disp?: ContextoDisponibilidad,
  agrupar = false,
): Promise<FraseCatalogo[]> {
  const cuenta = shopCuentaPrecios();
  return conRespaldoSinCache(
    "catalogo-frases",
    () => (agrupar ? frasesCacheadas(cuenta, soloVisibles, disp, true) : frasesCacheadas(cuenta, soloVisibles, disp)),
    () => leerFrases(cuenta, soloVisibles, disp, agrupar),
  );
}

async function productoCacheado(
  /** Cuenta de precios del despliegue (`shopCuentaPrecios()`, resuelta afuera): parte de la clave. */
  cuenta: string,
  id: string,
  soloVisibles: boolean,
  disp?: ContextoDisponibilidad,
  /** Con características estructuradas (va en la clave de la caché). */
  estructurados = false,
  /** Medios de la ficha ("$X con <Medio>"): argumento, es parte de la clave de la caché. */
  ficha: readonly MedioPrecio[] = [],
  /** Cuotas sin interés de la ficha (flag `cuotas-cobro`): también parte de la clave. */
  cuotas: MedioCuotas[] | null = null,
  /** Medios del modal (listas por forma, sin depender de la ficha): también parte de la clave. */
  modal: readonly MedioPrecio[] = [],
  /** Flag `variantes-selector`: también parte de la clave. */
  agrupar = false,
  /** Campañas activas (`campaniasVigentes()`): también parte de la clave. */
  campanias: readonly CampaniaActiva[] = [],
): Promise<Product | null> {
  "use cache: remote";
  cacheTag(TAG_CATALOGO);
  cacheLife("catalogo");
  console.info("[cache] producto miss");
  return leerProducto(cuenta, id, soloVisibles, disp, estructurados, ficha, cuotas, modal, agrupar, campanias);
}

function leerProducto(
  cuenta: string,
  id: string,
  soloVisibles: boolean,
  disp: ContextoDisponibilidad | undefined,
  estructurados: boolean,
  ficha: readonly MedioPrecio[],
  cuotas: MedioCuotas[] | null,
  modal: readonly MedioPrecio[] = [],
  agrupar = false,
  campanias: readonly CampaniaActiva[] = [],
): Promise<Product | null> {
  return getProducto(cuenta, id, {
    soloVisibles,
    ...conAgrupar(agrupar),
    disp,
    ...(estructurados ? { atributosEstructurados: true } : {}),
    ...(ficha.length || cuotas?.length || modal.length || campanias.length
      ? {
          mediosPrecio: {
            destacado: null,
            ficha: [...ficha],
            ...(cuotas?.length ? { cuotas } : {}),
            ...(modal.length ? { modal: [...modal] } : {}),
            ...(campanias.length ? { campanias: [...campanias] } : {}),
          },
        }
      : {}),
  });
}

/**
 * Producto para la ficha pública. `null` = no existe o no está publicado
 * (también se cachea: el 404 de un producto real se corrige con el aviso del
 * CRM o a los 15 minutos). Un id que no es de Alegra ni llega a la caché (los
 * bots que prueban rutas no la llenan). Si la base falla, TIRA y no se cachea.
 */
export function productoPublico(
  id: string,
  soloVisibles: boolean,
  disp?: ContextoDisponibilidad,
  /**
   * Sumar las características de `catalog_atributos` (flag `busqueda-ia` + tabla disponible, ver
   * `atributosEstructuradosDisponibles`). Sin él, el producto de siempre.
   */
  estructurados = false,
  /** Medios de la ficha (`flagsPublicos().mediosPrecio.ficha`): "$X con <Medio>" por cada uno. */
  ficha: readonly MedioPrecio[] = [],
  /** Cuotas sin interés (`flagsPublicos().mediosPrecio.cuotas`): la ficha muestra la línea y el modal. */
  cuotas: MedioCuotas[] | null = null,
  /** Medios del modal de medios de pago (`flagsPublicos().mediosPrecio.modal`). */
  modal: readonly MedioPrecio[] = [],
  /** Flag `variantes-selector` (`flagsPublicos().variantes`): overlay del ancla del grupo. */
  agrupar = false,
  /** Campañas activas (`campaniasVigentes()`): el precio de campaña. Vacío = ninguna. */
  campanias: readonly CampaniaActiva[] = [],
): Promise<Product | null> {
  if (!esIdProducto(id)) return Promise.resolve(null);
  const cuenta = shopCuentaPrecios();
  const cacheada = () =>
    campanias.length
      ? productoCacheado(cuenta, id, soloVisibles, disp, estructurados, ficha, cuotas, modal, agrupar, campanias)
      : agrupar
      ? productoCacheado(cuenta, id, soloVisibles, disp, estructurados, ficha, cuotas, modal, true)
      : ficha.length || cuotas?.length || modal.length
        ? productoCacheado(cuenta, id, soloVisibles, disp, estructurados, ficha, cuotas, modal)
        : estructurados
          ? productoCacheado(cuenta, id, soloVisibles, disp, true)
          : productoCacheado(cuenta, id, soloVisibles, disp);
  return conRespaldoSinCache("producto", cacheada, () =>
    leerProducto(cuenta, id, soloVisibles, disp, estructurados, ficha, cuotas, modal, agrupar, campanias),
  );
}

async function alternativaCacheada(
  cuenta: string,
  id: string,
  soloVisibles: boolean,
  disp?: ContextoDisponibilidad,
): Promise<string | null> {
  "use cache: remote";
  cacheTag(TAG_CATALOGO);
  cacheLife("catalogo");
  console.info("[cache] variante-alternativa miss");
  return getIdAlternativoDeVariante(cuenta, id, { soloVisibles, disp });
}

/**
 * Ficha de una variante que ya no se puede mostrar (oculta por el admin o inactiva en Alegra): el
 * id de otra opción disponible de su modelo, o `null` (404). Mismo criterio de cacheo que
 * `productoPublico`; si la base falla, TIRA y no se cachea.
 */
export function alternativaDeVariantePublica(
  id: string,
  soloVisibles: boolean,
  disp?: ContextoDisponibilidad,
): Promise<string | null> {
  if (!esIdProducto(id)) return Promise.resolve(null);
  const cuenta = shopCuentaPrecios();
  return conRespaldoSinCache(
    "variante-alternativa",
    () => (disp ? alternativaCacheada(cuenta, id, soloVisibles, disp) : alternativaCacheada(cuenta, id, soloVisibles)),
    () => getIdAlternativoDeVariante(cuenta, id, { soloVisibles, disp }),
  );
}

/**
 * Migas de la ficha: la categoría propia del producto con las que la
 * contienen (raíz → hoja). Si la base falla, vacío (la ficha cae a la
 * categoría de Alegra) y guardado sólo con el perfil `degradado`.
 */
export function rutaCategoriaPublica(categoriaId: string): Promise<string[]> {
  return conRespaldoSinCache(
    "ruta-categoria",
    () => rutaCategoriaCacheada(categoriaId),
    () => getRutaCategoriaPropia(categoriaId).catch(() => []),
  );
}

async function rutaCategoriaCacheada(categoriaId: string): Promise<string[]> {
  "use cache: remote";
  cacheTag(TAG_CATALOGO);
  console.info("[cache] ruta-categoria miss");
  try {
    const ruta = await getRutaCategoriaPropia(categoriaId);
    cacheLife("catalogo");
    return ruta;
  } catch (err) {
    console.error("[catalogo-publico] no se pudo leer la ruta de la categoría:", err);
    cacheLife("degradado");
    return [];
  }
}

/**
 * Categorías del menú del header. Si la base falla, vacío (el header se
 * renderiza igual) y guardado sólo con el perfil `degradado` (minutos).
 */
export function categoriasNav(
  soloVisibles: boolean,
  disp?: ContextoDisponibilidad,
  /** Flag `variantes-selector`: los conteos que deciden qué categorías se ven cuentan un producto por modelo. */
  agrupar = false,
): Promise<string[]> {
  const cuenta = shopCuentaPrecios();
  return conRespaldoSinCache(
    "categorias-nav",
    () =>
      agrupar
        ? categoriasNavCacheadas(cuenta, soloVisibles, disp, true)
        : categoriasNavCacheadas(cuenta, soloVisibles, disp),
    () => leerCategoriasNav(cuenta, soloVisibles, disp, agrupar).catch(() => []),
  );
}

function leerCategoriasNav(
  cuenta: string,
  soloVisibles: boolean,
  disp: ContextoDisponibilidad | undefined,
  agrupar: boolean,
) {
  if (agrupar) return getCategorias(cuenta, soloVisibles, disp, true);
  return disp ? getCategorias(cuenta, soloVisibles, disp) : getCategorias(cuenta, soloVisibles);
}

async function categoriasNavCacheadas(
  cuenta: string,
  soloVisibles: boolean,
  disp?: ContextoDisponibilidad,
  agrupar = false,
): Promise<string[]> {
  "use cache: remote";
  cacheTag(TAG_CATALOGO);
  console.info("[cache] categorias-nav miss");
  try {
    const categorias = await leerCategoriasNav(cuenta, soloVisibles, disp, agrupar);
    cacheLife("catalogo");
    return categorias;
  } catch (err) {
    console.error("[catalogo-publico] no se pudieron cargar las categorías del nav:", err);
    cacheLife("degradado");
    return [];
  }
}

/**
 * Productos destacados de la home: los SKUs curados en el editor primero y el
 * resto completado con Iluminación (ver `elegirDestacados`). Si alguna lectura
 * falla, la home degrada a lo que se pudo leer (o a la grilla vacía) y ese
 * resultado se guarda sólo con el perfil `degradado`.
 */
interface ArgsDestacados {
  skus: string[];
  cantidad: number;
  soloVisibles: boolean;
  /** Flag `variantes-selector`: un destacado por modelo. Ausente = apagado. */
  agrupar?: boolean;
  disp?: ContextoDisponibilidad;
  /** Medio destacado de las cards (argumento: parte de la clave de la caché). */
  destacado?: MedioPrecio | null;
  /** Cuotas sin interés de las cards (flag `cuotas-cobro`). */
  cuotas?: MedioCuotas[] | null;
  /**
   * Campañas de precios activas en el request (`campaniasVigentes()`): parte de la clave de la caché,
   * así el precio de campaña aparece y desaparece en el minuto exacto del inicio y del fin.
   */
  campanias?: CampaniaActiva[] | null;
  /**
   * Con qué se completa después de los curados. Ausente: Iluminación (la home). Las páginas de
   * marca pasan sus filtros (`marcasPropias`), así "Los más elegidos" no trae productos ajenos.
   */
  base?: FiltrosCatalogo;
}

export function destacadosHome(args: ArgsDestacados): Promise<Product[]> {
  const cuenta = shopCuentaPrecios();
  return conRespaldoSinCache(
    "destacados",
    () => destacadosCacheados(cuenta, args),
    async () => (await leerDestacados(cuenta, args)).productos,
  );
}

async function destacadosCacheados(cuenta: string, args: ArgsDestacados): Promise<Product[]> {
  "use cache: remote";
  cacheTag(TAG_CATALOGO);
  console.info("[cache] destacados miss");
  const { productos, fallo } = await leerDestacados(cuenta, args);
  if (fallo) cacheLife("degradado");
  else cacheLife("catalogo");
  return productos;
}

async function leerDestacados(cuenta: string, args: ArgsDestacados): Promise<{ productos: Product[]; fallo: boolean }> {
  const { skus, cantidad, soloVisibles, disp } = args;
  const agrupado = conAgrupar(args.agrupar);
  const { mediosPrecio } = conMedios(args);
  let fallo = false;
  const registrar = (err: unknown) => {
    fallo = true;
    console.error("[catalogo-publico] no se pudieron cargar los destacados:", err);
  };
  // Los curados se piden por código: buscarlos en una tanda del catálogo
  // dejaba afuera, sin aviso, a casi todos los productos.
  const [iluminacion, curados] = await Promise.all([
    getPaginaCatalogo(cuenta, { filtros: args.base ?? { categorias: [CATEGORIA_DESTACADOS] }, orden: "destacados", pagina: 1, soloVisibles, ...agrupado, disp, mediosPrecio }).catch(
      (err: unknown): { productos: Product[] } => {
        registrar(err);
        return { productos: [] };
      },
    ),
    skus.length
      ? getProductosPorSkus(cuenta, skus, { soloVisibles, ...agrupado, disp, mediosPrecio }).catch((err: unknown): Product[] => {
          registrar(err);
          return [];
        })
      : Promise.resolve([] as Product[]),
  ]);
  const vistos = new Set(iluminacion.productos.map((p) => p.id));
  const pool = [...iluminacion.productos, ...curados.filter((p) => !vistos.has(p.id))];
  return { productos: elegirDestacados(pool, skus, cantidad), fallo };
}

/**
 * Productos de la promo de la home (spec 2026-10-26-promociones-home §8): SÓLO los SKUs pedidos,
 * en ese orden, sin el relleno de `destacadosHome`. Misma caché y mismo tag que el catálogo, así un
 * cambio de precio se ve igual que en el resto de la tienda.
 */
type ArgsPromo = Omit<ArgsDestacados, "cantidad" | "base">;

export function productosPromo(args: ArgsPromo): Promise<Product[]> {
  if (args.skus.length === 0) return Promise.resolve([]);
  const cuenta = shopCuentaPrecios();
  return conRespaldoSinCache(
    "promociones",
    () => promoCacheados(cuenta, args),
    async () => (await leerPromo(cuenta, args)).productos,
  );
}

async function promoCacheados(cuenta: string, args: ArgsPromo): Promise<Product[]> {
  "use cache: remote";
  cacheTag(TAG_CATALOGO);
  console.info("[cache] promociones miss");
  const { productos, fallo } = await leerPromo(cuenta, args);
  if (fallo) cacheLife("degradado");
  else cacheLife("catalogo");
  return productos;
}

async function leerPromo(cuenta: string, args: ArgsPromo): Promise<{ productos: Product[]; fallo: boolean }> {
  const { skus, soloVisibles, disp } = args;
  const { mediosPrecio } = conMedios(args);
  try {
    const pool = await getProductosPorSkus(cuenta, skus, { soloVisibles, ...conAgrupar(args.agrupar), disp, mediosPrecio });
    // `elegirDestacados` ordena por los SKUs pedidos y completa con el resto: el relleno se descarta.
    const pedidos = new Set(skus.map((s) => s.trim().toUpperCase()));
    const enPromo = pool.filter(
      (p) => pedidos.has((p.sku ?? "").toUpperCase()) || !!p.codigosElegidos?.some((c) => pedidos.has(c)),
    );
    return { productos: elegirDestacados(enPromo, skus, Math.max(1, enPromo.length)).slice(0, enPromo.length), fallo: false };
  } catch (err) {
    console.error("[catalogo-publico] no se pudieron cargar los productos de la promo:", err);
    return { productos: [], fallo: true };
  }
}

async function primeraPaginaCategoria(
  cuenta: string,
  categoria: string,
  soloVisibles: boolean,
  disp?: ContextoDisponibilidad,
  destacado: MedioPrecio | null = null,
  cuotas: MedioCuotas[] | null = null,
  agrupar = false,
  campanias: CampaniaActiva[] | null = null,
): Promise<Product[]> {
  "use cache: remote";
  cacheTag(TAG_CATALOGO);
  console.info("[cache] categoria-relacionados miss");
  try {
    const { productos } = await getPaginaCatalogo(cuenta, {
      filtros: { categorias: [categoria] },
      orden: "destacados",
      pagina: 1,
      soloVisibles,
      ...conAgrupar(agrupar),
      disp,
      ...conMedios({ destacado, cuotas, campanias }),
    });
    cacheLife("catalogo");
    return productos;
  } catch (err) {
    console.error("[catalogo-publico] no se pudieron cargar los relacionados:", err);
    cacheLife("degradado");
    return [];
  }
}

/** Tope de la caché por categoría exacta: alcanza para `cantidad` + el propio producto. */
const TOPE_CATEGORIA_EXACTA = 24;

async function categoriaExacta(
  cuenta: string,
  categoriaId: string,
  soloVisibles: boolean,
  disp?: ContextoDisponibilidad,
  destacado: MedioPrecio | null = null,
  cuotas: MedioCuotas[] | null = null,
  agrupar = false,
  campanias: CampaniaActiva[] | null = null,
): Promise<{ nombre: string; productos: Product[] } | null> {
  "use cache: remote";
  cacheTag(TAG_CATALOGO);
  console.info("[cache] categoria-exacta miss");
  try {
    const r = await getCategoriaExacta(cuenta, {
      categoriaId,
      limit: TOPE_CATEGORIA_EXACTA,
      soloVisibles,
      ...conAgrupar(agrupar),
      disp,
      ...conMedios({ destacado, cuotas, campanias }),
    });
    cacheLife("catalogo");
    return r;
  } catch (err) {
    console.error("[catalogo-publico] no se pudieron cargar los relacionados:", err);
    cacheLife("degradado");
    return null;
  }
}

async function candidatosCategoria(
  cuenta: string,
  categoriaId: string,
  soloVisibles: boolean,
  agrupar: boolean,
  disp?: ContextoDisponibilidad,
) {
  "use cache: remote";
  cacheTag(TAG_CATALOGO);
  console.info("[cache] categoria-candidatos miss");
  try {
    const r = await getCandidatosCategoria(cuenta, { categoriaId, soloVisibles, ...conAgrupar(agrupar), disp });
    cacheLife("catalogo");
    return r;
  } catch (err) {
    console.error("[catalogo-publico] no se pudieron cargar los candidatos de relacionados:", err);
    cacheLife("degradado");
    return null;
  }
}

async function candidatosHermanas(
  cuenta: string,
  categoriaId: string,
  soloVisibles: boolean,
  agrupar: boolean,
  disp?: ContextoDisponibilidad,
) {
  "use cache: remote";
  cacheTag(TAG_CATALOGO);
  console.info("[cache] categoria-hermanas miss");
  try {
    const r = await getCandidatosHermanas(cuenta, { categoriaId, soloVisibles, ...conAgrupar(agrupar), disp });
    cacheLife("catalogo");
    return r;
  } catch (err) {
    console.error("[catalogo-publico] no se pudieron cargar las categorías hermanas de relacionados:", err);
    cacheLife("degradado");
    return null;
  }
}

async function productosPorIdsCacheados(
  cuenta: string,
  ids: string[],
  soloVisibles: boolean,
  agrupar: boolean,
  disp: ContextoDisponibilidad | undefined,
  destacado: MedioPrecio | null,
  cuotas: MedioCuotas[] | null,
  campanias: CampaniaActiva[] | null,
): Promise<Product[]> {
  "use cache: remote";
  cacheTag(TAG_CATALOGO);
  console.info("[cache] relacionados-por-ids miss");
  try {
    const mapa = await getProductosPorIds(cuenta, ids, {
      soloActivos: true,
      soloVisibles,
      ...conAgrupar(agrupar),
      disp,
      ...conMedios({ destacado, cuotas, campanias }),
    });
    cacheLife("catalogo");
    return ids.flatMap((id) => mapa.get(id) ?? []);
  } catch (err) {
    console.error("[catalogo-publico] no se pudieron cargar los relacionados por parecido:", err);
    cacheLife("degradado");
    return [];
  }
}

export interface Relacionados {
  /** Nombre de la categoría (para el link "Ver todo en …"). */
  categoria: string;
  productos: Product[];
}

/**
 * "Productos similares" en la ficha: los de la MISMA categoría que el producto,
 * sin el que se está viendo ni los agotados (un producto a pedido, con modalidad de venta sin stock
 * activa, sí entra: se puede comprar).
 *
 * Con categoría asignada en el admin, es esa exacta (sin subcategorías): en un
 * velador a batería, más veladores a batería. Sin ella, la categoría de Alegra
 * como antes. La caché es por categoría (no por producto): todas las fichas de
 * un rubro comparten la misma entrada. Si la base falla, vacío y la sección no
 * se dibuja.
 */
export async function relacionadosProducto(args: {
  categoriaPropiaId?: string;
  categoria?: string;
  excluirId: string;
  cantidad: number;
  soloVisibles: boolean;
  /** Flag `variantes-selector`: un relacionado por modelo. Ausente = apagado. */
  agrupar?: boolean;
  disp?: ContextoDisponibilidad;
  /** Medio destacado de las cards (argumento: parte de la clave de la caché). */
  destacado?: MedioPrecio | null;
  /** Cuotas sin interés de las cards (flag `cuotas-cobro`). */
  cuotas?: MedioCuotas[] | null;
  /**
   * Campañas de precios activas en el request (`campaniasVigentes()`): parte de la clave de la caché,
   * así el precio de campaña aparece y desaparece en el minuto exacto del inicio y del fin.
   */
  campanias?: CampaniaActiva[] | null;
  /**
   * El producto que se está viendo. Con categoría propia, los similares se ordenan por parecido con él
   * (`relacionados-ranking.ts`) en vez de alfabético. Ausente = el orden de siempre.
   */
  origen?: { id: string; name: string; brand: string; price: number };
}): Promise<Relacionados | null> {
  const recortar = (productos: Product[]) =>
    productos.filter((p) => p.id !== args.excluirId && !agotadoSinModalidad(p)).slice(0, args.cantidad);
  // Afuera de toda caché: entra como argumento en cada lectura cacheada (es parte de la clave).
  const cuenta = shopCuentaPrecios();

  if (args.categoriaPropiaId && args.origen) {
    const { categoriaPropiaId, origen, soloVisibles, disp } = args;
    const agrupar = args.agrupar ?? false;
    const lista = await conRespaldoSinCache(
      "categoria-candidatos",
      () => candidatosCategoria(cuenta, categoriaPropiaId, soloVisibles, agrupar, disp),
      () => getCandidatosCategoria(cuenta, { categoriaId: categoriaPropiaId, soloVisibles, ...conAgrupar(agrupar), disp }).catch(() => null),
    );
    if (lista) {
      let ids = ordenarRelacionados(origen, lista.candidatos, args.cantidad);
      if (ids.length < MINIMO_RELACIONADOS) {
        // Pocos parecidos en su categoría: se completan con los de las categorías hermanas (mismo padre),
        // con el mismo criterio de parecido. Si esa lectura falla, se queda con lo que hay.
        const hermanas = await conRespaldoSinCache(
          "categoria-hermanas",
          () => candidatosHermanas(cuenta, categoriaPropiaId, soloVisibles, agrupar, disp),
          () => getCandidatosHermanas(cuenta, { categoriaId: categoriaPropiaId, soloVisibles, ...conAgrupar(agrupar), disp }).catch(() => null),
        );
        if (hermanas) {
          const yaEstan = new Set(ids);
          const extra = ordenarRelacionados(origen, hermanas.candidatos, MINIMO_RELACIONADOS - ids.length, { sinPalabraComun: true, factorPrecio: 3 }).filter((id) => !yaEstan.has(id));
          ids = [...ids, ...extra];
        }
      }
      if (ids.length === 0) return { categoria: lista.nombre, productos: [] };
      const destacado = args.destacado ?? null;
      const cuotas = args.cuotas ?? null;
      const campanias = args.campanias?.length ? args.campanias : null;
      const productos = await productosPorIdsCacheados(cuenta, ids, soloVisibles, agrupar, disp, destacado, cuotas, campanias);
      return { categoria: lista.nombre, productos: productos.filter((p) => !agotadoSinModalidad(p)) };
    }
  }

  if (args.categoriaPropiaId) {
    const { categoriaPropiaId, soloVisibles, disp } = args;
    const agrupar = args.agrupar ?? false;
    const destacado = args.destacado ?? null;
    const cuotas = args.cuotas ?? null;
    const campanias = args.campanias?.length ? args.campanias : null;
    const exacta = await conRespaldoSinCache(
      "categoria-exacta",
      () =>
        campanias
          ? categoriaExacta(cuenta, categoriaPropiaId, soloVisibles, disp, destacado, cuotas, agrupar, campanias)
          : agrupar
          ? categoriaExacta(cuenta, categoriaPropiaId, soloVisibles, disp, destacado, cuotas, true)
          : categoriaExacta(cuenta, categoriaPropiaId, soloVisibles, disp, destacado, cuotas),
      () =>
        getCategoriaExacta(cuenta, {
          categoriaId: categoriaPropiaId,
          limit: TOPE_CATEGORIA_EXACTA,
          soloVisibles,
          ...conAgrupar(agrupar),
          disp,
          ...conMedios({ destacado, cuotas, campanias }),
        }).catch(() => null),
    );
    if (exacta) return { categoria: exacta.nombre, productos: recortar(exacta.productos) };
  }
  if (!args.categoria) return null;
  const { categoria, soloVisibles, disp } = args;
  const agrupar = args.agrupar ?? false;
  const destacado = args.destacado ?? null;
  const cuotas = args.cuotas ?? null;
  const campanias = args.campanias?.length ? args.campanias : null;
  const productos = await conRespaldoSinCache(
    "categoria-relacionados",
    () =>
      campanias
        ? primeraPaginaCategoria(cuenta, categoria, soloVisibles, disp, destacado, cuotas, agrupar, campanias)
        : agrupar
        ? primeraPaginaCategoria(cuenta, categoria, soloVisibles, disp, destacado, cuotas, true)
        : primeraPaginaCategoria(cuenta, categoria, soloVisibles, disp, destacado, cuotas),
    () =>
      getPaginaCatalogo(cuenta, { filtros: { categorias: [categoria] }, orden: "destacados", pagina: 1, soloVisibles, ...conAgrupar(agrupar), disp, ...conMedios({ destacado, cuotas, campanias }) })
        .then((r) => r.productos)
        .catch(() => []),
  );
  return { categoria: args.categoria, productos: recortar(productos) };
}

/**
 * Productos publicados para el feed de Google Merchant Center (`/feed/google.xml`). SIN caché a
 * propósito: Google lo lee una vez por día y el catálogo entero ocupa demasiado para una entrada de
 * la Runtime Cache. Si la base falla, TIRA (mejor un 502 que un feed vacío que dé de baja todo).
 */
export function productosParaFeed(soloVisibles: boolean, agrupar = false): Promise<Product[]> {
  return getCatalogo(shopCuentaPrecios(), { soloVisibles, ...conAgrupar(agrupar) });
}

/**
 * Ids de los productos publicados, para el sitemap. Si la base falla, vacío
 * (el sitemap sale con las páginas fijas) y guardado sólo con el perfil
 * `degradado`.
 */
export function idsProductosPublicos(
  soloVisibles: boolean,
  /** Flag `variantes-selector`: el sitemap lista un producto por modelo (el representante). */
  agrupar = false,
): Promise<string[]> {
  const cuenta = shopCuentaPrecios();
  return conRespaldoSinCache(
    "ids-productos",
    () => (agrupar ? idsProductosCacheados(cuenta, soloVisibles, true) : idsProductosCacheados(cuenta, soloVisibles)),
    () =>
      getCatalogo(cuenta, { soloVisibles, ...conAgrupar(agrupar) })
        .then((ps) => ps.map((p) => p.id))
        .catch(() => []),
  );
}

async function idsProductosCacheados(cuenta: string, soloVisibles: boolean, agrupar = false): Promise<string[]> {
  "use cache: remote";
  cacheTag(TAG_CATALOGO);
  console.info("[cache] ids-productos miss");
  try {
    const productos = await getCatalogo(cuenta, { soloVisibles, ...conAgrupar(agrupar) });
    cacheLife("catalogo");
    return productos.map((p) => p.id);
  } catch (err) {
    console.error("[catalogo-publico] no se pudieron cargar los productos del sitemap:", err);
    cacheLife("degradado");
    return [];
  }
}
