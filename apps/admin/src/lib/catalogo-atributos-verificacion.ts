/**
 * Verificador determinista de atributos leídos de un PDF por un modelo (módulo PURO: sin red, sin
 * base, sin archivos). El modelo propone {valor, cita?} por atributo y una `fila` por producto; este
 * código decide qué se acepta. El modelo NUNCA carga nada por su cuenta.
 *
 * EVIDENCIA POSICIONAL. Las tablas de los catálogos salen de pdfjs por celdas (muchas veces por
 * columna: encabezado y valor NO son texto contiguo), así que la cita ya no se exige literal (es
 * informativa). Se trabaja con los items de texto y sus coordenadas:
 *
 * 1. El VALOR se busca en las celdas (con el rótulo de su línea: "IP" + "20"): número + unidad
 *    normalizados (coma o punto), o el término del vocabulario / sus sinónimos.
 * 2. Ficha propia de UN producto: se acepta si el valor es el ÚNICO de esa magnitud en el PDF. Los
 *    términos de vocabulario sin unidad (color, montaje, tono, curva, zócalo) se aceptan igual si hay un
 *    único término de esa clave. Si hay varios valores distintos: hace falta `fila` y la regla 3.
 * 3. Tabla o variantes: la `fila` tiene que coincidir con el producto (código de Alegra sin sufijo de
 *    marca, o todos los tokens número+unidad del nombre: 20W, 63A, 300x1200, en las celdas de esa
 *    fila o columna) Y el valor tiene que estar en la MISMA línea que el identificador de la fila (tabla
 *    normal) o en la MISMA columna (tabla transpuesta: los modelos son encabezados de columna, se
 *    detecta porque hay otros identificadores de la misma forma en su línea).
 * 4. CRUCE CON EL NOMBRE: si el nombre ya dice otro valor para la misma clave, se descarta el del PDF
 *    ("contradice_nombre").
 * 5. SIN CAPA DE TEXTO: no se carga nada ("sin_texto").
 *    COLOR DE LA LUZ: para `color`, si el término figura tras "luz"/"tipo de luz"/"color de luz"/"light"
 *    (en su celda, su línea o el encabezado de su columna), o el producto es una fuente de luz de color
 *    (RGB, tira, lámpara) y el rótulo no es carcasa/cuerpo/terminación/acabado/"color", se descarta
 *    ("color_de_luz"): es el color de la luz, no del producto.
 * 6. Rangos y vocabularios de `normalizarAtributos` siguen aplicando ("valor_invalido").
 */
import {
  CLAVES_ATRIBUTO,
  DEFINICION_ATRIBUTOS,
  dimerizableDeTexto,
  extraerAtributosDeNombre,
  medidasValidas,
  normalizarAtributos,
  type AtributoExtraido,
  type ClaveAtributo,
} from "./catalogo-atributos-extraccion"
import { agruparLineas, textoDeItems, tieneTexto, type ItemTexto } from "./catalogo-ficha-texto"

export const MOTIVOS = [
  "sin_texto",
  "fila_ausente",
  "fila_no_en_texto",
  "fila_no_coincide",
  "valor_fuera_de_fila",
  "ambiguo_en_fila",
  "termino_fuera_de_fila",
  "valor_en_rango_o_lista",
  "valor_por_metro",
  "valor_maximo",
  "tension_parcial",
  "producto_no_ubicado",
  "valor_en_otra_pagina",
  "valor_invalido",
  "tono_sin_rotulo_de_luz",
  "tono_en_accesorio",
  "montaje_fuera_de_rotulo",
  "angulo_no_es_de_luz",
  "potencia_equivalente",
  "valor_no_en_texto",
  "unidad_no_en_texto",
  "contradice_nombre",
  "color_de_luz",
  "conflicto_entre_lecturas",
  "clave_desconocida",
  "producto_desconocido",
  "pdf_inexistente",
  "pdf_ilegible",
  "pdf_fuera_del_directorio",
  "linea_invalida",
] as const
export type Motivo = (typeof MOTIVOS)[number]

/** Una línea de `lectura/crudo/*.jsonl`: lo que escribe el subagente (dato NO confiable). */
export interface LecturaCruda {
  id: string
  /** Ruta relativa al directorio de trabajo: `pdfs/<archivo>` o `recortes/<archivo>`. */
  pdf: string
  /** Identificador literal de la fila/variante (o columna) usada: modelo o código; null si la ficha es de un solo producto. */
  fila: string | null
  /** `cita` es opcional e informativa: no decide nada. */
  atributos: Record<string, { valor: unknown; cita?: unknown }>
}

export interface ContextoVerificacion {
  /** Código de Alegra del producto (`catalog_products.code`). */
  code: string | null
  nombre: string
  /** Items de texto con coordenadas por página; null si no se pudo extraer. */
  paginas: ItemTexto[][] | null
  /** ¿El PDF es la ficha propia de un único producto? */
  unicoProducto: boolean
}

export type ReglaAceptacion = "unico" | "vocabulario" | "fila"

export interface Aceptado {
  clave: ClaveAtributo
  valorNum: number | null
  valorTexto: string | null
  cita: string | null
  /** Qué regla lo aceptó y el texto del PDF que lo respalda (para revisar a ojo). */
  regla: ReglaAceptacion
  evidencia: string
  pagina: number
  /** Si la cita del modelo aparece textual en alguna línea del PDF (informativo). */
  citaEnTexto: boolean
}

export interface Descarte {
  clave: string
  motivo: Motivo
  valor: unknown
  cita: unknown
}

export interface ResultadoVerificacion {
  aceptados: Aceptado[]
  descartes: Descarte[]
}

// ───────────────────────── normalización ─────────────────────────

/** Mayúsculas, sin tildes, guiones unificados, "×" → "X" y espacios colapsados. */
export function normalizarCita(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase()
    .replace(/[‐-―−]/g, "-")
    .replace(/×/g, "X")
    // "16*56mm": el asterisco entre números es el "por" de una medida.
    .replace(/(\d)\s?\*\s?(?=\d)/g, "$1X")
    .replace(/\s+/g, " ")
    .trim()
}

const compacto = (s: string) => s.replace(/\s+/g, "")
const tieneAlfanum = (s: string) => /[A-Z0-9]/.test(s)
const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/** Todos los números de un texto (coma o punto decimal; "1.200" también cuenta como 1200). */
export function numerosDe(texto: string): Set<number> {
  const out = new Set<number>()
  for (const m of texto.matchAll(/\d+(?:[.,]\d+)*/g)) {
    const t = m[0]
    out.add(Number(t.replace(",", ".")))
    if (/^\d{1,3}(?:[.,]\d{3})+$/.test(t)) out.add(Number(t.replace(/[.,]/g, "")))
  }
  return out
}

/** Fuente de regex que matchea un número con coma o punto y separador de miles opcional. */
function altNumero(n: number): string {
  const s = String(n)
  const [ent, dec] = s.split(".")
  const entRe = ent.length > 3 ? `${ent.slice(0, -3)}[.,]?${ent.slice(-3)}` : ent
  return dec ? `${entRe}[.,]${dec}` : entRe
}

// ───────────────────────── código del producto y fila ─────────────────────────

/**
 * Variantes del código de Alegra para buscarlo en la fila: sin el sufijo de marca (`-XYZ`), sólo
 * alfanumérico y, si el prefijo de 2-3 dígitos viene duplicado, también la forma sin la repetición.
 * Se descartan las muy cortas: mezcla de letras y dígitos, mínimo 4 ("RF20"); sólo letras, 6; sólo
 * dígitos, 7 (los números cortos chocan con precios, cantidades y medidas).
 */
export function variantesCodigo(code: string | null | undefined): string[] {
  if (!code) return []
  const nucleo = normalizarCita(code).replace(/-[A-Z]{2,4}$/, "").replace(/[^A-Z0-9]/g, "")
  const vs = [nucleo]
  const dup = /^(\d{2,3})\1/.exec(nucleo)
  if (dup) vs.push(nucleo.slice(dup[1].length))
  const largoMinimo = (v: string) => (/\d/.test(v) && /[A-Z]/.test(v) ? 4 : /^\d+$/.test(v) ? 7 : 6)
  return vs.filter((v) => v.length >= largoMinimo(v))
}

/** Regex del código en un texto normalizado: a lo sumo UN separador entre caracteres, con bordes. */
function regexCodigo(variante: string): RegExp {
  return new RegExp(`(?<![A-Z0-9])${[...variante].map(escapar).join("[ .\\-/]?")}(?![A-Z0-9])`)
}

const largoMinimoCodigo = (v: string) => (/\d/.test(v) && /[A-Z]/.test(v) ? 4 : /^\d+$/.test(v) ? 7 : 6)

