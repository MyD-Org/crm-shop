// Búsqueda del Mostrador (puro): parte lo que escribe el vendedor en palabras y arma las
// expresiones que Postgres compara contra el texto normalizado de cada producto (ver repo.ts, que
// normaliza en SQL: minúsculas y sin tildes).

import { normalizarCodigoBarras } from "./barras"

export const MIN_CARACTERES = 2
export const MAX_CARACTERES = 100
export const MAX_PALABRAS = 8

export interface Palabra {
  texto: string
  /** Expresión regular contra el texto normalizado (nombre, descripción, marca, código, atributos). */
  patron: string
  /** Contra el código sin signos. null: la palabra no sirve para buscar en códigos. */
  patronCodigo: string | null
}

export interface Busqueda {
  tokens: Palabra[]
  /** Toda la búsqueda sin signos: código exacto (con o sin sufijo) y código que empieza igual. */
  plano: string
  /** Lo escrito como código de barras normalizado (lector USB de la computadora), o null. */
  barras: string | null
}

/** Minúsculas, sin tildes, superíndices planos y coma decimal como punto. */
export function normalizarTexto(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/([0-9]),(?=[0-9])/g, "$1.")
}

export function codigoPlano(s: string): string {
  return normalizarTexto(s).replace(/[^a-z0-9]/g, "")
}

/** Plural simple de las palabras de 5 letras o más. Como se busca por fragmento, alcanza con recortar. */
export function plural(palabra: string): string {
  if (!/^[a-z]{4,}s$/.test(palabra)) return palabra
  return /[lrndz]es$/.test(palabra) ? palabra.slice(0, -2) : palabra.slice(0, -1)
}

const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

// El texto de la base no se le cambia la coma decimal (sería otra pasada por fila): la expresión
// acepta las dos. Si la palabra empieza con un número, no puede venir pegado a otro ni a un decimal:
// «10w» no trae «110w» y «5» no trae «2,5».
const decimales = (s: string) => s.replace(/([0-9])\\\.(?=[0-9])/g, "$1[.,]")
const BORDE_TEXTO = "(^|[^0-9.,]|(^|[^0-9])[.,])"
const BORDE_CODIGO = "(^|[^0-9])"
const conBorde = (s: string, borde: string) => (/^[0-9]/.test(s) ? borde : "") + decimales(escapar(s))

// Cómo lo pide el cliente → cómo figura en el catálogo. Sólo equivalencias completas del rubro (un
// electricista aceptaría cualquiera de los dos); lo «relacionado» no va. Claves ya sin plural; los
// valores son fragmentos («termomagnet» cubre termomagnético y termomagnética).
const SINONIMOS: Readonly<Record<string, readonly string[]>> = {
  termica: ["termomagnet"],
  termomagnetica: ["termica", "termomagnet"],
  disyuntor: ["diferencial"],
  diferencial: ["disyuntor"],
  foco: ["lampara", "bulbo"],
  lamparita: ["lampara", "bulbo"],
  bombita: ["lampara", "bulbo"],
  bombilla: ["lampara", "bulbo"],
  proyector: ["reflector"],
  enchufe: ["tomacorriente"],
  toma: ["tomacorriente"],
  tecla: ["interruptor"],
  zapatilla: ["prolongador"],
  alargue: ["prolongador"],
  alargador: ["prolongador"],
  canaleta: ["cablecanal"],
  portalampara: ["zocalo"],
  zocalo: ["portalampara"],
  transformador: ["trafo"],
  trafo: ["transformador"],
  mecha: ["broca"],
  broca: ["mecha"],
  pila: ["bateria"],
  tester: ["multimetro"],
}

// «20a» también encuentra «20 A». Con el espacio, la unidad tiene que terminar ahí («20 amarillo» no).
const MEDIDA = /^([0-9]+(?:\.[0-9]+)?)(a|w|v|k|m|ma|ka|mm|mm2|lm|kw|cm)$/

function patronDeTexto(texto: string): string {
  const medida = MEDIDA.exec(texto)
  if (medida) return `${BORDE_TEXTO}${decimales(escapar(medida[1]))}(${medida[2]}| ${medida[2]}($|[^a-z0-9]))`
  const propio = conBorde(texto, BORDE_TEXTO)
  const otros = Object.hasOwn(SINONIMOS, texto) ? SINONIMOS[texto] : []
  return otros.length === 0 ? propio : `(${[propio, ...otros].join("|")})`
}

function palabra(texto: string): Palabra {
  const plano = codigoPlano(texto)
  const sirve = plano.length >= 3 && !/[0-9]\.[0-9]/.test(texto)
  return { texto, patron: patronDeTexto(texto), patronCodigo: sirve ? conBorde(plano, BORDE_CODIGO) : null }
}

/** null: no hay nada que buscar (menos de 2 caracteres útiles). */
export function interpretarBusqueda(q: string): Busqueda | null {
  const entrada = q.trim().slice(0, MAX_CARACTERES)
  const normal = normalizarTexto(entrada)
  const plano = codigoPlano(entrada)
  if (plano.length < MIN_CARACTERES) return null
  const palabras = normal
    .split(/\s+/)
    .map((p) => plural(p.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "")))
    .filter(Boolean)
  return {
    tokens: [...new Set(palabras)].slice(0, MAX_PALABRAS).map(palabra),
    plano,
    barras: normalizarCodigoBarras(entrada)?.codigo ?? null,
  }
}
