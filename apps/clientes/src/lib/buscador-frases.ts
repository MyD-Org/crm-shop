/**
 * Frases del catálogo para el autocompletado del buscador del header (lo que Mercado Libre muestra
 * al escribir «doble» → «doble rayo», «doble módulo»). Módulo puro: la lista sale de los nombres de
 * los productos publicados y con stock (`frasesDelCatalogoPublicas`, cacheada con el catálogo) y la
 * ruta `/api/shop/sugerencias` la suma DESPUÉS de las búsquedas frecuentes reales.
 *
 * Cómo se arma, para que las frases sean búsquedas que alguien escribiría:
 * - Sólo desde el COMIENZO de cada parte del nombre («Línea - Aplique bidireccional 10W» tiene dos
 *   partes): ahí está el sustantivo del producto. Una frase del medio («doble línea» en
 *   «Tomacorriente doble línea X») no es una búsqueda.
 * - De 1 a 3 palabras de letras; corta en el primer número o código. Adentro sólo valen «de» y
 *   «para» («lámpara de pie»); otra palabra vacía corta la frase, y ninguna termina en una.
 * - Cuenta productos distintos: la opción de una variante («… / Rojo») no suma. Singular y plural
 *   son la misma frase (`raizPlural` por palabra) y se muestra la grafía más usada, con tildes.
 * - Queda lo que aparece en al menos `MIN_PRODUCTOS_FRASE` productos, salvo las de dos palabras
 *   («doble rayo», «lámpara de pie»): con un solo producto ya nombran un tipo de producto, y en un
 *   catálogo chico son justo las que faltan. Una palabra sola de un solo producto suele ser el
 *   nombre de una línea y tres, el de un modelo.
 * - Las claves del diccionario de sinónimos (vocabulario de la calle que el catálogo no usa, como
 *   «llave de luz») entran al final, con la grafía del catálogo para cada palabra que conoce.
 */
import { PALABRAS_VACIAS } from "./busqueda-inteligente/residuo";
import { normalizarConsulta } from "./buscador-sugerencias";
import { raizPlural } from "./catalogo-busqueda";
import { normalizarTexto } from "./catalogo-atributos";

/** Una frase aparece en al menos esta cantidad de productos distintos (salvo las de dos palabras). */
export const MIN_PRODUCTOS_FRASE = 2;

/** Mínimo de productos según cuántas palabras con significado tiene la frase («de» y «para» no cuentan). */
function minimoPara(clave: string): number {
  const palabras = clave.split(" ").filter((w) => !VACIAS_DEL_MEDIO.has(w)).length;
  return palabras === 2 ? 1 : MIN_PRODUCTOS_FRASE;
}
/** Palabras por frase. */
const MAX_PALABRAS = 3;
/** Palabras vacías que pueden ir en el medio de una frase. */
const VACIAS_DEL_MEDIO = new Set(["de", "para"]);
/** Más palabras que cortan una frase además de las vacías de la búsqueda. */
const CORTAN = new Set([...PALABRAS_VACIAS, "x", "hasta", "tipo"]);
const PALABRA = /^[a-zñáéíóúü]+$/;

export interface FraseCatalogo {
  /** Como se muestra: minúsculas, con la grafía más usada en los nombres. */
  texto: string;
  /** Productos distintos cuyo nombre empieza (alguna parte) con la frase; 0 = clave del diccionario. */
  productos: number;
}

/** Las partes de un nombre: sin la opción de la variante y separadas por « - », comas o paréntesis. */
function partes(nombre: string): string[][] {
  const base = nombre.split(" / ")[0].toLowerCase();
  return base
    .split(/\s+-\s+|[,()/|;:+]+/)
    .map((p) => p.trim().split(/\s+/).map((w) => w.replace(/[.]+$/, "")).filter(Boolean))
    .filter((p) => p.length > 0);
}

/** Frases que arrancan al comienzo de una parte (en su grafía original, en minúsculas). */
function frasesDeParte(palabras: readonly string[]): string[][] {
  const salida: string[][] = [];
  for (let n = 1; n <= Math.min(MAX_PALABRAS, palabras.length); n++) {
    const w = palabras[n - 1];
    const norm = normalizarTexto(w);
    if (!PALABRA.test(w)) break;
    const esPrimera = n === 1;
    if (CORTAN.has(norm) && (esPrimera || !VACIAS_DEL_MEDIO.has(norm))) break;
    // Una palabra vacía del medio no cierra frase: «lámpara de» no, «lámpara de pie» sí.
    if (VACIAS_DEL_MEDIO.has(norm)) continue;
    if (norm.length < 3) break;
    salida.push(palabras.slice(0, n));
  }
  return salida;
}