/**
 * ¿La fila identifica a este código de Alegra? Tres formas:
 * - la fila ES el código (sin sufijo de marca, con o sin separadores; sirve un SKU corto "3537");
 * - el código figura dentro de la fila (con las longitudes mínimas de `variantesCodigo`);
 * - la fila es el modelo y el código de Alegra le agrega variante y marca ("EFLG2-100W" ⊂
 *   "EFLG2-100W-WW-MCL"), con la misma longitud mínima.
 */
export function filaCoincideConCodigo(filaNorm: string, code: string | null | undefined): boolean {
  if (!code) return false
  const filaCore = filaNorm.replace(/[^A-Z0-9]/g, "")
  const codeNorm = normalizarCita(code)
  const nucleo = codeNorm.replace(/-[A-Z]{2,4}$/, "").replace(/[^A-Z0-9]/g, "")
  const dup = /^(\d{2,3})\1/.exec(nucleo)
  const nucleos = dup ? [nucleo, nucleo.slice(dup[1].length)] : [nucleo]
  if (filaCore.length >= 3 && nucleos.includes(filaCore)) return true
  if (variantesCodigo(code).some((v) => regexCodigo(v).test(filaNorm))) return true
  return filaCore.length >= largoMinimoCodigo(filaCore) && regexCodigo(filaCore).test(codeNorm)
}

const UNIDADES_TOKEN = "KVA|KW|KA|MA|MM2|MM|CM|MTS|MT|LM|HZ|AH|W|V|A|K|M"

/**
 * Tokens "número + unidad" del nombre y medidas "AxB" ("REFLECTOR 20W" → 20W; "GABINETE 300X1200"
 * → 300x1200). Cada token es una regex lista para probar contra un texto normalizado.
 */
export function tokensDelNombre(nombre: string): { token: string; re: RegExp }[] {
  let resto = normalizarCita(nombre)
  const out: { token: string; re: RegExp }[] = []
  const dims = /(?<![0-9.,])(\d+(?:[.,]\d+)?(?:\s?X\s?\d+(?:[.,]\d+)?){1,2})(?:\s?(?:MM|CM))?(?![A-Z0-9])/g
  resto = resto.replace(dims, (_m, d: string) => {
    const partes = d.split(/\s?X\s?/)
    out.push({
      token: partes.join("x"),
      re: new RegExp(`(?<![0-9.,])${partes.map((p) => altNumero(Number(p.replace(",", ".")))).join("\\s?X\\s?")}(?![0-9])`),
    })
    return " "
  })
  const unid = new RegExp(`(?<![0-9.,]|[A-WYZ])(\\d+(?:[.,]\\d+)?)\\s?(${UNIDADES_TOKEN})(?![A-Z0-9])`, "g")
  for (const m of resto.matchAll(unid)) {
    const n = Number(m[1].replace(",", "."))
    out.push({
      token: `${n}${m[2]}`,
      re: new RegExp(`(?<![0-9.,])${altNumero(n)}\\s?${m[2]}(?![A-Z0-9])`),
    })
  }
  return out
}

// ───────────────────────── valor dentro de la cita ─────────────────────────

/** "/m", " x m", " por metro" tras una unidad (para las claves por metro). */
const POR_METRO = "\\s?(?:/|X|POR)\\s?(?:M|MT|MTS|MTRS|METROS?)(?![A-Z0-9²])"

/** Sufijo de unidad y palabras del campo que aceptamos junto al número, por clave numérica. */
const EVIDENCIA_NUM: Partial<Record<ClaveAtributo, { unidad: string; palabra: string }>> = {
  potencia_w: { unidad: "\\s?(?:W|WATTS?)(?![A-Z])", palabra: "POTENCIA" },
  temperatura_k: { unidad: "\\s?K(?![A-Z])", palabra: "TEMPERATURA|KELVIN" },
  flujo_lm: { unidad: "\\s?(?:LM|LUMENES?)(?![A-Z])", palabra: "FLUJO|LUMEN" },
  tension_v: { unidad: "\\s?(?:V|VAC|VCA|VDC|VCC|VOLTS?)(?![A-Z])", palabra: "TENSION|VOLTAJE" },
  corriente_a: { unidad: "\\s?(?:A|AMPS?|AMPERES?|AMPERIOS?)(?![A-Z0-9])", palabra: "CORRIENTE|AMPERAJE|INTENSIDAD" },
  polos: { unidad: "\\s?(?:P|POLOS?)(?![A-Z0-9])", palabra: "POLOS?|POLAR" },
  seccion_mm2: { unidad: "\\s?(?:MM2|MM²|MM\\^2|MMQ)(?![A-Z0-9])", palabra: "SECCION" },
  poder_corte_ka: { unidad: "\\s?KA(?![A-Z])", palabra: "PODER DE CORTE|POTENCIA DE CORTE|ICN|ICU" },
  sensibilidad_ma: { unidad: "\\s?MA(?![A-Z])", palabra: "SENSIBILIDAD|IDN" },
  largo_m: { unidad: "\\s?(?:M|MT|MTS|MTRS|METROS?)(?![A-Z0-9])", palabra: "LARGO|LONGITUD" },
  angulo_grados: { unidad: "\\s?(?:°|º|GRADOS?|DEG)", palabra: "ANGULO|APERTURA|HAZ" },
  // Por metro: el "/m" TIENE que estar en el texto. Sin palabra clave que lo reemplace: "60 LED" o
  // "14 W" sueltos no alcanzan (el LED total o la potencia total no son la densidad ni la potencia por metro).
  leds_m: { unidad: `\\s?LEDS?${POR_METRO}`, palabra: "(?!)" },
  potencia_w_m: { unidad: `\\s?(?:W|WATTS?)${POR_METRO}`, palabra: "(?!)" },
  // Total del rollo: "300 LED", "300 LEDs" y la forma "300 LEDs xm" de algunos fabricantes. Con "/m", "por
  // metro" o "x m" separado es por metro (leds_m), no el total.
  leds_rollo: { unidad: "\\s?LEDS?(?!\\s?(?:/|POR)\\s?M)(?!\\s+X\\s+M)(?![A-Z0-9²])", palabra: "(?!)" },
  // Diámetro y ancho en mm (0070): "ø25 mm", "25 mm", o la palabra del campo con el número ("Diámetro 25"). Una sección
  // ("4 mm²") no es un diámetro: la unidad no admite el ² ni un dígito pegado.
  diametro_mm: { unidad: "\\s?(?:MM|MILIMETROS?)(?![A-Z0-9²])", palabra: "DIAMETRO|DIAM\\b|Ø" },
  ancho_mm: { unidad: "\\s?(?:MM|MILIMETROS?)(?![A-Z0-9²])", palabra: "ANCHO" },
  // Módulos DIN de un gabinete o caja (0072): "12 módulos", "12 Mod. DIN", "12 polos", "10 bocas"; o la palabra del campo con el número.
  modulos: { unidad: "\\s?(?:MODULOS?|MODS?\\.?|POLOS?|BOCAS?|P\\.)(?![A-Z0-9])", palabra: "MODULOS|CAPACIDAD|BOCAS" },
  // Vida útil (0079): "25.000 h", "50000 hs", "30.000 horas"; o la palabra del campo con el número.
  vida_util_h: { unidad: "\\s?(?:H|HS|HRS|HORAS?|HOURS?)(?![A-Z0-9])", palabra: "VIDA|DURACION|LIFE" },
}

// ───────────────────────── iluminación (0079): IRC, factor de potencia, equivalencia ─────────────────────────

/** Rótulo del IRC y del factor de potencia, PEGADO al número ("IRC >80", "Ra≥90", "FP: 0,9", "cos φ > 0.95"). */
const ROTULO_PEGADO: Partial<Record<ClaveAtributo, string>> = {
  irc: "(?<![A-Z])(?:IRC|CRI|RA)(?![A-Z])",
  factor_potencia: "(?<![A-Z])(?:FP|PF|COS ?Φ?|FACTOR (?:DE )?POTENCIA|POWER FACTOR)(?![A-Z])",
}
/** Sólo como encabezado de columna (celda sola con el número debajo): las mismas palabras y sus formas largas. */
const ROTULO_COLUMNA: Partial<Record<ClaveAtributo, RegExp>> = {
  irc: /(?<![A-Z])(?:IRC|CRI|RA)(?![A-Z])|REPRODUCCION (?:CROMATICA|DE(?:L)? COLOR)|RENDIMIENTO DE COLOR|COLOR RENDERING/,
  factor_potencia: /(?<![A-Z])(?:FP|PF|COS ?Φ?)(?![A-Z])|FACTOR (?:DE )?POTENCIA|POWER FACTOR/,
  vida_util_h: /VIDA|DURACION|LIFE/,
  equivalencia_w: /EQUIVAL|REEMPLAZ|SUSTITU|(?<![A-Z])EQ\.?(?![A-Z])|REPLACE/,
}
const SEP_PEGADO = "[^0-9A-Z]{0,5}"

