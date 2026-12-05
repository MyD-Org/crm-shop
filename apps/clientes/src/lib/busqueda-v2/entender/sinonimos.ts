/**
 * Sinónimos de la búsqueda v2: cómo dice el cliente → cómo lo dice el
 * catálogo. Módulo puro, en código (la iteración "diccionario editable en el
 * admin" lo convierte en datos sin cambiar la forma).
 *
 * Se armó una vez leyendo los nombres reales del catálogo del tenant de prueba
 * (frecuencia de palabras, 2026-09-30) y se revisó a mano. Ejemplos de lo que
 * resuelve: el catálogo dice "lámpara" y casi nunca "foco" (1 producto contra
 * cientos); "proyector" aparece 3 veces y "reflector" 169; "térmica" son los
 * interruptores termomagnéticos; "zapatilla" no aparece y "prolongador" sí.
 *
 * Reglas:
 * - Claves normalizadas (minúsculas, sin tildes) y en SINGULAR: se comparan
 *   contra `raizPlural` del token ("focos" → "foco"). Las de varias palabras
 *   ("llave de luz") se buscan como frase en la consulta normalizada.
 * - Valores: COMIENZOS de palabra del catálogo (se buscan con borde de palabra
 *   a la izquierda), así "termomagnet" cubre termomagnético/a/os.
 * - Una expansión es un término BLANDO con peso menor que el original
 *   (`PESO_EXPANSION`): suma candidatos y ordena, nunca filtra.
 * - Nada de marcas ni de códigos.
 */

import { PALABRAS_VACIAS } from "../../busqueda-inteligente/residuo";
import { masculinoDeAgente, raizPlural } from "../../catalogo-busqueda";

/** Peso de un término que sale de un sinónimo (el original pesa 1). */
export const PESO_EXPANSION = 0.7;

