// Datos de envío por producto (tabla `catalog_datos_envio`, migración 0107): peso y medidas de la
// UNIDAD DE VENTA EMBALADA, unidad mínima y unidades por caja master. Sirven para calcular el envío
// más adelante; hoy sólo se ven en el admin, nunca en la tienda.
//
// Este módulo es puro (sin DB): el tipo, la lectura de las filas del índice de un proveedor y los
// textos para mostrar.

export type FuenteDatosEnvio = "coresa" | "manual"

/**
 * De dónde sale el peso (columna `peso_origen`, migración 0116): 'declarado' = Peso Venta del
 * proveedor; 'derivado_master' = peso de la caja master ÷ unidades (estimado, con regla de
 * cordura); 'manual' = cargado en la ficha. null ⇔ sin peso.
 */
export type OrigenPeso = "declarado" | "derivado_master" | "manual"

export interface DatosEnvio {
  pesoKg: number | null
  pesoOrigen: OrigenPeso | null
  altoCm: number | null
  anchoCm: number | null
  largoCm: number | null
  unidadMinima: number | null
  unidadesPorCaja: number | null
  fuente: FuenteDatosEnvio
  updatedAt?: string
}

/** Número positivo o null: el proveedor usa 0 y "" para "sin dato". Acepta coma decimal. */
export function numeroPositivo(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) && v > 0 ? v : null
  if (typeof v !== "string") return null
  const t = v.trim().replace(",", ".")
  if (!/^\d+(\.\d+)?$/.test(t)) return null
  const n = Number(t)
  return n > 0 ? n : null
}

function enteroPositivo(v: unknown): number | null {
  const n = numeroPositivo(v)
  return n !== null && Number.isInteger(n) ? n : null
}

/**
 * "a x b x c" (cm) → { alto, ancho, largo } en el orden en que viene. Admite el sufijo "cm" y
 * convierte "mm". Si falta una medida o alguna es 0, devuelve null entero: media caja no sirve
 * para cotizar.
 */
export function parsearMedidas(texto: unknown): { altoCm: number; anchoCm: number; largoCm: number } | null {
  if (typeof texto !== "string") return null
  const m = texto.trim().toLowerCase().match(/^([\d.,]+)\s*x\s*([\d.,]+)\s*x\s*([\d.,]+)\s*(cm|mm)?$/)
  if (!m) return null
  const factor = m[4] === "mm" ? 0.1 : 1
  const dims = [m[1], m[2], m[3]].map(numeroPositivo)
  if (dims.some((d) => d === null)) return null
  const [alto, ancho, largo] = dims.map((d) => Math.round((d as number) * factor * 100) / 100)
  return { altoCm: alto, anchoCm: ancho, largoCm: largo }
}

/** Fila del índice de productos de Coresa (sólo los campos que usamos). */
export interface FilaCoresa {
  SKU?: unknown
  "Medidas Venta (cm)"?: unknown
  "Peso Venta (kg)"?: unknown
  "Peso Caja Master (kg)"?: unknown
  "Unidad Mínima"?: unknown
  "Caja Master"?: unknown
  Marca?: unknown
}

/** Un derivado por encima de esto no es el peso de una unidad de venta (p. ej. 8038 kg). */
export const PESO_DERIVADO_MAX_KG = 30
/**
 * Mínimo que guarda la columna (numeric(10,3)). Un peso menor (declarado o derivado) se lleva a
 * este valor en vez de descartarse: a un ítem chico el transporte le cobra el mínimo igual.
 */
export const PESO_MIN_KG = 0.001
/** Densidad máxima creíble de una caja de venta (kg/dm³); más que eso, el master está mal. */
export const DENSIDAD_MAX_KG_DM3 = 8
/** Declarado y derivado que difieren más que este factor se listan en el reporte (no se corrigen). */
export const RAZON_DIFERENCIA_AVISO = 3

export type MotivoDescartePeso = "mayor_30kg" | "densidad"

export interface PesoCoresa {
  pesoKg: number | null
  pesoOrigen: "declarado" | "derivado_master" | null
  /** Peso master ÷ unidades, calculado aunque se descarte o haya declarado. */
  derivado: number | null
  descarte: MotivoDescartePeso | null
}

const round3 = (n: number) => Math.round(n * 1000) / 1000

/**
 * Peso por unidad de venta de una fila de Coresa:
 * 1. "Peso Venta (kg)" > 0 → ese, 'declarado' (aunque el derivado diga otra cosa).
 * 2. si no, "Peso Caja Master (kg)" ÷ "Caja Master" (entero > 0), redondeado a 3 decimales →
 *    'derivado_master', salvo que sea > 30 kg o, si hay medidas de venta, más denso que
 *    8 kg/dm³: entonces se descarta (peso null) con el motivo.
 * Un peso (declarado o derivado) menor a 0,001 kg se guarda como 0,001.
 */
