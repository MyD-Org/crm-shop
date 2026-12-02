/**
 * Orden de los "Productos similares" de la ficha. Módulo puro, sin IO.
 *
 * Un producto que vive en una categoría grande (cientos de ítems de tipos distintos) ya no muestra
 * los primeros por orden alfabético: se ordena por parecido con el que se está viendo, usando sólo
 * datos que todo producto tiene (nombre, marca, precio). Sin listas de tipos ni de accesorios, así
 * que un producto nuevo funciona sin tocar nada.
 *
 *  1. Mismo tipo: coincide la primera palabra del nombre ("Generador naftero 2800W" con
 *     "Generador naftero 5500W"). Siempre es elegible y va primero.
 *  2. Un producto de otro tipo sólo entra si cumple las dos cosas: su precio está entre 1/10 y 10
 *     veces el del origen (una abrazadera de $133 nunca es "similar" de un generador de $846.000) Y
 *     comparte con él alguna palabra del nombre ("gasolina", "brushless"): el precio solo trae cosas
 *     sin relación (una escalera junto a un generador).
 *  3. Cercanía de precio (más cerca, mejor) y misma marca (desempate).
 *
 * Si nada alcanza, devuelve menos de lo pedido: mejor pocos que irrelevantes. Para completar con las
 * categorías hermanas se relaja la palabra en común (`sinPalabraComun`) y se achica la banda de precio.
 */
import { normalizarTexto } from "./catalogo-atributos";

export interface CandidatoRelacionado {
  id: string;
  name: string;
  brand: string;
  /** Precio de referencia (el general); sólo se compara entre productos, no se muestra. */
  price: number;
}

/** Un producto de otro tipo sólo es similar si su precio está dentro de este factor (arriba o abajo). */
export const FACTOR_PRECIO_MAXIMO = 10;

/** Si la categoría da menos similares que esto, se completan con los de las categorías hermanas. */
export const MINIMO_RELACIONADOS = 4;

const PUNTOS_MISMO_TIPO = 100;
const PUNTOS_MISMA_MARCA = 10;
/** Bonus por compartir una palabra del nombre (sólo desempata entre los de otro tipo). */
const PUNTOS_PALABRA_COMUN = 25;
/** Puntos que resta cada unidad de distancia logarítmica de precio (ln 10 ≈ 2,3 ⇒ hasta ~23). */
const PESO_PRECIO = 10;

/**
 * El "tipo" de un producto: su primera palabra con letras, en minúscula y sin tildes ni plural simple
 * ("Hidrolavadoras 1400W" y "Hidrolavadora 1800W" ⇒ "hidrolavadora"). "" si no hay (nombre vacío o
 * sólo códigos y números).
 */
export function tipoDeNombre(nombre: string): string {
  for (const palabra of normalizarTexto(nombre).split(/\s+/)) {
    const limpia = palabra.replace(/[^a-z]/g, "");
    if (limpia.length < 3 || limpia !== palabra) continue;
    return limpia.length > 4 && limpia.endsWith("s") ? limpia.slice(0, -1) : limpia;
  }
  return "";
}

/** Raíces (5 letras) de las palabras del nombre: "naftero" y "naftera" comparten "nafte". */
function raices(nombre: string): Set<string> {
  const r = new Set<string>();
  for (const palabra of normalizarTexto(nombre).split(/[^a-z]+/)) if (palabra.length >= 5) r.add(palabra.slice(0, 5));
  return r;
}

/** Distancia logarítmica entre dos precios (0 = iguales). Infinito si alguno no tiene precio. */
function distanciaPrecio(a: number, b: number): number {
  if (!(a > 0) || !(b > 0)) return Number.POSITIVE_INFINITY;
  return Math.abs(Math.log(a / b));
}

/**
 * Ids de los `cantidad` candidatos más parecidos al origen, del más al menos parecido. Excluye al
 * propio origen. Desempata por nombre para que el resultado sea estable.
 */
export interface OpcionesRanking {
  /** Un producto de otro tipo entra sólo por precio (sin exigir una palabra en común). Para completar con hermanas. */
  sinPalabraComun?: boolean;
  /** Factor máximo de precio para un producto de otro tipo. Default `FACTOR_PRECIO_MAXIMO`. */
  factorPrecio?: number;
}

export function ordenarRelacionados(
  origen: { id: string; name: string; brand: string; price: number },
  candidatos: readonly CandidatoRelacionado[],
  cantidad: number,
  opciones: OpcionesRanking = {},
): string[] {
  const tipoOrigen = tipoDeNombre(origen.name);
  const marcaOrigen = normalizarTexto(origen.brand);
  const tope = Math.log(opciones.factorPrecio ?? FACTOR_PRECIO_MAXIMO);
  const raicesOrigen = raices(origen.name);

  const puntuados: { id: string; name: string; puntos: number }[] = [];
  for (const c of candidatos) {
    if (c.id === origen.id) continue;
    const mismoTipo = tipoOrigen !== "" && tipoDeNombre(c.name) === tipoOrigen;
    const distancia = distanciaPrecio(origen.price, c.price);
    const comparte = [...raices(c.name)].some((r) => raicesOrigen.has(r));
    if (!mismoTipo && (distancia > tope || (!comparte && !opciones.sinPalabraComun))) continue;
    const puntos =
      (mismoTipo ? PUNTOS_MISMO_TIPO : 0) +
      (comparte ? PUNTOS_PALABRA_COMUN : 0) +
      (marcaOrigen !== "" && normalizarTexto(c.brand) === marcaOrigen ? PUNTOS_MISMA_MARCA : 0) -
      (Number.isFinite(distancia) ? distancia * PESO_PRECIO : tope * PESO_PRECIO);
    puntuados.push({ id: c.id, name: c.name, puntos });
  }
  puntuados.sort((a, b) => b.puntos - a.puntos || a.name.localeCompare(b.name, "es") || a.id.localeCompare(b.id));
  return puntuados.slice(0, Math.max(0, cantidad)).map((p) => p.id);
}
