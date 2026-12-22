/**
 * Arma el paquete único de un pedido a partir de sus productos. Puro.
 *
 * Es una estimación, no un algoritmo de empaque: busca no quedarse corto (el comercio pagaría la diferencia)
 * sin inflar un perfil largo hasta un cubo de su largo.
 */
import type { Bulto, Limites } from "./tipos";

export interface LineaBulto {
  qty: number;
  pesoKg: number;
  ladosCm: [number, number, number];
  estimado: boolean;
}

/** Redondeo hacia arriba sin que 0,3 × 10 = 3,0000000000000004 suba a 4. */
const arriba = (n: number): number => Math.ceil(n - 1e-6);

const ordenar = (l: readonly [number, number, number]): [number, number, number] => {
  const [menor, medio, mayor] = [...l].sort((a, b) => a - b);
  return [menor, medio, mayor];
};

const bulto = (pesoKg: number, lados: [number, number, number], estimado: boolean): Bulto => {
  const [alto, ancho, largo] = ordenar(lados);
  return { pesoG: Math.max(1, arriba(pesoKg * 1000)), altoCm: arriba(alto), anchoCm: arriba(ancho), largoCm: arriba(largo), estimado };
};

/** null = no hay líneas. */
export function armarBulto(lineas: readonly LineaBulto[]): Bulto | null {
  if (lineas.length === 0) return null;
  const pesoKg = lineas.reduce((s, l) => s + l.pesoKg * l.qty, 0);
  const estimado = lineas.some((l) => l.estimado);
  if (lineas.length === 1) {
    // Unidades iguales: apiladas sobre el lado menor.
    const [menor, medio, mayor] = ordenar(lineas[0].ladosCm);
    return bulto(pesoKg, [menor * lineas[0].qty, medio, mayor], estimado);
  }
  const ordenados = lineas.map((l) => ordenar(l.ladosCm));
  const volumen = lineas.reduce((s, l) => s + l.ladosCm[0] * l.ladosCm[1] * l.ladosCm[2] * l.qty, 0);
  const largo = Math.max(...ordenados.map((o) => o[2]));
  const cubo = Math.cbrt(volumen);
  if (cubo >= largo) return bulto(pesoKg, [cubo, cubo, cubo], estimado);
  // Tan largo como el producto más largo; los otros dos lados, iguales, cubren el volumen que queda y nunca
  // son más chicos que lo que mide de costado el producto más ancho.
  const costado = Math.sqrt(volumen / largo);
  const medio = Math.max(costado, ...ordenados.map((o) => o[1]));
  const menor = Math.max(costado, ...ordenados.map((o) => o[0]));
  return bulto(pesoKg, [menor, medio, largo], estimado);
}

export function dentroDeLimites(b: Bulto, l: Limites): boolean {
  const lados = [b.altoCm, b.anchoCm, b.largoCm];
  return (
    b.pesoG <= l.pesoMaxG && lados.every((x) => x <= l.ladoMaxCm) && lados.reduce((s, x) => s + x, 0) <= l.sumaLadosMaxCm
  );
}
