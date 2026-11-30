import { campaniasVigentes } from "@/lib/campanias/vigentes";
import { categoriasTotalesPublicas, facetasPublicas, marcasDelCatalogoPublicas } from "@/lib/catalogo-publico";
import { flagsPublicos } from "@/lib/flags-publicos";
import { IA_PLAN, filtrosDeEstado, leerEstado, sinBusquedaIa, type ParamCrudo } from "@/lib/catalogo-url";
import { acumular, paginasExtra } from "@/lib/catalogo-infinito";
import { completarMarcas } from "@/lib/catalogo-vista";
import { dispCatalogo, dispConStockEn, localesDeRetiro } from "@/lib/zona-servidor";
import { busquedaIaHabilitada } from "@/lib/busqueda-ia-flag";
import { atributosEstructuradosDisponibles } from "@/lib/catalogo-atributos-disponibles";
import { filtrosPorTipo } from "@/lib/catalogo-car";
import { sinTexto } from "@/lib/busqueda-v2/motor";
import { buscarEnShop } from "@/lib/busqueda-v2/motor-servidor";
import { PRODUCTOS_POR_PAGINA, type Facetas } from "@/lib/catalog";

/** Los parámetros de `/catalogo` tal como llegan (`searchParams` de la página o de la ruta de la tanda). */
export type ParamsCatalogo = Parameters<typeof leerEstado>[0] & { hasta?: ParamCrudo };

/**
 * Estado efectivo, pedido y contexto de la búsqueda para una URL del catálogo: lo común a la página
 * (`armarCatalogo`) y a la tanda siguiente del scroll infinito (`armarTanda`), para que las dos lean
 * exactamente el mismo conjunto (flags, disponibilidad, campañas, medios, plan de la URL).
 *
 * Sólo lee: no anota usos de la búsqueda (eso lo hace `/buscar`).
 */