/** "Equivale a 60W", "reemplaza lámpara de 50W", "Eq. 100W", "Replaces 60W": la potencia equivalente, no la real. */
const RE_PALABRA_EQUIVALENCIA = "(?<![A-Z])(?:EQUIVAL[A-Z]*|REEMPLAZ[A-Z]*|SUSTITU[A-Z]*|EQUIV\\.?|EQ\\.?|REPLACES?)(?![A-Z])"
const fraseEquivalencia = (num: string, flags = "") =>
  new RegExp(`${RE_PALABRA_EQUIVALENCIA}[^0-9]{0,40}?(?<![0-9.,])(${num})\\s?(?:W|WATTS?)(?![A-Z])`, flags)

/** Evidencia de las claves de iluminación sin unidad propia; null = usar la regla general. */
function evidenciaIluminacion(clave: ClaveAtributo, n: number, cita: string, nums: Set<number>): EvidenciaValor | null {
  const rotulo = ROTULO_PEGADO[clave]
  if (rotulo) {
    if (new RegExp(`${rotulo}${SEP_PEGADO}${altNumero(n)}(?![0-9])(?![.,]\\d)`).test(cita)) return "ok"
    return nums.has(n) ? "unidad_no_en_texto" : "valor_no_en_texto"
  }
  if (clave === "equivalencia_w") {
    if (fraseEquivalencia(altNumero(n)).test(cita)) return "ok"
    return nums.has(n) ? "unidad_no_en_texto" : "valor_no_en_texto"
  }
  return null
}

const POLOS_PALABRA: Record<string, number> = { UNIPOLAR: 1, MONOPOLAR: 1, BIPOLAR: 2, TRIPOLAR: 3, TETRAPOLAR: 4 }

type EvidenciaValor = "ok" | "valor_no_en_texto" | "unidad_no_en_texto"

function evidenciaNumerica(clave: ClaveAtributo, a: AtributoExtraido, cita: string): EvidenciaValor {
  const nums = numerosDe(cita)
  if (clave === "ip") {
    return a.valorNum != null && new RegExp(`(?<![A-Z])IP\\s?-?0?${a.valorNum}(?![0-9])`).test(cita)
      ? "ok"
      : nums.has(a.valorNum ?? NaN)
        ? "unidad_no_en_texto"
        : "valor_no_en_texto"
  }
  if (clave === "tension_v") {
    const rango = a.valorTexto ? /^(\d+)[-/](\d+)$/.exec(a.valorTexto) : null
    if (rango) {
      const [x, y] = [Number(rango[1]), Number(rango[2])]
      if (!nums.has(x) || !nums.has(y)) return "valor_no_en_texto"
      const re = new RegExp(
        `(?<![0-9.,])${altNumero(x)}\\s?[-/]\\s?${altNumero(y)}${EVIDENCIA_NUM.tension_v!.unidad}|(?<![0-9.,])${altNumero(y)}\\s?[-/]\\s?${altNumero(x)}${EVIDENCIA_NUM.tension_v!.unidad}`,
      )
      return re.test(cita) || new RegExp(EVIDENCIA_NUM.tension_v!.palabra).test(cita) ? "ok" : "unidad_no_en_texto"
    }
  }
  const n = a.valorNum
  if (n == null) return "valor_no_en_texto"
  const iluminacion = evidenciaIluminacion(clave, n, cita, nums)
  if (iluminacion) return iluminacion
  if (clave === "polos") {
    for (const [pal, v] of Object.entries(POLOS_PALABRA)) if (v === n && new RegExp(`(?<![A-Z])${pal}`).test(cita)) return "ok"
  }
  const kw = clave === "potencia_w" && new RegExp(`(?<![0-9.,])${altNumero(n / 1000)}\\s?KW(?![A-Z])`).test(cita)
  if (kw) return "ok"
  if (!nums.has(n)) return "valor_no_en_texto"
  const ev = EVIDENCIA_NUM[clave]
  if (!ev) return "ok"
  if (new RegExp(`(?<![0-9.,])${altNumero(n)}${ev.unidad}`).test(cita)) return "ok"
  if (!new RegExp(ev.palabra).test(cita)) return "unidad_no_en_texto"
  // La palabra clave alcanza para un número sin unidad ("Corriente 36"), no para uno con OTRA unidad
  // pegada ("36 mA", "36 Wh", "36 VA"): si todas las apariciones del número llevan otra unidad, no vale.
  const apariciones = [...cita.matchAll(new RegExp(`(?<![0-9.,])${altNumero(n)}(?![0-9])(?![.,]\\d)(\\s?(?:${OTRAS_UNIDADES})(?![A-Z0-9]))?`, "g"))]
  return apariciones.length > 0 && apariciones.every((m) => m[1]) ? "unidad_no_en_texto" : "ok"
}

const OTRAS_UNIDADES = "MAH|MA|KA|AH|WH|KWH|KW|MW|VA|KVA|KV|MV|VCA|VAC|VDC|VCC|LM|LX|HZ|MM2|MM|CM|MTS|MT|KG|G|°C|ºC|%|K|W|V|A|M"

/** ¿La unidad del valor es "por metro" ("14 W/m", "2 A x m", "1200 lm/m", "lm por metro")? */
export function esPorMetro(clave: ClaveAtributo, n: number, texto: string): boolean {
  const ev = EVIDENCIA_NUM[clave]
  if (!ev || !["potencia_w", "corriente_a", "flujo_lm"].includes(clave)) return false
  const por = "\\s?(?:/|X|POR)\\s?(?:M|MT|MTS|MTRS|METROS?)(?![A-Z0-9])"
  return new RegExp(`(?<![0-9.,])${altNumero(n)}${ev.unidad.replace(/\(\?!\[A-Z0-9?\]\)$/, "")}${por}`).test(texto)
}

/**
 * ¿El valor numérico aparece como parte de un rango ("1.400-1.500 LM", "1400~1500") o de una lista con
 * barra ("2.050 / 2.100 LM", "3000/4000/6500K") en este texto? Un código de modelo ("EFLG2-20W") no cuenta.
 */
export function enRangoOLista(clave: ClaveAtributo, n: number, texto: string): boolean {
  const num = altNumero(n)
  const ip = clave === "ip" ? "(?:IP\\s?-?)?" : ""
  const u = "(?:\\s?([A-Z°º²%]{1,6}))?"
  const sep = "\\s?[-~/]\\s?"
  const otro = "\\d+(?:[.,]\\d+)*"
  // "50W / 2A" son dos magnitudes distintas, no una lista: sólo cuenta si las unidades coinciden o falta alguna.
  const misma = (m: RegExpExecArray | null) => !!m && !(m[1] && m[2] && m[1] !== m[2])
  const delante = new RegExp(`(?<![0-9.,])${ip}0?${num}(?![0-9])${u}${sep}${ip}${otro}${u}`, "g")
  const detras = new RegExp(`(?<![A-Z0-9])${ip}${otro}${u}${sep}${ip}0?${num}(?![0-9])${u}`, "g")
  for (const re of [delante, detras]) for (const m of texto.matchAll(re)) if (misma(m as unknown as RegExpExecArray)) return true
  return false
}

/** Sinónimos que sólo valen al leer el PDF: "de superficie" / "superficie" = montaje "aplicar". */
const sinonimosDePdf = (clave: ClaveAtributo, t: string): string =>
  clave === "montaje" ? t.replace(/(?<![A-Z0-9])(?:DE )?SUPERFICIE(?![A-Z0-9])/g, "APLICAR") : t

/** "Dimerizable: Sí" / "Dimerizable | No" (rótulo y valor en la misma celda o línea) o, si no, la lectura del nombre. */
function dimerizableDeCelda(citaNorm: string): "si" | "no" | null {
  const campo = /(?<![A-Z])DIM{1,2}(?:ER(?:IZ)?|E)?ABLE(?![A-Z])\W{0,3}(SI|YES|NO|NOT)(?![A-Z])/.exec(citaNorm)
  if (campo) return campo[1] === "NO" || campo[1] === "NOT" ? "no" : "si"
  // El rótulo solo ("Dimerizable" | "Función dimerizable") no dice nada: el valor está en la celda de al lado.
  if (/^(?:(?:FUNCION|CARACTERISTICA)\W*)?DIM{1,2}(?:ER(?:IZ)?|E)?ABLES?\W*$/.test(citaNorm.trim())) return null
  return dimerizableDeTexto(citaNorm)
}

