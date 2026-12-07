import "server-only";
import type { Product } from "@/data/products";
import { campaniasVigentes } from "@/lib/campanias/vigentes";
import { productosPromo } from "@/lib/catalogo-publico";
import { flagsPublicos } from "@/lib/flags-publicos";
import { dispCatalogo } from "@/lib/zona-servidor";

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