async function prepararCatalogo(params: ParamsCatalogo) {
  // `disp` (flag `disponibilidad-sucursal`; undefined = apagado): el catálogo NO depende de la zona
  // del visitante. "Con stock" = en cualquier local; con `?retiro=<local>`, sólo en ese local. Viaja
  // como argumento a las lecturas cacheadas y es el mismo para todos los visitantes.
  const [{ soloVisibles, variantes, mediosPrecio }, dispGeneral, locales, conBusquedaIa] = await Promise.all([
    flagsPublicos(),
    dispCatalogo(),
    localesDeRetiro(),
    busquedaIaHabilitada(),
  ]);
  // Flag `busqueda-ia` apagado: igual que antes del cambio (sin `atr` ni `ia`).
  const leido = conBusquedaIa ? leerEstado(params) : sinBusquedaIa(leerEstado(params));
  // Fichas estructuradas (fase 2): con el flag `busqueda-ia` y `catalog_atributos` legible (la migración del CRM
  // puede no estar aplicada), los atributos miran primero el dato estructurado y aparece el filtro
  // de potencia. Sin la tabla, todo como en la fase 1 (y `potencia_*` se ignora).
  const tablaLegible = await atributosEstructuradosDisponibles();
  const estructurados = conBusquedaIa && tablaLegible;
  // Características por tipo (change catalogo-filtros-ux): requieren la tabla legible, que se lee por request
  // y fuera de `use cache` (viaja en los filtros: parte de la clave). Sin la tabla, `?car=` se ignora (el
  // estado no lo trae: ni filtra, ni viaja en las URLs que arma el panel) y el panel no ofrece características.
  // Con ella, las facetas suman `porClave` (el panel las dibuja) y `car` filtra en forma estricta.
  const conCar = tablaLegible;
  // Un local desconocido (o el flag apagado) se descarta: el filtro vuelve a "cualquier local".
  const dispLocal = leido.retiroEn ? await dispConStockEn(leido.retiroEn) : undefined;
  const estado = {
    ...(dispLocal ? leido : { ...leido, retiroEn: undefined }),
    ...(conCar ? {} : { caracteristicas: [] }),
  };
  const disp = dispLocal ?? dispGeneral;
  // Los mismos filtros para la página y para las facetas: `getFacetas` decide
  // qué grupo excluye en cada conteo. "Solo con stock" viene apagado por
  // defecto (ver `SOLO_STOCK_DEFAULT`): los sin stock salen al final (`ordenDe`).
  // Sin el flag `busqueda-ia`, el panel queda como siempre: sin la faceta de
  // características (ni su consulta).
  const porTipo = filtrosPorTipo(conCar, estado.caracteristicas);
  // Una sola búsqueda para las cuatro superficies (`busqueda-v2/motor.ts`): el motor decide las
  // etapas (con `?ia=1`, la URL a la que redirige `/buscar`, el plan de la consulta —caché o
  // recálculo determinista, NUNCA Jev— aporta lo blando; sin resultados, un segundo intento
  // tolerante a errores de tipeo: "lampra" → "lámpara") y devuelve los filtros EFECTIVOS de la
  // etapa que resolvió, para que las facetas cuenten el mismo conjunto que se ve. Nunca se
  // redirige desde acá.
  //
  // Sólo viaja al browser la página pedida. Filtros, orden y conteos se resuelven en Postgres:
  // filtrar u ordenar después de paginar daría resultados incompletos. Página y facetas salen de
  // la caché compartida (src/lib/catalogo-publico.ts, tag `catalogo`) salvo búsqueda por texto o
  // rango de precio, que van directo a la base.
  //
  // Las lecturas son independientes entre sí:
  // - las facetas cruzan los grupos: las marcas se cuentan dentro de las categorías tildadas y
  //   las categorías dentro de las marcas tildadas, para que la lista no ofrezca marcas ajenas a
  //   lo que se está viendo; el rango de precio sale del conjunto filtrado sin el propio rango;
  // - las cuotas sin interés viajan en cada producto (flag `cuotas-cobro`; sin él, ninguna).
  const pedido = {
    consulta: estado.query,
    filtros: {
      ...filtrosDeEstado(estado),
      ...(conBusquedaIa ? {} : { sinFacetaAtributos: true }),
      // Sin búsqueda, las categorías del panel traen su total fijo (`categoriasTotales`). Con la
      // búsqueda inteligente se cuentan dentro de la búsqueda: para el panel cuando hay texto
      // (`categoriasDeLaBusqueda`) y para las sugerencias "+ Afinar".
      ...(conBusquedaIa ? {} : { sinFacetaCategorias: true }),
      ...(estructurados ? { atributosEstructurados: true } : {}),
      ...porTipo,
    },
    orden: estado.orden,
    pagina: estado.pagina,
    porPagina: PRODUCTOS_POR_PAGINA,
  };
  const contexto = {
    superficie: "catalogo" as const,
    soloVisibles,
    // Flag `variantes-selector`: una card por modelo (el representante). Apagado = como siempre.
    ...(variantes ? { agrupar: true } : {}),
    disp,
    destacado: mediosPrecio?.destacado,
    cuotas: mediosPrecio?.cuotas,
    campanias: await campaniasVigentes(),
    conPlanDeUrl: estado.ia === IA_PLAN,
    busquedaIa: conBusquedaIa,
  };
  return { estado, pedido, contexto, conBusquedaIa, conCar, soloVisibles, variantes, disp, dispGeneral, locales };
}

/**
 * Lo que el catálogo necesita para una URL: estado efectivo, los productos y las facetas del panel,
 * ya completas. Lo usa la página (`app/catalogo/page.tsx`).
 *
 * Con `?hasta=N` (scroll infinito del celular, ver `catalogo-infinito.ts`) suma las páginas
 * `pagina+1..N` (tope `TOPE_PAGINAS_JUNTAS`) a los productos, para que una recarga muestre todo lo
 * que ya se había cargado y el scroll del navegador caiga en su lugar. Cada página es su propia
 * lectura (la caché del catálogo pagina siempre de a `PRODUCTOS_POR_PAGINA`), en paralelo y sin
 * facetas: las facetas y el total son los de la primera. `hasta` es la última página incluida.
 */