export function pesoDeCoresa(
  fila: FilaCoresa,
  medidas: { altoCm: number; anchoCm: number; largoCm: number } | null,
): PesoCoresa {
  const declarado = numeroPositivo(fila["Peso Venta (kg)"])
  const master = numeroPositivo(fila["Peso Caja Master (kg)"])
  const unidades = enteroPositivo(fila["Caja Master"])
  const crudo = master !== null && unidades !== null ? master / unidades : null
  // Se informa con 6 decimales si es menor a 1 g, para que el reporte no muestre 0.
  const derivado = crudo === null ? null : crudo < PESO_MIN_KG ? Math.round(crudo * 1e6) / 1e6 : round3(crudo)
  const alMinimo = (n: number) => Math.max(n, PESO_MIN_KG)
  if (declarado !== null) return { pesoKg: round3(alMinimo(declarado)), pesoOrigen: "declarado", derivado, descarte: null }
  if (derivado === null || crudo === null) return { pesoKg: null, pesoOrigen: null, derivado: null, descarte: null }
  const peso = crudo < PESO_MIN_KG ? PESO_MIN_KG : derivado
  let descarte: MotivoDescartePeso | null = null
  if (peso > PESO_DERIVADO_MAX_KG) descarte = "mayor_30kg"
  else if (medidas && peso / ((medidas.altoCm * medidas.anchoCm * medidas.largoCm) / 1000) > DENSIDAD_MAX_KG_DM3)
    descarte = "densidad"
  if (descarte) return { pesoKg: null, pesoOrigen: null, derivado, descarte }
  return { pesoKg: peso, pesoOrigen: "derivado_master", derivado, descarte: null }
}

/**
 * Datos de envío de una fila de Coresa; null si la fila no trae ningún dato útil. Medidas sólo de
 * la caja de venta ("Medidas Venta"), nunca de la master.
 */
export function datosEnvioDeCoresa(fila: FilaCoresa): DatosEnvio | null {
  const medidas = parsearMedidas(fila["Medidas Venta (cm)"])
  const peso = pesoDeCoresa(fila, medidas)
  const datos: DatosEnvio = {
    pesoKg: peso.pesoKg,
    pesoOrigen: peso.pesoOrigen,
    altoCm: medidas?.altoCm ?? null,
    anchoCm: medidas?.anchoCm ?? null,
    largoCm: medidas?.largoCm ?? null,
    unidadMinima: enteroPositivo(fila["Unidad Mínima"]),
    unidadesPorCaja: enteroPositivo(fila["Caja Master"]),
    fuente: "coresa",
  }
  const algo = datos.pesoKg !== null || medidas !== null || datos.unidadMinima !== null || datos.unidadesPorCaja !== null
  return algo ? datos : null
}

/** Sufijos de marca que se agregan al código de Coresa en Alegra (RMS-2M-NEG-MCL → RMS-2M-NEG). */
export const SUFIJOS_MARCA_CORESA = ["-MCL", "-CHINT", "-WDM", "-UNV", "-DCK", "-INT", "-KNG", "-PWS", "-JDV"] as const

/** Código de Alegra → SKU de Coresa (sin el sufijo de marca); null si no lleva sufijo de Coresa. */
export function skuCoresaDeCodigo(code: string | null | undefined): string | null {
  if (!code) return null
  const c = code.trim()
  const sufijo = SUFIJOS_MARCA_CORESA.find((s) => c.toUpperCase().endsWith(s))
  if (!sufijo) return null
  const sku = c.slice(0, c.length - sufijo.length).trim()
  return sku || null
}

/** Clave de cruce tolerante a mayúsculas y espacios repetidos. */
export function normalizarSku(sku: string): string {
  return sku.trim().replace(/\s+/g, " ").toUpperCase()
}

const fmt = (n: number) => n.toLocaleString("es-AR", { maximumFractionDigits: 3 })

