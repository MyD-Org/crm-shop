import { connection, NextResponse } from "next/server";
import { getArbolCategorias } from "@/lib/catalog";

/**
 * GET /api/shop/categorias-propias → `{ nombres: { [id]: nombre } }`
 *
 * Nombres de las categorías propias activas por id. Los productos de
 * `/api/shop/catalogo` traen sólo el id de su categoría propia
 * (`categoriaPropiaId`) y `?categoria=` filtra por NOMBRE: con esto el buscador
 * del header arma «x en Categoría» sin cambiar el contrato del catálogo (que
 * usan también los destacados del home). Vacío = el comercio no armó árbol
 * (vale la categoría de Alegra del producto). Son las mismas categorías que
 * muestra el menú: nada del visitante. Si la base falla, 502 y el buscador no
 * sugiere categoría.
 */
export async function GET() {
  // Por request: sin esto el build podría prerenderizar la respuesta.
  await connection();
  try {
    const arbol = await getArbolCategorias();
    const nombres = Object.fromEntries(arbol.map((n) => [n.id, n.nombre]));
    return NextResponse.json({ nombres }, { headers: { "Cache-Control": "public, max-age=300" } });
  } catch (err) {
    console.error(`[/api/shop/categorias-propias] ${err instanceof Error ? err.name : "desconocido"}`);
    return NextResponse.json({ error: "No se pudieron cargar las categorías." }, { status: 502 });
  }
}