export const SINONIMOS: Readonly<Record<string, readonly string[]>> = {
  // Lámparas y luminarias.
  foco: ["lampara", "bulbo"],
  lamparita: ["lampara", "bulbo"],
  bombita: ["lampara", "bulbo"],
  bombilla: ["lampara", "bulbo"],
  "bajo consumo": ["lampara"],
  dicroica: ["dicro"],
  spot: ["embut", "dicro", "cabezal"],
  "ojo de buey": ["embut"],
  plafonier: ["plafon"],
  // Aplique que tira luz para arriba y para abajo: en la calle «doble rayo», en el catálogo casi
  // siempre «bidireccional» (y algún modelo se llama «Doble Rayo»).
  "doble rayo": ["bidireccional"],
  bidireccional: ["doble rayo"],
  proyector: ["reflector"],
  reflector: ["proyector"],
  fluorescente: ["tubo"],
  // Campana industrial: «campana» sola es ambigua (colgante campana, campana de cocina) y la resuelve la
  // palabra que la acompaña (ver FRASES_QUE_RESUELVEN). El catálogo la llama «galponera» y a veces la
  // escribe «higbay».
  "campana led": ["galponera", "higbay"],
  "campana industrial": ["galponera", "higbay"],
  "campana ufo": ["galponera"],
  "campana galpon": ["galponera", "higbay"],
  "high bay": ["galponera", "higbay"],
  highbay: ["galponera", "higbay", "high"],
  higbay: ["galponera", "high"],
  galponera: ["higbay"],
  // «Galpón» es un lugar (contexto), pero junto a «luz» pide galponeras (los reflectores ya los propone la
  // categoría de la luz para un lugar).
  "luz galpon": ["galponera"],
  "iluminacion galpon": ["galponera"],
  arana: ["colgante"],
  suspension: ["colgante"],
  "lampara de pie": ["velador", "pie"],
  "lampara de mesa": ["velador"],
  // Una luz de mesa es un velador o una lámpara de escritorio.
  "luz de mesa": ["velador", "escritorio"],
  velador: ["lampara de pie", "lampara de mesa"],
  farola: ["farol"],
  poste: ["farol", "columna"],
  "cinta led": ["tira"],
  "manguera led": ["neon", "tira"],
  neon: ["tira"],
  // «Tira de led» se dice «tira» (cinta) y el catálogo también la nombra «neón flex».
  tira: ["neon"],
  guirnalda: ["guirnalda", "luces"],
  navidad: ["guirnalda"],
  portalampara: ["zocalo"],
  boquilla: ["portalampara"],
  zocalo: ["portalampara"],
  // Protecciones.
  termica: ["termomagnet"],
  "llave termica": ["termomagnet"],
  termomagnetica: ["termomagnet"],
  disyuntor: ["diferencial"],
  diferencial: ["disyuntor"],
  "puesta a tierra": ["jabalina", "tierra"],
  // Llaves, tomas y accesorios.
  "llave de luz": ["interruptor", "tecla", "modulo"],
  interruptor: ["tecla", "llave"],
  tecla: ["interruptor"],
  perilla: ["interruptor", "tecla"],
  enchufe: ["toma", "tomacorriente"],
  toma: ["tomacorriente"],
  tomacorriente: ["toma"],
  zapatilla: ["prolongador", "toma"],
  alargue: ["prolongador"],
  alargador: ["prolongador"],
  dimmer: ["regulador", "variador", "atenuador"],
  regulador: ["dimmer", "variador"],
  // Decorativa: lámparas de filamento/vintage y guirnaldas. Sin "deco" como clave ni como valor: es
  // el nombre de una línea de teclas ("Arq & Deco") y arrastraría interruptores.
  decorativa: ["filamento", "vintage", "guirnalda"],
  decorativo: ["filamento", "vintage", "guirnalda"],
  // Domótica y conectividad.
  celular: ["wifi", "smart", "inteligente"],
  celu: ["wifi", "smart", "inteligente"],
  wifi: ["smart", "inteligente"],
  inteligente: ["smart", "wifi"],
  domotica: ["smart", "wifi"],
  // Sensores, control y automatismo.
  sensor: ["deteccion", "movimiento", "fotocel"],
  movimiento: ["sensor", "deteccion"],
  fotocelula: ["fotocel"],
  // "Que se prenda sola": encendido automático (sensor de movimiento o fotocélula).
  "prenda sola": ["sensor", "movimiento", "fotocel"],
  "prenda solo": ["sensor", "movimiento", "fotocel"],
  "prende sola": ["sensor", "movimiento", "fotocel"],
  "encienda sola": ["sensor", "movimiento", "fotocel"],
  "enciende sola": ["sensor", "movimiento", "fotocel"],
  temporizador: ["timer"],
  timer: ["temporizador"],
  transformador: ["trafo"],
  trafo: ["transformador"],
  fuente: ["driver"],
  driver: ["fuente"],
  bornera: ["borne"],
  canaleta: ["cablecanal"],
  cano: ["corrugado", "cablecanal"],
  tablero: ["gabinete", "caja"],
  gabinete: ["caja"],
  cordon: ["cable"],
  // Ventilación y climatización.
  olor: ["extractor"],
  vapor: ["extractor", "campana"],
  humo: ["extractor", "campana"],
  ventilar: ["extractor", "ventilador"],
  calefactor: ["caloventor", "estufa", "calefaccion"],
  estufa: ["calefactor", "caloventor"],
  caloventor: ["calefactor", "estufa"],
  // Seguridad.
  camara: ["camara", "dvr", "nvr"],
  grabador: ["dvr", "nvr"],
  alarma: ["sirena"],
  // Herramientas.
  tester: ["multimetro", "buscapolo"],
  "medir tension": ["multimetro", "tester", "buscapolo"],
  multimetro: ["tester"],
  // Sólo "taladro" (el "taladro atornillador" es la misma herramienta). "destornillador" NO: el manual no
  // reemplaza al eléctrico y traía las «puntas de destornillador» antes que los atornilladores.
  atornillador: ["taladro"],
  // «Ajustar/apretar un tornillo»: el catálogo dice destornillador o atornillador.
  ajustar: ["destornill", "atornill"],
  ajustador: ["destornill", "atornill"],
  apretar: ["destornill", "atornill"],
  // Engrampadora (como se dice en la calle), engrapadora y abrochadora: la misma herramienta.
  engrampadora: ["engrap", "abroch"],
  engrapadora: ["engramp", "abroch"],
  abrochadora: ["engramp", "engrap"],
  // Motosierra (a nafta) y electrosierra (a batería): la misma herramienta para el que la pide. «Sierra» no
  // las encuentra sola porque el catálogo las escribe en una palabra y se busca desde el comienzo. La sierra
  // de poda a batería es una electrosierra chica que el catálogo nombra como «sierra de poda»: sin la frase,
  // «electrosierra» no la trae y con «sierra» queda atrás de todo lo que empieza con «sierra».
  motosierra: ["electrosierra", "sierra de poda"],
  electrosierra: ["motosierra", "sierra de poda"],
  sierra: ["electrosierra", "motosierra", "sierra de poda"],
  mecha: ["broca"],
  broca: ["mecha"],
  // La base de carga de una batería de herramienta figura como «cargador»; la de un velador, como «base de
  // carga». La frase entera es también su propia expansión: «base» y «carga» sueltas no buscan (ver
  // FRASES_QUE_RESUELVEN).
  "base de carga": ["cargador", "base de carga"],
  "base cargador": ["base de carga"],
  cargador: ["base de carga"],
  pila: ["bateria"],
  bateria: ["pila"],
  linterna: ["linterna", "farol"],
};

