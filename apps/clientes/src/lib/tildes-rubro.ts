/**
 * Tildes que el dato fuente pierde: Alegra guarda los nombres en MAYÚSCULAS sin tildes
 * ("LAMPARA", "MAGNETICO", "BATERIA") y algunos nombres de categoría del CRM vienen sin tilde
 * ("Protecciones electricas"). Al mostrarlos se reponen las de las palabras del rubro.
 *
 * Sólo display (igual que `formatNombreProducto` y `formatRubro`): la búsqueda, los filtros y las
 * URLs siguen usando el dato crudo, y la búsqueda ya ignora tildes.
 *
 * Lista cerrada y conservadora: palabras que en el rubro siempre llevan tilde. Nada ambiguo
 * ("publico"/"público", "termino"/"término", "practico" como verbo). La «ñ» no se toca.
 */

/** Adjetivos (masculino singular con su tilde): cada uno da sus cuatro formas (-o, -a, -os, -as). */
const ADJETIVOS = [
  "magnético", "termomagnético", "electromagnético", "eléctrico", "electrónico", "térmico", "automático",
  "metálico", "plástico", "acrílico", "cerámico", "hermético", "monofásico", "trifásico", "bifásico",
  "estático", "dinámico", "económico", "técnico", "ultrasónico", "fotoeléctrico", "básico", "clásico",
  "óptico", "acústico", "hidráulico", "neumático", "mecánico", "inalámbrico", "rápido", "cálido",
];

/** Otras palabras del rubro (cada forma escrita a mano). */
const PALABRAS = [
  "lámpara", "lámparas", "diámetro", "diámetros", "ángulo", "ángulos", "batería", "baterías",
  "cámara", "cámaras", "módulo", "módulos", "válvula", "válvulas", "célula", "células",
  "fotocélula", "fotocélulas", "lámina", "láminas", "máximo", "máxima", "mínimo", "mínima",
  "tensión", "protección", "conexión", "extensión", "iluminación", "instalación", "sección",
  "presión", "función", "posición", "fijación", "medición", "aleación", "energía", "área",
  "plafón", "cajón", "botón", "cáncamo", "carbón", "polímero", "multímetro", "multímetros",
  "amperímetro", "voltímetro", "termómetro", "jardín", "galpón", "relé", "relés",
  "carpintería", "jardinería", "plomería", "pinturería", "ferretería",
];

const sinTilde = (p: string) => p.normalize("NFD").replace(/[\u0301]/g, "").normalize("NFC");

/** Un `Map` y no un objeto: una palabra de un nombre como «constructor» no puede leer el prototipo. */
const TILDES: ReadonlyMap<string, string> = (() => {
  const m = new Map<string, string>();
  for (const adj of ADJETIVOS) {
    const raiz = adj.slice(0, -1);
    for (const fin of ["o", "a", "os", "as"]) m.set(sinTilde(raiz + fin), raiz + fin);
  }
  for (const p of PALABRAS) m.set(sinTilde(p), p);
  return m;
})();

/** La palabra (en minúscula) con su tilde, si es una del rubro; si no, igual. */
export function conTilde(palabra: string): string {
  return TILDES.get(palabra) ?? palabra;
}

/**
 * Repone las tildes de cada palabra del rubro en un texto, respetando la mayúscula inicial de cada
 * palabra ("Protecciones electricas" → "Protecciones eléctricas", "Lampara" → "Lámpara").
 */
export function conTildes(texto: string): string {
  return texto.replace(/\p{L}+/gu, (p) => {
    const baja = p.toLowerCase();
    const fija = TILDES.get(baja);
    if (!fija) return p;
    if (p === baja) return fija;
    if (p === p.toUpperCase() && p.length > 1) return fija.toUpperCase();
    return fija.charAt(0).toUpperCase() + fija.slice(1);
  });
}