function evidenciaTexto(clave: ClaveAtributo, a: AtributoExtraido, citaCruda: string): EvidenciaValor {
  const cita = sinonimosDePdf(clave, citaCruda)
  const v = a.valorTexto ?? ""
  switch (clave) {
    case "tono": {
      // Tipo de luz: blanca (cálida/neutra/fría), de color (roja/rojo, amarilla/amarillo…) o RGB/RGBW.
      const palabra = (src: string) => new RegExp(`(?<![A-Z0-9])(?:${src})(?![A-Z0-9])`)
      const sin: Record<string, RegExp> = {
        calido: /CALID[OA]|WARM/,
        neutro: /NEUTR[OA]|NEUTRAL/,
        frio: /FRI[OA]|COOL|DAYLIGHT|LUZ DE DIA/,
        cct: /CCT|\d{4} ?°? ?K? ?\/ ?\d{4} ?°? ?K/,
        rojo: palabra("ROJ[OA]S?|RED"),
        verde: palabra("VERDES?|GREEN"),
        azul: palabra("AZUL(?:ES)?|BLUE"),
        amarillo: palabra("AMARILL[OA]S?|YELLOW"),
        naranja: palabra("NARANJAS?|ORANGE"),
        ambar: palabra("[AÁ]MBAR(?:ES)?|AMBER"),
        violeta: palabra("VIOLETAS?|PURPLE"),
        rosa: palabra("ROSAS?|ROSAD[OA]S?|PINK"),
        rgb: palabra("RGB"),
        rgbw: palabra("RGBW"),
      }
      return sin[v]?.test(cita) ? "ok" : "valor_no_en_texto"
    }
    case "zocalo": {
      const re = new RegExp(`(?<![A-Z0-9])${[...normalizarCita(v)].map(escapar).join("[ -]?")}(?![A-Z0-9])`)
      return re.test(cita) ? "ok" : "valor_no_en_texto"
    }
    case "color":
    case "montaje": {
      // Misma lectura que el nombre: sinónimos del vocabulario, y "LUZ BLANCA" no es color.
      const hallado = extraerAtributosDeNombre(cita).find((x) => x.clave === clave)
      return hallado?.valorTexto === v ? "ok" : "valor_no_en_texto"
    }
    case "dimerizable": {
      // "Dimerizable: Sí" / "Dimmable" = sí; "No dimerizable" / "Dimerizable: No" = no. Una fila de otro producto ("para lámparas
      // dimerizables") no cuenta: es la lectura del nombre, con la misma negación y la misma exclusión.
      return dimerizableDeCelda(cita) === v ? "ok" : "valor_no_en_texto"
    }
    case "curva": {
      const hallado = extraerAtributosDeNombre(cita).find((x) => x.clave === "curva")
      if (hallado?.valorTexto === v) return "ok"
      return new RegExp(`CURVA\\W{0,3}${v.toUpperCase()}(?![A-Z])`).test(cita) ? "ok" : "valor_no_en_texto"
    }
    case "medidas_mm": {
      const dims = cita.matchAll(/(\d+(?:[.,]\d+)?(?:\s?X\s?\d+(?:[.,]\d+)?){1,2})\s?(MM|CM)?(?![A-Z0-9])/g)
      for (const m of dims) if (medidasValidas(`${m[1]}${m[2] ? ` ${m[2]}` : ""}`.toLowerCase()) === v) return "ok"
      return "valor_no_en_texto"
    }
    default:
      return "valor_no_en_texto"
  }
}

export function valorEnCita(a: AtributoExtraido, citaNorm: string): EvidenciaValor {
  return DEFINICION_ATRIBUTOS[a.clave].tipo === "num" ? evidenciaNumerica(a.clave, a, citaNorm) : evidenciaTexto(a.clave, a, citaNorm)
}

// ───────────────────────── documento posicional ─────────────────────────

/** Un fragmento de texto del PDF (ya normalizado) con su posición. `rotulo` = la primera celda de su línea (el rótulo de la fila: "IP", "Potencia"). */
interface Celda {
  norm: string
  x: number
  y: number
  w: number
  h: number
  cx: number
  pag: number
  linea: number
  rotulo: Celda | null
}

interface Doc {
  celdas: Celda[]
  lineas: Celda[][]
  paginas: number
}

/** "90 lm/W" (eficiencia) no es flujo ni potencia: se borra antes de leer valores. */
const limpiar = (s: string) => s.replace(/\d+(?:[.,]\d+)?\s?LM\s?\/\s?W(?:ATTS?)?/g, " ")

const docs = new WeakMap<ItemTexto[][], Doc>()

function construirDoc(paginas: ItemTexto[][]): Doc {
  const hit = docs.get(paginas)
  if (hit) return hit
  const celdas: Celda[] = []
  const lineas: Celda[][] = []
  paginas.forEach((items, pag) => {
    for (const ln of agruparLineas(items)) {
      const cs: Celda[] = []
      for (const it of ln) {
        const norm = limpiar(normalizarCita(it.str))
        if (!tieneAlfanum(norm)) continue
        cs.push({ norm, x: it.x, y: it.y, w: it.w, h: it.h, cx: it.x + it.w / 2, pag, linea: lineas.length, rotulo: cs[0] ?? null })
      }
      if (cs.length === 0) continue
      lineas.push(cs)
      celdas.push(...cs)
    }
  })
  const doc = { celdas, lineas, paginas: paginas.length }
  docs.set(paginas, doc)
  return doc
}

/** Textos donde se busca un valor en una celda: sola y con el rótulo de su línea ("IP" + "20"). */
const textosDe = (c: Celda) => (c.rotulo ? [c.norm, `${c.rotulo.norm} ${c.norm}`] : [c.norm])

interface Candidato {
  celda: Celda | null
  pag: number
  y: number
  texto: string
}

/** "Máx", "máximo/a", "maximum", "hasta": un tope admitido (carga de un riel, de un controlador), no el valor del producto. */
const RE_MAXIMO = /(?<![A-Z0-9])(?:MAX|MAXIM[OA]S?|MAXIMUM|HASTA)(?![A-Z0-9])/

/**
 * ¿El valor es un máximo? Mira la propia celda, su rótulo de fila, la celda pegada antes y después en la
 * misma línea ("Potencia máxima de lámpara" | "60W", "20W" | "Máx.") y el rótulo de su columna (arriba).
 */
function esValorMaximo(cand: Candidato, doc: Doc): boolean {
  if (RE_MAXIMO.test(cand.texto)) return true
  const c = cand.celda
  if (!c) return false
  if (RE_MAXIMO.test(c.norm) || (c.rotulo && RE_MAXIMO.test(c.rotulo.norm))) return true
  const ln = doc.lineas[c.linea]
  const i = ln.indexOf(c)
  if (i > 0 && RE_MAXIMO.test(ln[i - 1].norm)) return true
  if (i >= 0 && i < ln.length - 1 && ln[i + 1].norm.length <= 14 && RE_MAXIMO.test(ln[i + 1].norm)) return true
  for (let k = c.linea - 1; k >= 0 && c.linea - k <= 6; k--) {
    if (doc.lineas[k][0].pag !== c.pag) break
    for (const x of doc.lineas[k]) {
      if (x.norm.length >= 40 || x.x > c.x + c.w || c.x > x.x + x.w) continue
      if (RE_MAXIMO.test(x.norm)) return true
    }
  }
  return false
}

/** Tonos que son un color (rojo, verde…): sólo valen bajo un rótulo de luz. RGB/RGBW no son color de producto. */
const TONOS_COLOR_DE_LUZ = new Set(["rojo", "verde", "azul", "amarillo", "naranja", "ambar", "violeta", "rosa"])
const RE_ROTULO_DE_LUZ = /(?<![A-Z0-9])(?:LUZ|TONO|LIGHT)(?![A-Z0-9])/

/** ¿La celda (o su rótulo de fila/columna) habla de la luz ("Tipo de luz", "Color de luz", "Tono")? */
const bajoRotuloDeLuz = (c: { celda: Celda | null; texto: string }): boolean =>
  RE_ROTULO_DE_LUZ.test(c.texto) || (!!c.celda?.rotulo && RE_ROTULO_DE_LUZ.test(c.celda.rotulo.norm))

/** Una celda que es sólo un valor ("80", ">80", "0,9", "25.000 HS", "9W"): no sirve de rótulo. */
const RE_CELDA_VALOR = /^[>≥=~ ]{0,3}\d[\d.,]*\s?[A-Z]{0,5}$/

/**
 * Encabezado de la columna de una celda: la primera celda con texto (no un valor) por encima, en la misma
 * página y superpuesta en `x`. Sube hasta 60 líneas (una tabla de catálogo puede tener muchas filas).
 */
