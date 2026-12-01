import { hrefCatalogo, leerEstado, ordenPorDefecto, quitarBusqueda } from "./catalogo-url";
/**
 * Texto que corresponde al buscador del header para una URL: la búsqueda aplicada en el catálogo
 * (`?q=`, adonde llevan el buscador y `/buscar`), y en cualquier otra página nada. Así el buscador
 * no muestra una búsqueda que ya no filtra (al ir a una ficha, a la home, o al sacarla del catálogo).
 */
export function busquedaAplicada(pathname: string | null, params: URLSearchParams): string {
  return pathname === "/catalogo" ? (params.get("q") ?? "") : "";
}

/**
 * A dónde lleva la × del buscador cuando muestra una búsqueda aplicada: el mismo catálogo sin la
 * búsqueda (ni su plan) y con el resto de los filtros; vuelve a la página 1 y al orden por defecto
 * («Relevancia» no existe sin búsqueda). `null` si no hay búsqueda aplicada.
 */
export function hrefSinBusqueda(pathname: string | null, params: URLSearchParams): string | null {
  if (!busquedaAplicada(pathname, params)) return null;
  const crudos: Record<string, string | string[]> = {};
  for (const clave of new Set(params.keys())) {
    const valores = params.getAll(clave);
    crudos[clave] = valores.length > 1 ? valores : valores[0];
  }
  const estado = leerEstado(crudos);
  // Un orden elegido a mano (precio, nombre) se conserva; sólo «Relevancia» pasa al de por defecto.
  const orden = estado.orden === "relevancia" ? ordenPorDefecto(undefined) : estado.orden;
  return hrefCatalogo({ ...estado, ...quitarBusqueda(), orden });
}
