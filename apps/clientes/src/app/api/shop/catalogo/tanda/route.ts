import { connection, NextResponse, type NextRequest } from "next/server";
import { armarTanda, type ParamsCatalogo } from "@/lib/catalogo-armado";
import { comoPagina } from "@/lib/catalogo-url";
import { PARAM_HASTA } from "@/lib/catalogo-infinito";
import { getMarca } from "@/lib/marca";
import { textosDe } from "@/lib/registro";

/**
 * GET /api/shop/catalogo/tanda?<los mismos parámetros que /catalogo>&pagina=N
 * → `{ productos, pagina, paginas, total }`
 *
 * La tanda siguiente del scroll infinito del celular (`CatalogoClient`, `catalogo-infinito.ts`): la
 * página N del mismo estado del catálogo, armada igual que la página (`armarTanda`: precios por
 * medio, campañas, cuotas, variantes) pero sólo con lo que la grilla necesita para pintarla. Sin
 * facetas; no anota usos de la búsqueda. `pagina` es la efectiva: si la pedida ya no existe, la
 * lectura la recorta a la última y el cliente deja de pedir.
 *
 * Sin caché (`no-store`): cada combinación de filtros y página sería una entrada nueva.
 */
export async function GET(req: NextRequest) {
  await connection();
  const url = new URL(req.url);
  const params: Record<string, string | string[]> = {};
  for (const clave of new Set(url.searchParams.keys())) {
    // `hasta` es de la página (cuántas renderizar juntas), no de una tanda.
    if (clave === PARAM_HASTA) continue;
    const valores = url.searchParams.getAll(clave);
    params[clave] = valores.length > 1 ? valores : valores[0];
  }
  const pagina = comoPagina(params.pagina);
  try {
    const tanda = await armarTanda(params as ParamsCatalogo, pagina);
    return NextResponse.json(tanda, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[/api/shop/catalogo/tanda] error:", err);
    // Con el trato de la marca (`lib/registro.ts`).
    const r = textosDe((await getMarca()).registro);
    return NextResponse.json(
      { error: r("No se pudieron cargar más productos. Inténtelo de nuevo.", "No se pudieron cargar más productos. Probá de nuevo.") },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
