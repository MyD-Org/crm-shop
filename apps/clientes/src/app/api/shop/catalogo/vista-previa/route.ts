import { connection, NextResponse, type NextRequest } from "next/server";
import { armarCatalogo, type ParamsCatalogo } from "@/lib/catalogo-armado";

/**
 * GET /api/shop/catalogo/vista-previa?<los mismos parámetros que /catalogo>
 * → `{ total, facetas }`
 *
 * La hoja de filtros de mobile la pide mientras se tilda (con el borrador, antes de "Aplicar"): el
 * botón dice "Ver N resultados" y, si cambió la categoría, el panel muestra las características de
 * la categoría nueva sin navegar. Cuenta con el mismo armado que la página (`armarCatalogo`), así
 * que el número coincide con lo que se ve al aplicar. Sólo lee; sin caché (cada combinación de
 * filtros sería una entrada nueva).
 */
export async function GET(req: NextRequest) {
  await connection();
  const url = new URL(req.url);
  const params: Record<string, string | string[]> = {};
  for (const clave of new Set(url.searchParams.keys())) {
    // La página no cambia el total ni las facetas.
    if (clave === "pagina") continue;
    const valores = url.searchParams.getAll(clave);
    params[clave] = valores.length > 1 ? valores : valores[0];
  }
  try {
    const { pagina, facetasPanel } = await armarCatalogo(params as ParamsCatalogo, { porPagina: 1 });
    return NextResponse.json({ total: pagina.total, facetas: facetasPanel }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[/api/shop/catalogo/vista-previa] error:", err);
    return NextResponse.json({ error: "No se pudo contar los resultados" }, { status: 500 });
  }
}
