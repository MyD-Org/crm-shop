import { campaniasVigentes } from "@/lib/campanias/vigentes";
import { NextResponse } from "next/server";
import type { Product } from "@/data/products";
import { productoPublico, relacionadosProducto } from "@/lib/catalogo-publico";
import { flagsPublicos } from "@/lib/flags-publicos";
import { esIdProducto } from "@/lib/id-producto";
import { permitirAsync } from "@/lib/rate-limit";
import { ipDe } from "@/lib/ubicacion-api";
import { dispCatalogo } from "@/lib/zona-servidor";
import { mezclarRelacionados, origenesDelCarrito, RELACIONADOS_CARRITO } from "@/lib/relacionados-carrito";

const USOS_POR_MINUTO = 30;
/** Tope de ids que se aceptan en `ids` (el carrito entero, para excluirlos del carrusel). */
const IDS_MAX = 100;

/** Precio y stock públicos: se pueden guardar un rato en el navegador de quien los pidió. */
const CACHE = { "Cache-Control": "private, max-age=60" };

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return NextResponse.json(body, { status, headers });
}

/** Lo que la card del carrusel necesita: sin la ficha, las características ni más de dos fotos. */
function liviano(p: Product): Product {
  const { description, especificaciones, atributosEstructurados, fichaTecnicaUrl, images, ...resto } = p;
  void description;
  void especificaciones;
  void atributosEstructurados;
  void fichaTecnicaUrl;
  return { ...resto, ...(images?.length ? { images: images.slice(0, 2) } : {}) };
}

/**
 * GET /api/carrito/relacionados?ids=<id>,<id>… → `{ productos: Product[] }`.
 *
 * «Productos relacionados» del carrito: los similares de la ficha (`relacionadosProducto`, por parecido
 * en la misma categoría) de los últimos productos agregados, alternados y sin los que ya están en el
 * carrito. Precios PÚBLICOS: el de la lista privada de la cuenta se superpone en el navegador. Si algo
 * falla, lista vacía: el carrito no depende de esto.
 */
export async function GET(req: Request) {
  if (!(await permitirAsync(`carrito-relacionados:${ipDe(req)}`, USOS_POR_MINUTO, 60_000))) {
    return json({ error: "Demasiadas consultas. Inténtelo de nuevo en un momento." }, 429);
  }
  const ids = (new URL(req.url).searchParams.get("ids") ?? "").split(",").filter(esIdProducto).slice(0, IDS_MAX);
  if (ids.length === 0) return json({ productos: [] }, 200, CACHE);
  try {
    const { soloVisibles, variantes, mediosPrecio } = await flagsPublicos();
    const [disp, campanias] = await Promise.all([dispCatalogo(), campaniasVigentes()]);
    const excluir = new Set(ids);
    const listas = await Promise.all(
      origenesDelCarrito(ids).map(async (id) => {
        const producto = await productoPublico(id, soloVisibles, disp, false, mediosPrecio?.ficha, mediosPrecio?.cuotas, mediosPrecio?.modal, variantes, campanias).catch(() => null);
        if (!producto || !(producto.categoriaPropiaId || producto.category)) return [];
        // Un modelo con opciones: ninguna de sus opciones se ofrece como «relacionado».
        excluir.add(producto.id);
        for (const o of producto.grupo?.opciones ?? []) excluir.add(o.id);
        const r = await relacionadosProducto({
          categoriaPropiaId: producto.categoriaPropiaId,
          categoria: producto.category,
          excluirId: producto.id,
          origen: { id: producto.id, name: producto.name, brand: producto.brand, price: producto.price },
          cantidad: RELACIONADOS_CARRITO,
          soloVisibles,
          ...(variantes ? { agrupar: true } : {}),
          disp,
          destacado: mediosPrecio?.destacado,
          cuotas: mediosPrecio?.cuotas,
          campanias,
        }).catch(() => null);
        return r?.productos ?? [];
      }),
    );
    const productos = mezclarRelacionados(listas, excluir, RELACIONADOS_CARRITO).map(liviano);
    return json({ productos }, 200, CACHE);
  } catch (err) {
    console.error(`[carrito/relacionados] ${err instanceof Error ? err.name : "desconocido"}`);
    return json({ productos: [] }, 200);
  }
}
