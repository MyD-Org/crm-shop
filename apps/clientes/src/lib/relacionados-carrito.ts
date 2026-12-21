/**
 * Relacionados del carrito: reglas PURAS (sin base ni Next), compartidas por la ruta
 * `/api/carrito/relacionados` y el carrusel del carrito.
 */

/** Cuántos productos del carrito se usan de origen: los últimos agregados, que son los de interés más fresco. */
export const ORIGENES_MAX = 3;
/** Tope del carrusel. */
export const RELACIONADOS_CARRITO = 8;

/** Los ids de origen: los últimos `ORIGENES_MAX` del carrito (se agregan al final), del más reciente al más viejo. */
export function origenesDelCarrito(ids: readonly string[]): string[] {
  return [...new Set(ids)].slice(-ORIGENES_MAX).reverse();
}

/**
 * Mezcla las listas de similares de cada origen alternando (uno de cada una por vuelta), así ningún producto del
 * carrito acapara el carrusel. Saca repetidos y lo que ya está en el carrito, y corta en `cantidad`.
 */
export function mezclarRelacionados<T extends { id: string }>(
  listas: readonly (readonly T[])[],
  excluir: ReadonlySet<string>,
  cantidad: number,
): T[] {
  const out: T[] = [];
  const vistos = new Set(excluir);
  const largo = Math.max(0, ...listas.map((l) => l.length));
  for (let i = 0; i < largo && out.length < cantidad; i++) {
    for (const lista of listas) {
      const p = lista[i];
      if (!p || vistos.has(p.id)) continue;
      vistos.add(p.id);
      out.push(p);
      if (out.length >= cantidad) break;
    }
  }
  return out;
}