export async function armarCatalogo(params: ParamsCatalogo) {
  const prep = await prepararCatalogo(params);
  const { estado, pedido, contexto, conBusquedaIa, conCar, soloVisibles, variantes, disp, dispGeneral, locales } = prep;
  const extras = paginasExtra(estado.pagina, params.hasta);
  const [[pagina, categoriasTotales, marcasDelCatalogo], siguientes] = await Promise.all([
    Promise.all([
      buscarEnShop(pedido, { ...contexto, conFacetas: true }),
      // El número de cada categoría del panel sin búsqueda: el total del catálogo, no el de los
      // filtros. Una sola clave de la caché compartida, para todos los visitantes.
      variantes ? categoriasTotalesPublicas(soloVisibles, dispGeneral, true) : categoriasTotalesPublicas(soloVisibles, dispGeneral),
      // Todas las marcas del catálogo (sin filtros ni stock): el panel las lista siempre, con 0 las que
      // no tienen productos para los filtros vigentes. Otra clave fija de la caché compartida.
      variantes ? marcasDelCatalogoPublicas(soloVisibles, dispGeneral, true) : marcasDelCatalogoPublicas(soloVisibles, dispGeneral),
    ]),
    // Una página extra que falla no tira la página: se corta ahí y el resto llega por tandas.
    Promise.all(extras.map((n) => buscarEnShop({ ...pedido, pagina: n }, contexto).catch(() => null))),
  ]);
  // Sólo las páginas que existen tal como se pidieron (la lectura recorta una página de más a la
  // última, que ya estaría repetida), seguidas y sin productos repetidos.
  let hasta = pagina.pagina;
  let productos = pagina.productos;
  for (const [i, s] of siguientes.entries()) {
    if (!s || s.pagina !== extras[i] || extras[i] !== hasta + 1) break;
    productos = acumular(productos, s.productos);
    hasta = s.pagina;
  }
  // Una búsqueda sin resultados dejaba el panel de filtros vacío ("Sin
  // categorías…"): sin nada para tocar, la única salida era borrar el texto.
  // En ese caso el panel muestra los filtros sin la búsqueda, y tocar uno la
  // quita (ver `filtrosSinBusqueda` en CatalogoClient).
  // Con texto buscado, el panel cuenta las categorías DENTRO de la búsqueda (y de los demás
  // filtros, sin el de categoría): el número dice lo que se ve al tildarla. Sólo si la búsqueda deja
  // algo en alguna categoría; si no (la búsqueda sola da 0), van los totales fijos y tocar un filtro
  // quita la búsqueda (`filtrosSinBusqueda`).
  const categoriasDeLaBusqueda =
    estado.query?.trim() && pagina.facetas?.categorias.some((c) => c.count > 0) ? pagina.facetas.categorias : null;
  const filtrosSinBusqueda = pagina.total === 0 && Boolean(estado.query?.trim()) && !categoriasDeLaBusqueda;
  const facetas =
    filtrosSinBusqueda || !pagina.facetas
      ? // Sin la búsqueda ni su plan: tocar un filtro quita la búsqueda (y con ella `ia`).
        await facetasPublicas(
          {
            ...sinTexto(pagina.filtrosEfectivos),
            ...(conBusquedaIa ? {} : { sinFacetaCategorias: true }),
            ...(contexto.campanias.length ? { precioCampanias: contexto.campanias.map((c) => c.id) } : {}),
          },
          soloVisibles,
          disp,
          variantes,
        )
      : pagina.facetas;

  return {
    estado,
    pedido,
    contexto,
    pagina,
    /** Los de `pagina..hasta`, en orden y sin repetidos (sin `?hasta=`, los de la página). */
    productos,
    hasta,
    filtrosSinBusqueda,
    conBusquedaIa,
    conCar,
    soloVisibles,
    variantes,
    disp,
    /** Facetas de la búsqueda (o del catálogo sin ella): lo que cuentan las sugerencias "+ Afinar". */
    facetas,
    /** Facetas que dibuja el panel: con todas las marcas, las categorías que corresponden y los locales. */
    facetasPanel: {
      ...facetas,
      marcas: completarMarcas(facetas.marcas, marcasDelCatalogo),
      ...(categoriasDeLaBusqueda
        ? { categorias: categoriasDeLaBusqueda, categoriasEnBusqueda: estado.query?.trim() }
        : { categorias: categoriasTotales }),
      // El filtro "Con stock en <local>" sólo tiene sentido con más de un local.
      ...(locales.length > 1 ? { locales } : {}),
    } satisfies Facetas,
  };
}

/**
 * La página `pagina` del mismo estado, sólo con lo que la grilla necesita para pintarla (los
 * productos con precios por medio, campañas, cuotas y variantes, igual que la página): la tanda
 * siguiente del scroll infinito del celular (`/api/shop/catalogo/tanda`). Sin facetas ni totales del
 * panel. La página efectiva puede ser menor que la pedida si ya no existe (la lectura la recorta).
 */
export async function armarTanda(params: ParamsCatalogo, pagina: number) {
  const { pedido, contexto } = await prepararCatalogo(params);
  const r = await buscarEnShop({ ...pedido, pagina }, contexto);
  return { productos: r.productos, pagina: r.pagina, paginas: r.paginas, total: r.total };
}