function encabezadoDeColumna(c: Celda, doc: Doc): Celda | null {
  for (let i = c.linea - 1; i >= 0 && c.linea - i <= 60; i--) {
    if (doc.lineas[i][0].pag !== c.pag) break
    const h = doc.lineas[i].find((x) => x.norm.length < 40 && x.x <= c.x + c.w && c.x <= x.x + x.w && !RE_CELDA_VALOR.test(x.norm))
    if (h) return h
  }
  return null
}

/** Unidad opcional de una celda "pelada" bajo el encabezado de su columna (claves de iluminación, 0079). */
const UNIDAD_PELADA: Partial<Record<ClaveAtributo, string>> = {
  irc: "",
  factor_potencia: "",
  vida_util_h: "(?:\\s?(?:H|HS|HRS|HORAS?|HOURS?))?",
  equivalencia_w: "(?:\\s?(?:W|WATTS?))?",
}

/** IRC, FP, vida útil y equivalencia en una tabla: la celda es sólo el número y el rótulo está en el encabezado de la columna. */
function candidatosPorEncabezado(a: AtributoExtraido, doc: Doc): Candidato[] {
  const rotulo = ROTULO_COLUMNA[a.clave]
  const unidad = UNIDAD_PELADA[a.clave]
  if (!rotulo || unidad == null || a.valorNum == null) return []
  const pelado = new RegExp(`^[>≥=~ ]{0,3}${altNumero(a.valorNum)}${unidad}$`)
  const out: Candidato[] = []
  for (const c of doc.celdas) {
    if (!pelado.test(c.norm)) continue
    const h = encabezadoDeColumna(c, doc)
    if (h && rotulo.test(h.norm)) out.push({ celda: c, pag: c.pag, y: c.y, texto: `${h.norm} ${c.norm}` })
  }
  return out
}

/** Dónde aparece el valor: celdas (con rótulo o encabezado de columna) y, si ninguna lo tiene entero, líneas completas. */
function candidatos(a: AtributoExtraido, doc: Doc): Candidato[] {
  const out: Candidato[] = []
  for (const c of doc.celdas) {
    // Con rótulo ("IP" + "20") sólo vale si el valor NO viene ya del rótulo.
    const texto = textosDe(c).find((t) => valorEnCita(a, t) === "ok" && !(c.rotulo && t !== c.norm && valorEnCita(a, c.rotulo.norm) === "ok"))
    if (texto) out.push({ celda: c, pag: c.pag, y: c.y, texto })
  }
  const vistos = new Set(out.map((c) => c.celda))
  out.push(...candidatosPorEncabezado(a, doc).filter((c) => !vistos.has(c.celda)))
  if (out.length) return out
  for (const ln of doc.lineas) {
    const texto = ln.map((c) => c.norm).join(" ")
    if (valorEnCita(a, texto) === "ok") out.push({ celda: null, pag: ln[0].pag, y: ln[0].y, texto })
  }
  return out
}

// ───────────────────────── montaje, tono en accesorios y ángulo de luz ─────────────────────────

const RE_ROTULO_INSTALACION = /^(?:TIPO DE )?(?:INSTALACION|MONTAJE|APLICACION)(?![A-Z0-9])/
/** Frases que nombran "embutir" sin ser el montaje del producto (otro campo, o un accesorio). */
const RE_EMBUTIR_AJENO = /CORTE (?:DE )?EMBUTID[OA]|COMPATIBLE CON|PARA EMBUTIR/
const RE_EMBUTIR_AJENO_EN_ROTULO = /CORTE (?:DE )?EMBUTID[OA]|COMPATIBLE CON/

/**
 * Celdas del valor de los rótulos de instalación/montaje ("Tipo de instalación", "Instalación",
 * "Montaje", "Aplicación"): la propia celda, las siguientes de su línea y, si el rótulo está solo, la
 * celda de abajo alineada (tabla transpuesta). `null` si el PDF no tiene ningún rótulo de ese tipo.
 */
function celdasDeInstalacion(doc: Doc): Set<Celda> | null {
  let out: Set<Celda> | null = null
  for (const c of doc.celdas) {
    if (c.norm.length >= 60 || !RE_ROTULO_INSTALACION.test(c.norm)) continue
    out ??= new Set<Celda>()
    out.add(c)
    const ln = doc.lineas[c.linea]
    const despues = ln.slice(ln.indexOf(c) + 1)
    for (const d of despues) out.add(d)
    const sigue = doc.lineas[c.linea + 1]
    if (despues.length === 0 && sigue && sigue[0].pag === c.pag) {
      for (const d of sigue) if (d.x <= c.x + c.w && c.x <= d.x + d.w) out.add(d)
    }
  }
  return out
}

const RE_ACCESORIO = /(?<![A-Z])(?:CONECTORE?S?|CONTROLADORA?S?|CONTROL REMOTO|CABLES?|FUENTES?|AMPLIFICADORE?S?|EMPALMES?|CLIPS?|PERFILES?|PERFIL|DIFUSORE?S?)(?![A-Z])/

const RE_ANGULO_DE_LUZ = /APERTURA|(?<![A-Z])HAZ(?![A-Z])|ANGULO|BEAM/
const RE_ANGULO_MECANICO = /GIRO|ROTACION|INCLINACION|ORIENTABLE|BASCULANTE/

/**
 * ¿El rótulo del ángulo es de la luz? Se mira la propia celda, las anteriores de su línea (de derecha a
 * izquierda) y el encabezado de su columna: decide el primer texto que habla de ángulo/apertura/haz o
 * de giro/inclinación. Sin ninguno, no es evidencia de ángulo de luz.
 */
function esAnguloDeLuz(cand: Candidato, doc: Doc): boolean {
  const decide = (t: string): boolean | null =>
    RE_ANGULO_MECANICO.test(t) ? false : RE_ANGULO_DE_LUZ.test(t) ? true : null
  if (!cand.celda) return decide(cand.texto) ?? false
  const c = cand.celda
  const ln = doc.lineas[c.linea]
  const propio = decide(c.norm)
  if (propio != null) return propio
  for (let i = ln.indexOf(c) - 1; i >= 0; i--) {
    const d = decide(ln[i].norm)
    if (d != null) return d
  }
  for (let i = c.linea - 1; i >= 0 && c.linea - i <= 6; i--) {
    if (doc.lineas[i][0].pag !== c.pag) break
    for (const x of doc.lineas[i]) {
      if (x.norm.length >= 40 || x.x > c.x + c.w || c.x > x.x + x.w) continue
      const d = decide(x.norm)
      if (d != null) return d
    }
  }
  return false
}

/** Rótulo de potencia real ("Potencia", "Consumo", "W" solo de encabezado): decide que NO es la equivalente. */
const RE_ROTULO_POTENCIA = /POTENCIA|CONSUMO|POWER|(?<![A-Z0-9])WATTS?(?![A-Z])|^W$/

/**
 * ¿La potencia leída es la EQUIVALENTE de una lámpara ("Equivale a 60W", columna "Equivalencia")? Mira la frase
 * dentro del texto del candidato y, si no, el rótulo: las celdas de texto anteriores de su línea (de derecha a
 * izquierda; los valores de otras columnas no cuentan) y el encabezado de su columna. La celda propia no decide
 * por sí sola: "9W equivale a 60W" tiene la potencia real (9) y la equivalente (60).
 */
function esPotenciaEquivalente(cand: Candidato, doc: Doc, n: number): boolean {
  if (fraseEquivalencia(altNumero(n)).test(cand.texto)) return true
  return !!cand.celda && bajoRotuloDeEquivalencia(cand.celda, doc)
}

/** ¿El rótulo de la celda (texto anterior de su línea o encabezado de su columna) es de equivalencia y no de potencia? */
function bajoRotuloDeEquivalencia(c: Celda, doc: Doc): boolean {
  const equivalencia = ROTULO_COLUMNA.equivalencia_w!
  const decide = (t: string): boolean | null => (equivalencia.test(t) ? true : RE_ROTULO_POTENCIA.test(t) ? false : null)
  const ln = doc.lineas[c.linea]
  for (let i = ln.indexOf(c) - 1; i >= 0; i--) {
    if (RE_CELDA_VALOR.test(ln[i].norm)) continue
    const d = decide(ln[i].norm)
    if (d != null) return d
  }
  const h = encabezadoDeColumna(c, doc)
  return h ? (decide(h.norm) ?? false) : false
}

// ───────────────────────── color de la luz ─────────────────────────

const RE_LUZ = /(?<![A-Z])(LUZ|LIGHT)(?![A-Z])/
const RE_CUERPO = /CARCASA|CUERPO|TERMINACION|ACABADO/
const RE_FUENTE_DE_COLOR = /(?<![A-Z])(RGB|RGBW|TIRA|CINTA|LAMPARA|LAMPARAS|LAMP|STRIP)(?![A-Z])/