/** Textos para la ficha del admin. */
export function textosDatosEnvio(d: DatosEnvio): { etiqueta: string; valor: string }[] {
  const medidas =
    d.altoCm !== null && d.anchoCm !== null && d.largoCm !== null
      ? `${fmt(d.altoCm)} × ${fmt(d.anchoCm)} × ${fmt(d.largoCm)} cm`
      : "Sin dato"
  return [
    {
      etiqueta: "Peso con embalaje",
      valor: d.pesoKg !== null ? `${fmt(d.pesoKg)} kg${d.pesoOrigen === "derivado_master" ? " (estimado)" : ""}` : "Sin dato",
    },
    { etiqueta: "Medidas con embalaje (alto × ancho × largo)", valor: medidas },
    { etiqueta: "Unidad mínima de venta", valor: d.unidadMinima !== null ? String(d.unidadMinima) : "Sin dato" },
    { etiqueta: "Unidades por caja master", valor: d.unidadesPorCaja !== null ? String(d.unidadesPorCaja) : "Sin dato" },
    { etiqueta: "Origen del dato", valor: d.fuente === "coresa" ? "Datos del proveedor (Coresa)" : "Carga manual" },
  ]
}

export interface PlanCargaCoresa {
  cargar: { alegraId: string; code: string; datos: DatosEnvio }[]
  /** Productos con sufijo de Coresa cuyo SKU no está en el índice. */
  sinMatch: string[]
  /** Productos que cruzan pero la fila de Coresa no trae ningún dato de envío. */
  sinDatos: string[]
  /** SKUs que aparecen más de una vez en el índice con datos distintos: no se cargan. */
  ambiguos: string[]
  /** Derivados de la caja master que no pasaron la regla de cordura (el peso queda sin dato). */
  pesosDescartados: { code: string; sku: string; derivado: number; motivo: MotivoDescartePeso }[]
  /** Declarado y derivado que difieren más de 3x: se carga el declarado; sólo se listan. */
  diferencias: { code: string; declarado: number; derivado: number }[]
}

/**
 * Cruza los productos del catálogo (código de Alegra) con el índice de Coresa por SKU (el código sin
 * el sufijo de marca). Puro: el script lo usa para el dry-run y para --aplicar.
 */
export function planearCargaCoresa(
  productos: { alegraId: string; code: string | null }[],
  filas: FilaCoresa[],
): PlanCargaCoresa {
  const porSku = new Map<string, FilaCoresa[]>()
  for (const f of filas) {
    if (typeof f.SKU !== "string" || !f.SKU.trim()) continue
    const k = normalizarSku(f.SKU)
    porSku.set(k, [...(porSku.get(k) ?? []), f])
  }
  const plan: PlanCargaCoresa = { cargar: [], sinMatch: [], sinDatos: [], ambiguos: [], pesosDescartados: [], diferencias: [] }
  for (const p of productos) {
    const sku = skuCoresaDeCodigo(p.code)
    if (!sku || !p.code) continue
    const candidatas = porSku.get(normalizarSku(sku))
    if (!candidatas) {
      plan.sinMatch.push(p.code)
      continue
    }
    const datos = candidatas.map(datosEnvioDeCoresa)
    const distintos = new Set(datos.map((d) => JSON.stringify(d)))
    if (distintos.size > 1) {
      plan.ambiguos.push(p.code)
      continue
    }
    const peso = pesoDeCoresa(candidatas[0], parsearMedidas(candidatas[0]["Medidas Venta (cm)"]))
    if (peso.descarte && peso.derivado !== null)
      plan.pesosDescartados.push({ code: p.code, sku, derivado: peso.derivado, motivo: peso.descarte })
    if (peso.pesoOrigen === "declarado" && peso.pesoKg !== null && peso.derivado !== null) {
      const razon = peso.derivado / peso.pesoKg
      if (razon > RAZON_DIFERENCIA_AVISO || razon < 1 / RAZON_DIFERENCIA_AVISO)
        plan.diferencias.push({ code: p.code, declarado: peso.pesoKg, derivado: peso.derivado })
    }
    if (!datos[0]) {
      plan.sinDatos.push(p.code)
      continue
    }
    plan.cargar.push({ alegraId: p.alegraId, code: p.code, datos: datos[0] })
  }
  return plan
}

/**
 * Diagnóstico para una marca sin sufijo conocido (Ronin): cuántos códigos del catálogo son iguales
 * a un SKU del índice y, para los que son `<SKU>-<algo>`, el histograma de esos sufijos. Sirve para
 * decidir si se agrega un sufijo a SUFIJOS_MARCA_CORESA; no cruza nada.
 */
export function diagnosticoSinSufijo(
  productos: { code: string | null }[],
  skus: string[],
): { exactos: number; porSufijo: Record<string, number> } {
  const set = new Set(skus.map(normalizarSku))
  let exactos = 0
  const porSufijo: Record<string, number> = {}
  for (const { code } of productos) {
    if (!code) continue
    const c = normalizarSku(code)
    if (set.has(c)) {
      exactos++
      continue
    }
    // El prefijo más largo que sea un SKU: los SKUs de Ronin llevan guiones adentro.
    for (let i = c.lastIndexOf("-"); i > 0; i = c.lastIndexOf("-", i - 1)) {
      if (set.has(c.slice(0, i))) {
        const sufijo = c.slice(i)
        porSufijo[sufijo] = (porSufijo[sufijo] ?? 0) + 1
        break
      }
    }
  }
  return { exactos, porSufijo }
}