const CLAVES_FRASE = Object.keys(SINONIMOS).filter((k) => k.includes(" "));

/**
 * Forma compacta de un texto para comparar frases: palabras en singular y sin palabras vacías.
 * «campanas para el galpón» y «campana galpon» quedan iguales.
 */
export function compactoDeFrase(texto: string): string {
  return texto
    .split(/\s+/)
    .filter((t) => t && !PALABRAS_VACIAS.has(t))
    .map(raizPlural)
    .join(" ");
}

/**
 * ¿La frase está en la consulta? Tal cual («llave de luz») o en su forma compacta, así una frase
 * escrita con otra preposición o en plural también cuenta («campanas para galpón» = «campana galpon»).
 */
function tieneFrase(texto: string, compacto: string, frase: string): boolean {
  return texto.includes(` ${frase} `) || compacto.includes(` ${compactoDeFrase(frase)} `);
}

/**
 * Frases en las que un sustantivo AMBIGUO (ver `diccionario.ts`) queda resuelto por la palabra que lo
 * acompaña y deja de nombrar su propia familia: en «llave térmica» la llave es la termomagnética, no la de
 * luz ni la de ajuste. Clave: la frase normalizada en singular; valor: las palabras que, dentro de ella, son
 * sólo contexto (no recuperan como producto ni proponen su categoría). El resto de la frase y su sinónimo
 * siguen buscando como siempre.
 */
export const FRASES_QUE_RESUELVEN: Readonly<Record<string, readonly string[]>> = {
  "llave termica": ["llave"],
  // El aplique «doble rayo»: «doble» sola trae tomacorrientes, frentes y teclas dobles.
  "doble rayo": ["doble"],
  // La campana industrial (galponera): «campana» deja de traer colgantes y campanas de cocina.
  "campana led": ["campana"],
  "campana industrial": ["campana", "industrial"],
  "campana ufo": ["campana"],
  "campana galpon": ["campana"],
  // «base» sola trae bases de fusible o de relé y «carga», la «carga máxima» de escaleras y bolsos.
  "base de carga": ["base", "carga"],
  "base cargador": ["base"],
};