/**
 * ¿El color leído es el de la LUZ y no el del producto? Ante la duda, sí. Mira el rótulo del valor:
 * las celdas anteriores de su línea, lo que precede al término dentro de su celda y el encabezado de su
 * columna (la celda corta más cercana por encima que se superpone en `x`).
 */
function esColorDeLuz(cand: Candidato, doc: Doc, nombre: string): boolean {
  let previo = ""
  let propio = cand.texto
  let encabezado = ""
  if (cand.celda) {
    const ln = doc.lineas[cand.celda.linea]
    previo = ln.slice(0, ln.indexOf(cand.celda)).map((c) => c.norm).join(" ")
    propio = cand.celda.norm
    const c = cand.celda
    for (let i = c.linea - 1; i >= 0 && !encabezado; i--) {
      const h = doc.lineas[i].find((x) => x.pag === c.pag && x.norm.length < 40 && x.x <= c.x + c.w && c.x <= x.x + x.w)
      if (doc.lineas[i][0].pag !== c.pag) break
      if (h) encabezado = h.norm
    }
  }
  // Dentro de la celda, lo que va antes del primer término de color es parte del rótulo.
  const palabras = propio.split(" ")
  const k = palabras.findIndex((w) => terminosEn("color", w).length > 0)
  const rotuloPropio = (k < 0 ? palabras : palabras.slice(0, k)).join(" ")
  const rotulo = `${previo} ${rotuloPropio}`.replace(/[:.]/g, " ").replace(/\s+/g, " ").trim()
  if (RE_LUZ.test(rotulo) || RE_LUZ.test(encabezado)) return true
  if (!RE_FUENTE_DE_COLOR.test(normalizarCita(nombre))) return false
  const etiqueta = rotulo || encabezado.replace(/[:.]/g, " ").trim()
  return !(RE_CUERPO.test(etiqueta) || etiqueta === "COLOR")
}

// ───────────────────────── magnitudes: ¿hay más de un valor? ─────────────────────────

const RE_NUM = "\\d+(?:[.,]\\d+)*"

/** "1.100" de lúmenes es mil cien; en el resto de las magnitudes la coma/punto es decimal. */
function aNumero(t: string, miles: boolean): number {
  return miles && /^\d{1,3}(?:[.,]\d{3})+$/.test(t) ? Number(t.replace(/[.,]/g, "")) : Number(t.replace(",", "."))
}

/** Valores (canónicos, como string) de la magnitud de `clave` que aparecen en un texto normalizado. */
export function terminosEn(clave: ClaveAtributo, texto: string): string[] {
  if (clave === "ip") return [...texto.matchAll(/(?<![A-Z])IP\s?-?(\d{2})(?![0-9])/g)].map((m) => String(Number(m[1])))
  if (clave === "medidas_mm") {
    const out: string[] = []
    for (const m of texto.matchAll(/(\d+(?:[.,]\d+)?(?:\s?X\s?\d+(?:[.,]\d+)?){1,2})\s?(MM|CM)?(?![A-Z0-9])/g)) {
      const v = medidasValidas(`${m[1]}${m[2] ? ` ${m[2]}` : ""}`.toLowerCase())
      if (v) out.push(v)
    }
    return out
  }
  if (clave === "dimerizable") {
    const v = dimerizableDeCelda(texto)
    return v ? [v] : []
  }
  if (DEFINICION_ATRIBUTOS[clave].tipo === "texto") {
    const v = extraerAtributosDeNombre(sinonimosDePdf(clave, texto)).find((x) => x.clave === clave)?.valorTexto
    return v ? [v.toLowerCase()] : []
  }
  // Iluminación (0079): IRC y FP sólo pegados a su rótulo; la equivalencia sólo en su frase.
  const rotulo = ROTULO_PEGADO[clave]
  if (rotulo) return [...texto.matchAll(new RegExp(`${rotulo}${SEP_PEGADO}(${RE_NUM})`, "g"))].map((m) => String(aNumero(m[1], false)))
  if (clave === "equivalencia_w") return [...texto.matchAll(fraseEquivalencia(RE_NUM, "g"))].map((m) => String(aNumero(m[1], false)))
  const ev = EVIDENCIA_NUM[clave]
  if (!ev) return []
  const out: string[] = []
  // La potencia equivalente ("equivale a 60W") no es otra potencia del producto.
  let resto = clave === "potencia_w" ? texto.replace(fraseEquivalencia(RE_NUM, "g"), " ") : texto
  if (clave === "tension_v") {
    const rango = new RegExp(`(?<![0-9.,])(\\d+)\\s?([-/])\\s?(\\d+)${ev.unidad}`, "g")
    resto = resto.replace(rango, (_m, a: string, sep: string, b: string) => {
      const [x, y] = [Number(a), Number(b)]
      out.push(sep === "/" ? `${x}/${y}` : `${Math.min(x, y)}-${Math.max(x, y)}`)
      return " "
    })
  }
  if (clave === "polos") {
    for (const [pal, v] of Object.entries(POLOS_PALABRA)) if (new RegExp(`(?<![A-Z])${pal}`).test(resto)) out.push(String(v))
  }
  // Una temperatura de operación ("-20° +40°", "45°C") no es un ángulo.
  if (clave === "angulo_grados") resto = resto.replace(/[-+]\s?\d+(?:[.,]\d+)?\s?[°º]\s?C?|\d+(?:[.,]\d+)?\s?[°º]\s?C(?![A-Z])/g, " ")
  const rango = DEFINICION_ATRIBUTOS[clave].rango
  for (const m of resto.matchAll(new RegExp(`(?<![0-9.,])(${RE_NUM})${ev.unidad}`, "g"))) {
    const v = aNumero(m[1], clave === "flujo_lm" || clave === "vida_util_h")
    // Fuera del rango válido de la clave no es un valor posible de esa magnitud ("Anti-High-Volt 1500V" no es otra tensión).
    if (!rango || (v >= rango[0] && v <= rango[1])) out.push(String(v))
  }
  return out
}

function canonico(a: AtributoExtraido): string {
  if (a.clave === "tension_v" && a.valorTexto) return a.valorTexto
  if (a.valorTexto) return a.valorTexto.toLowerCase()
  return String(a.valorNum)
}

// ───────────────────────── la fila: línea o columna ─────────────────────────

/** Forma de un identificador: letras → A, dígitos → 9 ("EFLG2-20W" → "A9-9A"). */
const forma = (s: string) => s.replace(/[A-Z]+/g, "A").replace(/[0-9]+/g, "9")
/** ¿Dos celdas son identificadores "del mismo tipo"? Misma forma y largo parecido ("3537" y "3520", no "3537" y "20"). */
const mismoTipo = (a: Celda, b: Celda) => forma(a.norm) === forma(b.norm) && Math.abs(a.norm.length - b.norm.length) <= 1

const tolY = (a: Celda, b: Celda) => Math.max(2.5, 0.5 * Math.max(a.h, b.h))

interface ContextoFila {
  modo: "fila" | "columna"
  celdas: Celda[]
}

/**
 * Celdas que pertenecen a la fila/variante identificada por `fila`.
 * - Tabla transpuesta (hay otros identificadores de la MISMA forma en su línea: los modelos son
 *   encabezados de columna): la columna = celdas cuyo encabezado más cercano por `x` es `fila`.
 * - Tabla normal: la línea (misma `y`).
 */
function contextoDeFila(doc: Doc, fila: Celda): ContextoFila {
  const linea = doc.lineas[fila.linea]
  const hermanos = linea.filter((c) => c !== fila && mismoTipo(c, fila))
  if (hermanos.length === 0) {
    const enLinea = doc.celdas.filter((c) => c.pag === fila.pag && Math.abs(c.y - fila.y) <= tolY(c, fila))
    // Tabla transpuesta de UNA sola columna (el identificador no tiene hermanos en su línea): los valores
    // están debajo. Sólo si en esa vertical no hay otros identificadores de la misma forma (si los hay,
    // es la columna de ids de una tabla normal y lo de abajo son otras filas).
    const alineada = (c: Celda) => c.pag === fila.pag && c.linea !== fila.linea && Math.abs(c.cx - fila.cx) <= Math.max(0.75 * fila.w, 10)
    const debajo = doc.celdas.filter(alineada)
    if (debajo.length > 0 && !debajo.some((c) => mismoTipo(c, fila))) return { modo: "columna", celdas: [...enLinea, ...debajo] }
    return { modo: "fila", celdas: enLinea }
  }
  const cabeceras = [fila, ...hermanos].sort((a, b) => a.cx - b.cx)
  const saltos = cabeceras
    .slice(1)
    .map((c, i) => c.cx - cabeceras[i].cx)
    .sort((a, b) => a - b)
  const salto = saltos[Math.floor(saltos.length / 2)]
  const tope = Math.max(0.6 * salto, fila.w)
  const celdas = doc.celdas.filter((c) => {
    if (c.pag !== fila.pag) return false
    if (c === fila) return true
    if (c.linea === fila.linea) return false
    const cerca = cabeceras.reduce((m, h) => (Math.abs(h.cx - c.cx) < Math.abs(m.cx - c.cx) ? h : m), cabeceras[0])
    return cerca === fila && Math.abs(c.cx - fila.cx) <= tope
  })
  return { modo: "columna", celdas }
}