/** Clave de una frase: palabras normalizadas y en singular. */
const claveDe = (palabras: readonly string[]) => palabras.map((w) => raizPlural(normalizarTexto(w))).join(" ");

/** La grafía más usada; en un empate, la más corta (el singular) y después la primera vista. */
function grafiaMasUsada(conteo: ReadonlyMap<string, number>): string {
  let mejor = "";
  let max = 0;
  for (const [g, n] of conteo) {
    if (n > max || (n === max && g.length < mejor.length)) {
      mejor = g;
      max = n;
    }
  }
  return mejor;
}

/**
 * Frases del catálogo para autocompletar, de las de más productos a las de menos (empate: la más
 * corta). `claves`: claves del diccionario de sinónimos, normalizadas; van al final.
 */
export function frasesDeNombres(nombres: readonly string[], claves: readonly string[] = []): FraseCatalogo[] {
  const productos = new Map<string, Set<string>>();
  const grafias = new Map<string, Map<string, number>>();
  const grafiaPalabra = new Map<string, Map<string, number>>();

  const sumar = (mapa: Map<string, Map<string, number>>, clave: string, grafia: string) => {
    const conteo = mapa.get(clave) ?? new Map<string, number>();
    conteo.set(grafia, (conteo.get(grafia) ?? 0) + 1);
    mapa.set(clave, conteo);
  };

  for (const nombre of nombres) {
    const base = normalizarConsulta(nombre.split(" / ")[0]);
    if (!base) continue;
    for (const parte of partes(nombre)) {
      for (const w of parte) if (PALABRA.test(w)) sumar(grafiaPalabra, normalizarTexto(w), w);
      for (const frase of frasesDeParte(parte)) {
        const clave = claveDe(frase);
        const ids = productos.get(clave) ?? new Set<string>();
        ids.add(base);
        productos.set(clave, ids);
        sumar(grafias, clave, frase.join(" "));
      }
    }
  }

  const delCatalogo: FraseCatalogo[] = [];
  for (const [clave, ids] of productos) {
    if (ids.size < minimoPara(clave)) continue;
    delCatalogo.push({ texto: grafiaMasUsada(grafias.get(clave)!), productos: ids.size });
  }
  delCatalogo.sort((a, b) => b.productos - a.productos || a.texto.length - b.texto.length || a.texto.localeCompare(b.texto));

  const vistas = new Set(delCatalogo.map((f) => claveDe(f.texto.split(" "))));
  const delDiccionario: FraseCatalogo[] = [];
  for (const c of claves) {
    const palabras = normalizarConsulta(c).split(" ").filter(Boolean);
    const clave = claveDe(palabras);
    if (!palabras.length || vistas.has(clave)) continue;
    vistas.add(clave);
    const texto = palabras.map((w) => (grafiaPalabra.has(w) ? grafiaMasUsada(grafiaPalabra.get(w)!) : w)).join(" ");
    delDiccionario.push({ texto, productos: 0 });
  }
  return [...delCatalogo, ...delDiccionario];
}

/**
 * Frases que completan lo escrito (empiezan con el texto, sin importar tildes, mayúsculas ni
 * espacios de más), sin la igual a lo escrito, en el orden de la lista y hasta `max`.
 */
export function frasesQueCompletan(frases: readonly FraseCatalogo[], texto: string, max: number): string[] {
  const escrito = normalizarConsulta(texto);
  if (!escrito || max <= 0) return [];
  const salida: string[] = [];
  for (const f of frases) {
    const n = normalizarConsulta(f.texto);
    if (n === escrito || !n.startsWith(escrito)) continue;
    salida.push(f.texto);
    if (salida.length >= max) break;
  }
  return salida;
}

/**
 * Las sugerencias del desplegable: primero las búsquedas frecuentes reales y después las frases del
 * catálogo, sin repetir (sin importar tildes ni mayúsculas) y sin las que son el nombre de una marca
 * (esa ya tiene su fila de filtro), hasta `max`.
 */
export function unirSugerencias(
  frecuentes: readonly string[],
  frases: readonly string[],
  marcas: readonly string[],
  max: number,
): string[] {
  const vistas = new Set(marcas.map(normalizarConsulta));
  const salida: string[] = [];
  for (const s of frecuentes) {
    const n = normalizarConsulta(s);
    if (salida.length >= max) break;
    if (vistas.has(n)) continue;
    vistas.add(n);
    salida.push(s);
  }
  for (const s of frases) {
    const n = normalizarConsulta(s);
    if (salida.length >= max) break;
    if (vistas.has(n)) continue;
    vistas.add(n);
    salida.push(s);
  }
  return salida;
}
