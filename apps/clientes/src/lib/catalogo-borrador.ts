/**
 * Borrador de la hoja de filtros de mobile (spec MOB-2).
 *
 * En mobile cada toque no navega: los cambios se acumulan en un borrador
 * local (un `EstadoCatalogo` completo, sembrado desde la URL al abrir la
 * hoja) y se aplican en UNA navegación con "Aplicar" — incluido el orden, que
 * en mobile vive adentro de la hoja. Cerrar sin aplicar descarta el borrador.
 *
 * Todo va al borrador, también la categoría, el stock y quitar la búsqueda: antes esos tres
 * cambios navegaban en el acto y cada toque recargaba la grilla. Sin conteo previo: el botón
 * dice "Aplicar" (contar el borrador corría la consulta entera de la página en cada toque).
 *
 * Módulo puro (sin React): el Shop no tiene tests de render.
 */
import { hrefCon, ordenPorDefecto, quitarBusqueda, type EstadoCatalogo } from "@/lib/catalogo-url";
import { limpiarFiltros } from "@/lib/catalogo-vista";

/**
 * Aplica cambios al borrador. Mismo contrato que `hrefCon`: un cambio con
 * `undefined` borra el valor (el spread lo pisa).
 */
export function cambiarBorrador(
  borrador: EstadoCatalogo,
  cambios: Partial<EstadoCatalogo>
): EstadoCatalogo {
  return { ...borrador, ...cambios };
}

/** "Limpiar filtros" dentro de la hoja: vacía el borrador, no navega. */
export function limpiarBorrador(borrador: EstadoCatalogo): EstadoCatalogo {
  return cambiarBorrador(borrador, limpiarFiltros());
}

/** Misma selección, sin importar el orden en que se tildó. */
const mismaLista = (a: string[], b: string[]) =>
  JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

/**
 * Lo que maneja la hoja: lo único que el borrador puede cambiar. Incluye el
 * orden, que en mobile se elige adentro de la hoja y no afuera (afuera sólo
 * queda la vista). No es un filtro —no suma al contador del botón ni lo toca
 * "Limpiar filtros"— pero viaja en la misma navegación de "Aplicar".
 */
function manejaLaHoja(e: EstadoCatalogo): Partial<EstadoCatalogo> {
  return {
    categorias: e.categorias,
    marcas: e.marcas,
    atributos: e.atributos,
    caracteristicas: e.caracteristicas,
    precioMin: e.precioMin,
    precioMax: e.precioMax,
    potenciaMin: e.potenciaMin,
    potenciaMax: e.potenciaMax,
    soloStock: e.soloStock,
    retiroEn: e.retiroEn,
    orden: e.orden,
  };
}

function sinCambios(a: EstadoCatalogo, b: EstadoCatalogo): boolean {
  return (
    (a.query ?? "") === (b.query ?? "") &&
    mismaLista(a.categorias, b.categorias) &&
    mismaLista(a.marcas, b.marcas) &&
    mismaLista(a.atributos, b.atributos) &&
    mismaLista(a.caracteristicas, b.caracteristicas) &&
    a.precioMin === b.precioMin &&
    a.precioMax === b.precioMax &&
    a.potenciaMin === b.potenciaMin &&
    a.potenciaMax === b.potenciaMax &&
    a.soloStock === b.soloStock &&
    a.retiroEn === b.retiroEn &&
    a.orden === b.orden
  );
}

/**
 * URL a la que navega "Aplicar", o `null` si el borrador no cambió nada (se
 * cierra la hoja sin navegar). Parte de la URL vigente: la vista se conserva y
 * la página vuelve a 1, como con cualquier filtro. El orden sale del borrador
 * (se elige adentro de la hoja). La búsqueda se conserva salvo que se haya
 * quitado en la hoja (`borradorSinBusqueda`): entonces se va con su plan y el
 * orden vuelve al default sin búsqueda, salvo uno elegido en la hoja.
 */
export function hrefAlAplicar(estado: EstadoCatalogo, borrador: EstadoCatalogo): string | null {
  if (sinCambios(estado, borrador)) return null;
  const cambios = manejaLaHoja(borrador);
  if (estado.query && !borrador.query) {
    Object.assign(cambios, quitarBusqueda());
    if (borrador.orden !== estado.orden) cambios.orden = borrador.orden;
  }
  // Las características del borrador viajan tal cual: al cambiar la categoría,
  // `borradorAlElegirCategoria` ya descartó las de la anterior, y las que se
  // tildan después son de la nueva (la hoja las muestra con la vista previa).
  return hrefCon(estado, cambios);
}

/**
 * Borrador después de elegir (o quitar) categorías en la hoja: cambia las
 * categorías, descarta las características (son de la categoría anterior) y
 * conserva el resto de lo que ya estaba en el borrador.
 */
export function borradorAlElegirCategoria(
  borrador: EstadoCatalogo,
  categorias: string[]
): EstadoCatalogo {
  return cambiarBorrador(borrador, { categorias, caracteristicas: [] });
}

/**
 * Borrador después de tocar la X de la búsqueda en la hoja: sin el texto ni su plan. "Relevancia"
 * no existe sin búsqueda: el selector de orden pasa al default (otro orden elegido se conserva).
 */
export function borradorSinBusqueda(borrador: EstadoCatalogo): EstadoCatalogo {
  const orden = borrador.orden === "relevancia" ? ordenPorDefecto(undefined) : borrador.orden;
  return cambiarBorrador(borrador, { query: undefined, ia: undefined, orden });
}
