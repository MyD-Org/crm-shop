import { cache } from "react";
import { categoriasNav } from "./catalogo-publico";
import { flagsPublicos } from "./flags-publicos";
import { dispCatalogo } from "./zona-servidor";

/**
 * Categorías del nav para el visitante de este request: las de la barra de la
 * home (HeaderServer) y las de la hoja «Categorías» del menú inferior. Una sola
 * lectura por request (`cache` de React); detrás, `categoriasNav` está
 * cacheada con el tag `catalogo`.
 *
 * Quien la llame tiene que haber marcado su hueco como por request
 * (`connection()`) antes: si no, el catch confundiría el corte del prerender
 * con una base caída. Si la lectura falla devuelve [] y la página se pinta
 * igual: la navegación no tumba la página.
 */
export const categoriasDelMenu = cache(async (): Promise<string[]> => {
  try {
    const { soloVisibles, variantes } = await flagsPublicos();
    const disp = await dispCatalogo();
    return variantes ? await categoriasNav(soloVisibles, disp, true) : await categoriasNav(soloVisibles, disp);
  } catch (err) {
    console.error("[menu] no se pudieron cargar las categorias:", err);
    return [];
  }
});