/**
 * Accesorios que otros productos traen incluidos («taladro … incluye cargador»): quien EMPIEZA pidiendo el
 * accesorio lo busca a él, no la herramienta que lo trae. Son comienzos en forma compacta (`compactoDeFrase`)
 * de la consulta. `ACCESORIO_EN_NOMBRE`: cómo empieza el nombre de un producto que ES ese accesorio.
 */
const ACCESORIOS_INCLUIDOS = ["cargador", "base carga", "base cargador"];
export const ACCESORIO_EN_NOMBRE = "^(modulo )?(cargador|base de carga)";

/** ¿La consulta normalizada empieza pidiendo el accesorio? («cargador de batería» sí; «velador con cargador» no). */
export function pideAccesorioIncluido(consultaNorm: string): boolean {
  const compacto = `${compactoDeFrase(consultaNorm)} `;
  return ACCESORIOS_INCLUIDOS.some((a) => compacto.startsWith(`${a} `));
}

/** Palabras (en singular) que la consulta usa sólo como calificador por una de `FRASES_QUE_RESUELVEN`. */
export function resueltasPorFrase(tokensSingular: readonly string[]): Set<string> {
  const unidos = tokensSingular.join(" ");
  const texto = ` ${unidos} `;
  const compacto = ` ${compactoDeFrase(unidos)} `;
  const salida = new Set<string>();
  for (const [frase, palabras] of Object.entries(FRASES_QUE_RESUELVEN)) {
    if (tieneFrase(texto, compacto, frase)) for (const p of palabras) salida.add(p);
  }
  return salida;
}

/**
 * Sinónimos de las frases del diccionario que están en la consulta, por cada palabra de la frase (en
 * singular, sin las vacías): en «aplique doble rayo», «bidireccional» vale por «doble» y por «rayo».
 * Lo usa el orden para que un producto que nombra el sinónimo cumpla las palabras de la frase.
 */
export function expansionesDeFrases(consultaNorm: string): Map<string, string[]> {
  const texto = ` ${consultaNorm} `;
  const compacto = ` ${compactoDeFrase(consultaNorm)} `;
  const salida = new Map<string, string[]>();
  for (const k of CLAVES_FRASE) {
    if (!tieneFrase(texto, compacto, k)) continue;
    for (const palabra of compactoDeFrase(k).split(" ")) {
      const previas = salida.get(palabra) ?? [];
      salida.set(palabra, [...previas, ...SINONIMOS[k].filter((e) => !previas.includes(e))]);
    }
  }
  return salida;
}

/**
 * Expansiones de una consulta normalizada: por cada clave presente (palabra
 * en singular o frase), sus términos del catálogo, sin repetir lo que ya está
 * en la consulta. En el orden de la consulta.
 */
export function expansiones(tokensSingular: readonly string[], consultaNorm: string): string[] {
  const texto = ` ${consultaNorm} `;
  const compacto = ` ${compactoDeFrase(consultaNorm)} `;
  const claves = [
    ...CLAVES_FRASE.filter((k) => tieneFrase(texto, compacto, k)),
    // Un femenino en "-dora" toma los sinónimos de su forma en "-dor" ("atornilladora" los de
    // "atornillador"), igual que la busca en el catálogo (`formasTermino`).
    ...tokensSingular.map((t) => (Object.hasOwn(SINONIMOS, t) ? t : masculinoDeAgente(t))).filter((t): t is string => !!t && Object.hasOwn(SINONIMOS, t)),
  ];
  const propios = new Set(tokensSingular.flatMap((t) => [t, masculinoDeAgente(t) ?? t]));
  const salida: string[] = [];
  for (const c of claves) {
    for (const e of SINONIMOS[c]) {
      if (!propios.has(e) && !salida.includes(e)) salida.push(e);
    }
  }
  return salida;
}