/** Celdas donde figura el identificador de la fila (con un separador opcional entre caracteres). */
function ocurrenciasDeFila(filaNorm: string, doc: Doc): Celda[] {
  const re = new RegExp(`(?<![A-Z0-9])${[...filaNorm.replace(/\s+/g, "")].map(escapar).join("[ .\\-/]?")}(?![A-Z0-9])`)
  const celdas = doc.celdas.filter((c) => re.test(c.norm))
  if (celdas.length || compacto(filaNorm).length < 4) return celdas
  // Partido en varias celdas de la misma línea: se toma la primera de esa línea.
  const cf = compacto(filaNorm)
  return doc.lineas.filter((ln) => compacto(ln.map((c) => c.norm).join("")).includes(cf)).map((ln) => ln[0])
}

/**
 * ¿El nombre del producto desambigua cuál de los valores de la fila/columna es el suyo? Sólo si dice
 * explícitamente temperatura o tono y coincide con el encabezado de la subcolumna del valor. Para la
 * temperatura y el tono mismos, alcanza con que el nombre diga el mismo valor.
 */
function desambiguaElNombre(
  clave: ClaveAtributo,
  valido: AtributoExtraido,
  cand: Candidato,
  celdas: Celda[],
  delNombre: AtributoExtraido[],
): boolean {
  const nombreTemp = delNombre.find((x) => x.clave === "temperatura_k")?.valorNum ?? null
  const nombreTono = delNombre.find((x) => x.clave === "tono")?.valorTexto ?? null
  if (clave === "temperatura_k") return nombreTemp != null && nombreTemp === valido.valorNum
  if (clave === "tono") return nombreTono != null && nombreTono === valido.valorTexto
  if (!cand.celda || (nombreTemp == null && nombreTono == null)) return false
  const cx = cand.celda.cx
  // Encabezados de subcolumna (temperatura o tono) por línea: el más cercano por x; con empate no hay respuesta.
  const porLinea = new Map<number, Celda[]>()
  for (const c of celdas) {
    if (c.linea === cand.celda.linea) continue
    const e = extraerAtributosDeNombre(c.norm)
    if (e.some((x) => x.clave === "temperatura_k" || x.clave === "tono")) porLinea.set(c.linea, [...(porLinea.get(c.linea) ?? []), c])
  }
  let informativo = false
  for (const cs of porLinea.values()) {
    const orden = [...cs].sort((a, b) => Math.abs(a.cx - cx) - Math.abs(b.cx - cx))
    if (orden.length > 1 && Math.abs(Math.abs(orden[0].cx - cx) - Math.abs(orden[1].cx - cx)) < 3) return false
    const e = extraerAtributosDeNombre(orden[0].norm)
    const temp = e.find((x) => x.clave === "temperatura_k")?.valorNum ?? null
    const tono = e.find((x) => x.clave === "tono")?.valorTexto ?? null
    if (temp != null && nombreTemp != null) {
      if (temp !== nombreTemp) return false
      informativo = true
    }
    if (tono != null && nombreTono != null) {
      if (tono !== nombreTono) return false
      informativo = true
    }
  }
  return informativo
}

// ───────────────────────── verificación de una lectura ─────────────────────────

const esClave = (c: string): c is ClaveAtributo => (CLAVES_ATRIBUTO as readonly string[]).includes(c)

function igualesValores(a: AtributoExtraido, b: AtributoExtraido): boolean {
  const numIgual = a.valorNum === b.valorNum || (a.valorNum != null && b.valorNum != null && Math.abs(a.valorNum - b.valorNum) < 1e-9)
  return numIgual && a.valorTexto === b.valorTexto
}