// ── Carga manual desde la ficha (PUT …/envio) ──────────────────────────────────────────────────

/** Rango de la carga manual. El peso entra en numeric(10,3); los lados, en numeric(8,2). */
export const PESO_MANUAL_MAX_KG = 1000
export const LADO_MANUAL_MIN_CM = 0.1
export const LADO_MANUAL_MAX_CM = 500
export const UNIDADES_MANUAL_MAX = 100000

export type DatosEnvioManual = Omit<DatosEnvio, "fuente" | "pesoOrigen" | "updatedAt">

/** null = vacío (ausente, null o ""); NaN = no es un número. Acepta coma decimal. */
function numeroManual(v: unknown): number | null {
  if (v === undefined || v === null) return null
  if (typeof v === "number") return Number.isFinite(v) ? v : Number.NaN
  if (typeof v !== "string") return Number.NaN
  const t = v.trim().replace(",", ".")
  if (t === "") return null
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : Number.NaN
}

const round2 = (n: number) => Math.round(n * 100) / 100

/**
 * Valida el cuerpo del PUT de la ficha: `{ pesoKg, altoCm, anchoCm, largoCm, unidadMinima,
 * unidadesPorCaja }`, cada uno número, texto numérico (coma decimal) o vacío. Reemplaza la fila
 * entera: lo que no viene queda en null.
 */
export function validarDatosEnvioManual(
  body: unknown,
): { ok: true; datos: DatosEnvioManual } | { ok: false; error: string; campo: string } {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, error: "El cuerpo del pedido no es JSON válido.", campo: "body" }
  }
  const b = body as Record<string, unknown>

  const peso = numeroManual(b.pesoKg)
  if (peso !== null && !(peso >= PESO_MIN_KG && peso <= PESO_MANUAL_MAX_KG)) {
    return { ok: false, error: "Ingrese un peso entre 0,001 y 1000 kg.", campo: "pesoKg" }
  }

  const lados = [numeroManual(b.altoCm), numeroManual(b.anchoCm), numeroManual(b.largoCm)]
  const cargados = lados.filter((l) => l !== null).length
  if (cargados !== 0 && cargados !== 3) {
    return { ok: false, error: "Indique las tres medidas o deje las tres vacías.", campo: "medidas" }
  }
  if (lados.some((l) => l !== null && !(l >= LADO_MANUAL_MIN_CM && l <= LADO_MANUAL_MAX_CM))) {
    return { ok: false, error: "Ingrese medidas entre 0,1 y 500 cm.", campo: "medidas" }
  }

  const enteros: Record<"unidadMinima" | "unidadesPorCaja", number | null> = { unidadMinima: null, unidadesPorCaja: null }
  for (const campo of ["unidadMinima", "unidadesPorCaja"] as const) {
    const n = numeroManual(b[campo])
    if (n !== null && !(Number.isInteger(n) && n >= 1 && n <= UNIDADES_MANUAL_MAX)) {
      return { ok: false, error: "Ingrese un número entero entre 1 y 100000.", campo }
    }
    enteros[campo] = n
  }

  const datos: DatosEnvioManual = {
    pesoKg: peso === null ? null : round3(peso),
    altoCm: lados[0] === null ? null : round2(lados[0]),
    anchoCm: lados[1] === null ? null : round2(lados[1]),
    largoCm: lados[2] === null ? null : round2(lados[2]),
    unidadMinima: enteros.unidadMinima,
    unidadesPorCaja: enteros.unidadesPorCaja,
  }
  if (Object.values(datos).every((v) => v === null)) {
    return { ok: false, error: "Ingrese al menos un dato de envío.", campo: "body" }
  }
  return { ok: true, datos }
}

/**
 * Origen del peso al guardar a mano: sin peso → null; el mismo peso que ya estaba → se conserva su
 * origen (un estimado que el operador no tocó sigue siendo estimado); otro peso → 'manual'.
 */
export function origenPesoAlGuardar(anterior: DatosEnvio | null, pesoKg: number | null): OrigenPeso | null {
  if (pesoKg === null) return null
  if (anterior && anterior.pesoKg === pesoKg && anterior.pesoOrigen) return anterior.pesoOrigen
  return "manual"
}
