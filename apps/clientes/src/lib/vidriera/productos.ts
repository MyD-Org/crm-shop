import "server-only";
import type { Product } from "@/data/products";
import { campaniasVigentes } from "@/lib/campanias/vigentes";
import { productosPromo } from "@/lib/catalogo-publico";
import { flagsPublicos } from "@/lib/flags-publicos";
import { getContenidoHome } from "@/lib/home-datos";
import { dispCatalogo } from "@/lib/zona-servidor";
import { skusUnicos } from "./vidriera";

/**
 * Los productos de una sección de vidriera, por SKU, con el precio, las cuotas, la campaña y la
 * disponibilidad de la zona del visitante: la misma lectura (y la misma caché del catálogo) que la
 * sección de promociones. SIN agrupar variantes a propósito: la oferta y los combos ofrecen un SKU
 * exacto (la galponera de 150 W, no «el modelo»), y eso es lo que va al carrito.
 */
export async function productosVidriera(skus: string[]): Promise<Product[]> {
  if (skus.length === 0) return [];
  const [{ soloVisibles, mediosPrecio }, disp, campanias] = await Promise.all([
    flagsPublicos(),
    dispCatalogo(),
    campaniasVigentes(),
  ]);
  return productosPromo({
    skus,
    soloVisibles,
    disp,
    destacado: mediosPrecio?.destacado,
    cuotas: mediosPrecio?.cuotas,
    campanias,
  });
}

/** Fuera del componente: la hora del request (después de `connection()`, nunca cacheada). */
export function ahoraServidor(): number {
  return Date.now();
}

/**
 * Productos para sugerir en el carrito cuando falta poco para el envío gratis: los que la tienda ya
 * eligió mostrar en la home (destacados, oferta, videos, combos, regalos). Son curados, con foto y
 * vendibles; el carrito elige entre ellos el que cubre lo que falta (`sugerenciaEnvioGratis`).
 */
export async function candidatosEnvioGratis(): Promise<Product[]> {
  const c = await getContenidoHome();
  const skus = skusUnicos([
    ...(c.destacados.skus ?? []),
    ...c.ofertaSemana.variantes.map((v) => v.sku),
    ...c.reels.items.map((i) => i.sku),
    ...c.combos.items.flatMap((i) => i.lineas.map((l) => l.sku)),
    ...c.regalos.skus,
  ]);
  return (await productosVidriera(skus)).filter((p) => p.price > 0 && p.stock !== "out" && !!p.images?.length);
}
