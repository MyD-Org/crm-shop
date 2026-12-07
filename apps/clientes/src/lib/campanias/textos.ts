/**
 * Aviso de la línea del carrito que no llega al mínimo de un descuento por cantidad. Neutro, sin
 * trato (CLAUDE.md, «Registro por marca»): sirve igual a la tienda de vos y a la de usted, y así
 * la función no necesita saber el registro de la marca.
 */
export function textoFaltanPorCantidad(p: { pct: number; faltan: number }): string {
  return p.faltan === 1
    ? `Falta 1 unidad para el ${p.pct} % de descuento en todas.`
    : `Faltan ${p.faltan} unidades para el ${p.pct} % de descuento en todas.`;
}
