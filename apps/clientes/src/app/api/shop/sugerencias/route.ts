import { connection, NextResponse, type NextRequest } from "next/server";
import { busquedaIaHabilitada } from "@/lib/busqueda-ia-flag";
import { busquedasQueCompletan } from "@/lib/busqueda-inteligente/cache";
import { normalizarConsulta } from "@/lib/busqueda-inteligente/normalizar";
import { esBusquedaPublicable, vocabularioConocido } from "@/lib/busqueda-inteligente/publicable";
import { frasesQueCompletan, unirSugerencias } from "@/lib/buscador-frases";
import { coincidenPorNombre, MAX_SUGERENCIAS } from "@/lib/buscador-sugerencias";
import { getArbolCategorias } from "@/lib/catalog";
import { categoriasTotalesPublicas, frasesDelCatalogoPublicas, marcasDelCatalogoPublicas } from "@/lib/catalogo-publico";
import { flagsPublicos } from "@/lib/flags-publicos";
import { shopTenantId } from "@/lib/tenant";
import { dispCatalogo } from "@/lib/zona-servidor";

/** Desde cuántas letras se sugiere. */
const MIN_LETRAS = 2;

const VACIO = { busquedas: [] as string[], categorias: [] as string[], marcas: [] as string[] };

/**
 * GET /api/shop/sugerencias?q=<texto>
 *
 * Lo que el buscador del header sugiere mientras se escribe, además de los productos:
 * - `busquedas`: búsquedas reales de la tienda que completan lo escrito (caché de
 *   interpretaciones, sólo con el flag `busqueda-ia`; usadas varias veces, con resultado y con
 *   palabras conocidas del catálogo: nunca se exhibe lo que escribió una sola persona) y, en los
 *   lugares que quedan, frases de los nombres de los productos con stock (`buscador-frases.ts`).
 * - `categorias` y `marcas`: las que tienen productos y cuyo nombre coincide con lo escrito
 *   (`coincidenPorNombre`), de las mismas listas cacheadas que el panel de filtros.
 *
 * Sólo lectura, sin escribir hits. Si algo falla, esa parte vuelve vacía: el desplegable sigue con
 * los productos.
 */
export async function GET(req: NextRequest) {
  await connection();
  const texto = req.nextUrl.searchParams.get("q") ?? "";
  const norm = normalizarConsulta(texto);
  if (!norm || norm.length < MIN_LETRAS) return responder(VACIO);

  try {
    return responder(await sugerir(texto, norm));
  } catch (err) {
    console.error(`[/api/shop/sugerencias] ${err instanceof Error ? err.name : "desconocido"}`);
    return responder(VACIO);
  }
}

async function sugerir(texto: string, norm: string): Promise<typeof VACIO> {
  const [conIa, flags, disp] = await Promise.all([busquedaIaHabilitada().catch(() => false), flagsPublicos(), dispCatalogo()]);
  const agrupar = !!flags.variantes;

  const [frecuentes, frases, categorias, marcas] = await Promise.all([
    conIa ? completar(norm) : Promise.resolve([]),
    frasesDelCatalogoPublicas(flags.soloVisibles, disp, agrupar)
      .then((fs) => frasesQueCompletan(fs, texto, MAX_SUGERENCIAS * 2))
      .catch(() => []),
    categoriasTotalesPublicas(flags.soloVisibles, disp, agrupar)
      .then((fs) => coincidenPorNombre(fs.filter((f) => f.count > 0).map((f) => f.label), texto))
      .catch(() => []),
    marcasDelCatalogoPublicas(flags.soloVisibles, disp, agrupar)
      .then((fs) => coincidenPorNombre(fs.filter((f) => f.count > 0).map((f) => f.label), texto))
      .catch(() => []),
  ]);
  // Lo que la gente busca va primero; las frases del catálogo completan los lugares que quedan.
  return { busquedas: unirSugerencias(frecuentes, frases, marcas, MAX_SUGERENCIAS), categorias, marcas };
}

async function completar(norm: string): Promise<string[]> {
  try {
    const [candidatas, arbol] = await Promise.all([busquedasQueCompletan(shopTenantId(), norm), getArbolCategorias().catch(() => [])]);
    const vocabulario = vocabularioConocido(arbol);
    return candidatas.filter((c) => c !== norm && esBusquedaPublicable(c, vocabulario)).slice(0, MAX_SUGERENCIAS);
  } catch {
    return [];
  }
}

function responder(cuerpo: typeof VACIO) {
  // Igual para todos los visitantes de la misma zona: un minuto en el navegador alcanza para que
  // borrar y volver a escribir no pida de nuevo.
  return NextResponse.json(cuerpo, { headers: { "Cache-Control": "private, max-age=60" } });
}