/** Verifica una lectura contra los items del PDF y el nombre/código del producto. Nunca tira. */
export function verificarLectura(lectura: LecturaCruda, ctx: ContextoVerificacion): ResultadoVerificacion {
  const aceptados: Aceptado[] = []
  const descartes: Descarte[] = []
  const descartar = (clave: string, motivo: Motivo, a: { valor: unknown; cita?: unknown }) =>
    descartes.push({ clave, motivo, valor: a.valor, cita: a.cita ?? null })
  const entradas = Object.entries(lectura.atributos ?? {})

  // Regla 5: sin capa de texto no hay evidencia posible.
  if (!ctx.paginas || !tieneTexto(ctx.paginas.map(textoDeItems))) {
    for (const [clave, a] of entradas) descartar(clave, "sin_texto", a ?? { valor: null })
    return { aceptados, descartes }
  }
  const doc = construirDoc(ctx.paginas)
  const textoLineas = doc.lineas.map((l) => l.map((c) => c.norm).join(" ")).join("\n")
  const textoCompacto = compacto(textoLineas)

  const fila = typeof lectura.fila === "string" && tieneAlfanum(normalizarCita(lectura.fila)) ? normalizarCita(lectura.fila) : null
  // Si la fila es el código de Alegra con sufijo de marca, se busca la forma sin sufijo (y sin el
  // prefijo duplicado), con las mismas variantes que el matcher de código.
  const codeNorm = ctx.code ? normalizarCita(ctx.code) : null
  const filaSinSufijo = fila && codeNorm && fila === codeNorm ? fila.replace(/-[A-Z]{2,5}$/, "") : null
  const filaBuscada = filaSinSufijo && filaSinSufijo !== fila && filaSinSufijo.replace(/[^A-Z0-9]/g, "").length >= 3 ? filaSinSufijo : fila
  const formasDeFila = (f: string): string[] => {
    const dup = /^(\d{2,3})\1/.exec(f.replace(/[^A-Z0-9]/g, ""))
    return filaBuscada === fila || !dup ? [f] : [f, f.replace(/[^A-Z0-9]/g, "").slice(dup[1].length)]
  }
  const tokens = tokensDelNombre(ctx.nombre)
  const delNombre = extraerAtributosDeNombre(ctx.nombre)

  // Páginas donde figura el producto: su código de Alegra o todos los tokens número+unidad del nombre.
  let paginasProd: Set<number> | null = null
  const paginasDelProducto = () => {
    if (paginasProd) return paginasProd
    paginasProd = new Set<number>()
    for (let p = 0; p < doc.paginas; p++) {
      const cs = doc.celdas.filter((c) => c.pag === p)
      const porCodigo = !!ctx.code && cs.some((c) => filaCoincideConCodigo(c.norm, ctx.code))
      const porTokens = tokens.length > 0 && tokens.every((t) => cs.some((c) => t.re.test(c.norm)))
      if (porCodigo || porTokens) paginasProd.add(p)
    }
    return paginasProd
  }

  // Cada aparición de la fila: ¿es de este producto? ¿qué celdas le pertenecen?
  const apariciones = filaBuscada
    ? [...new Set(formasDeFila(filaBuscada).flatMap((f) => ocurrenciasDeFila(f, doc)))].map((celda) => {
        const c = contextoDeFila(doc, celda)
        const porCodigo = filaCoincideConCodigo(filaBuscada, ctx.code)
        const porTokens = tokens.length > 0 && tokens.every((t) => c.celdas.some((x) => t.re.test(x.norm)))
        return { celda, ...c, esDelProducto: porCodigo || porTokens }
      })
    : []

  for (const [clave, bruto] of entradas) {
    const entrada = bruto && typeof bruto === "object" ? bruto : { valor: null }
    if (!esClave(clave)) {
      descartar(clave, "clave_desconocida", entrada)
      continue
    }
    // Regla 6: rango y vocabulario.
    const valido = normalizarAtributos({ [clave]: entrada.valor }).find((x) => x.clave === clave)
    if (!valido) {
      descartar(clave, "valor_invalido", entrada)
      continue
    }
    // 1. El valor está en el PDF.
    let cands = candidatos(valido, doc)
    if (cands.length === 0) {
      const hayNumero = valido.valorNum != null && doc.celdas.some((c) => numerosDe(c.norm).has(valido.valorNum!))
      descartar(clave, hayNumero ? "unidad_no_en_texto" : "valor_no_en_texto", entrada)
      continue
    }
    // 1-bis. Un color como tipo de luz exige un rótulo de luz: "Color: Verde" o "Carcasa: Roja" es el producto.
    if (clave === "tono" && TONOS_COLOR_DE_LUZ.has(valido.valorTexto ?? "")) {
      cands = cands.filter(bajoRotuloDeLuz)
      if (cands.length === 0) {
        descartar(clave, "tono_sin_rotulo_de_luz", entrada)
        continue
      }
    }
    // 1-ter. RGB/RGBW es del producto que emite la luz, no de un accesorio (conector, controladora…).
    if (clave === "tono" && (valido.valorTexto === "rgb" || valido.valorTexto === "rgbw") && RE_ACCESORIO.test(normalizarCita(ctx.nombre))) {
      descartar(clave, "tono_en_accesorio", entrada)
      continue
    }
    // 1-quater. El montaje sale del rótulo de instalación, no de "corte embutido" ni de accesorios.
    if (clave === "montaje") {
      const instalacion = celdasDeInstalacion(doc)
      cands = instalacion
        ? cands.filter((c) =>
            c.celda ? instalacion.has(c.celda) && !RE_EMBUTIR_AJENO_EN_ROTULO.test(c.texto) : RE_ROTULO_INSTALACION.test(c.texto) && !RE_EMBUTIR_AJENO_EN_ROTULO.test(c.texto),
          )
        : cands.filter((c) => !RE_EMBUTIR_AJENO.test(c.texto) && !(c.celda && RE_EMBUTIR_AJENO.test(c.celda.norm)))
      if (cands.length === 0) {
        descartar(clave, "montaje_fuera_de_rotulo", entrada)
        continue
      }
    }
    // 1-quinquies. Un ángulo es el de la luz (apertura, haz), no el de giro ni de inclinación.
    if (clave === "angulo_grados") {
      cands = cands.filter((c) => esAnguloDeLuz(c, doc))
      if (cands.length === 0) {
        descartar(clave, "angulo_no_es_de_luz", entrada)
        continue
      }
    }
    // 1-sexies. Una potencia o corriente "máxima" (carga admitida de un riel, controlador, tecla) no es la del producto.
    if (clave === "potencia_w" || clave === "corriente_a") {
      const propios = cands.filter((c) => !esValorMaximo(c, doc))
      if (propios.length === 0) {
        descartar(clave, "valor_maximo", entrada)
        continue
      }
      cands = propios
    }
    // 1-septies. La potencia "equivalente" de una lámpara ("equivale a 60W", columna "Equivalencia") no es su potencia (0079).
    if (clave === "potencia_w" && valido.valorNum != null) {
      const reales = cands.filter((c) => !esPotenciaEquivalente(c, doc, valido.valorNum!))
      if (reales.length === 0) {
        descartar(clave, "potencia_equivalente", entrada)
        continue
      }
      cands = reales
    }
    // 1a. Potencia, corriente y flujo "por metro" no son el valor del producto.
    if (valido.valorNum != null && cands.every((c) => esPorMetro(clave, valido.valorNum!, c.texto))) {
      descartar(clave, "valor_por_metro", entrada)
      continue
    }
    // 1b. Un número que es parte de un rango o de una lista ("200-240V", "3000/4000K") no es el valor.
    if (DEFINICION_ATRIBUTOS[clave].tipo === "num" && valido.valorNum != null) {
      const esRangoTension = clave === "tension_v" && !!valido.valorTexto && /[-/]/.test(valido.valorTexto)
      if (!esRangoTension) {
        const sueltos = cands.filter((c) => !enRangoOLista(clave, valido.valorNum!, c.texto))
        if (sueltos.length === 0) {
          descartar(clave, clave === "tension_v" ? "tension_parcial" : "valor_en_rango_o_lista", entrada)
          continue
        }
        cands = sueltos
      }
    }
    // 2. ¿Es el único valor de esa magnitud en el PDF?
    const esVocabulario = DEFINICION_ATRIBUTOS[clave].tipo === "texto" && clave !== "medidas_mm"
    // Para la potencia, una celda bajo el rótulo de equivalencia no es otra potencia del producto (0079).
    const cuenta = (c: Celda) => clave !== "potencia_w" || !bajoRotuloDeEquivalencia(c, doc)
    const terminos = new Set(doc.celdas.filter(cuenta).flatMap((c) => textosDe(c).flatMap((t) => terminosEn(clave, t))))
    const unico = terminos.size === 0 || (terminos.size === 1 && terminos.has(canonico(valido)))
    let regla: ReglaAceptacion
    let cand: Candidato = cands[0]
    // El vocabulario sólo vale por único término en la ficha de UN producto; en un catálogo compartido
    // tiene que estar en la fila/columna del producto.
    if (unico && ctx.unicoProducto) {
      regla = esVocabulario ? "vocabulario" : "unico"
      // Con varias páginas, el valor único tiene que estar en una página donde figura el producto.
      if (!esVocabulario && doc.paginas > 1) {
        const ubicado = paginasDelProducto()
        if (ubicado.size === 0) {
          descartar(clave, "producto_no_ubicado", entrada)
          continue
        }
        const enPagina = cands.find((c) => ubicado.has(c.pag))
        if (!enPagina) {
          descartar(clave, "valor_en_otra_pagina", entrada)
          continue
        }
        cand = enPagina
      }
    } else {
      // 3. Hay varios valores: tiene que estar en la fila/columna del producto.
      if (fila == null) {
        descartar(clave, "fila_ausente", entrada)
        continue
      }
      if (apariciones.length === 0) {
        descartar(clave, "fila_no_en_texto", entrada)
        continue
      }
      const delProducto = apariciones.filter((a) => a.esDelProducto)
      if (delProducto.length === 0) {
        descartar(clave, "fila_no_coincide", entrada)
        continue
      }
      let ambiguo = false
      const hallado = (() => {
        for (const ap of delProducto) {
          for (const c of cands) {
            const pertenece = c.celda
              ? ap.celdas.includes(c.celda) || c.celda === ap.celda
              : ap.modo === "fila" && c.pag === ap.celda.pag && Math.abs(c.y - ap.celda.y) <= tolY(ap.celda, ap.celda)
            if (!pertenece) continue
            // Más de un valor de la misma magnitud en la fila/columna (subcolumnas cálido/frío): sólo si el
            // nombre desambigua explícitamente.
            const distintos = new Set(ap.celdas.filter(cuenta).flatMap((x) => textosDe(x).flatMap((t) => terminosEn(clave, t))))
            if (distintos.size > 1 && !desambiguaElNombre(clave, valido, c, ap.celdas, delNombre)) {
              ambiguo = true
              continue
            }
            return c
          }
        }
        return null
      })()
      if (!hallado && ambiguo) {
        descartar(clave, "ambiguo_en_fila", entrada)
        continue
      }
      if (!hallado) {
        descartar(clave, esVocabulario ? "termino_fuera_de_fila" : "valor_fuera_de_fila", entrada)
        continue
      }
      cand = hallado
      regla = "fila"
    }
    // 4. El nombre manda.
    const enNombre = delNombre.find((x) => x.clave === clave)
    if (enNombre && !igualesValores(enNombre, valido)) {
      descartar(clave, "contradice_nombre", entrada)
      continue
    }
    // 4b. El color de la luz no es el color del producto.
    if (clave === "color" && esColorDeLuz(cand, doc, ctx.nombre)) {
      descartar(clave, "color_de_luz", entrada)
      continue
    }
    const cita = typeof entrada.cita === "string" ? entrada.cita : null
    const citaNorm = cita ? normalizarCita(cita) : ""
    aceptados.push({
      clave,
      valorNum: valido.valorNum,
      valorTexto: valido.valorTexto,
      cita,
      regla,
      evidencia: cand.texto,
      pagina: cand.pag + 1,
      citaEnTexto: citaNorm.length >= 3 && (textoLineas.includes(citaNorm) || textoCompacto.includes(compacto(citaNorm))),
    })
  }
  return { aceptados, descartes }
}

/**
 * Una sola respuesta por (producto, clave): si dos lecturas aceptadas dicen cosas distintas se
 * descartan las dos ("conflicto_entre_lecturas"); si dicen lo mismo queda la primera.
 */
export function consolidar<T extends { id: string; clave: ClaveAtributo; valorNum: number | null; valorTexto: string | null }>(
  aceptados: readonly T[],
): { aceptados: T[]; conflictos: T[] } {
  const grupos = new Map<string, T[]>()
  for (const a of aceptados) grupos.set(`${a.id}|${a.clave}`, [...(grupos.get(`${a.id}|${a.clave}`) ?? []), a])
  const ok: T[] = []
  const conflictos: T[] = []
  for (const g of grupos.values()) {
    const primero = { clave: g[0].clave, valorNum: g[0].valorNum, valorTexto: g[0].valorTexto }
    if (g.every((x) => igualesValores({ clave: x.clave, valorNum: x.valorNum, valorTexto: x.valorTexto }, primero))) ok.push(g[0])
    else conflictos.push(...g)
  }
  return { aceptados: ok, conflictos }
}
