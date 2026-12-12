// Caja de venta por línea y "bulto" del pedido en el CRM. Módulo puro (sin DB ni React).
//
// Los datos salen de `catalog_datos_envio` (por unidad de venta): tres lados en cm SIN orientación
// (el índice del proveedor no dice cuál es alto/ancho/largo; para volumen da igual) y un peso que
// puede ser declarado por el proveedor, cargado a mano o ESTIMADO (peso de la caja master ÷
// unidades). Los totales son una suma simple × cantidad: no hay empaquetado ni costo de envío (las
// medidas totales de `cajaAprox` son una aproximación, marcada como tal). La
// cantidad se multiplica tal cual (un cable por metro suma "por metro": aceptado).
// Un total sin ninguna línea que aporte se muestra "Sin dato", nunca 0.

/** Datos de envío de una línea del pedido (null en el ítem = el producto no tiene fila). */
export interface EnvioLineaDto {
  pesoKg: number | null
  /** El peso es derivado de la caja master (`peso_origen = 'derivado_master'`). */
  pesoEstimado: boolean
  /** Los tres lados de la caja de venta en cm, en el orden guardado; null si falta alguno. */
  ladosCm: [number, number, number] | null
}

export interface ResumenMedidas {
  lineas: number
  /** Líneas sin los tres lados. */
  sinMedidas: number
  /** Líneas sin peso. */
  sinPeso: number
  /** Líneas sin medidas o sin peso (para "N de M"). */
  sinDatos: number
  /** Σ l·a·h·qty de las líneas con lados. */
  volumenCm3: number
  /** Σ peso·qty de las líneas con peso. */
  pesoKg: number
  /** Alguna línea sumada al peso tiene peso estimado. */
  pesoEstimado: boolean
}

export function resumirMedidas(items: { qty: number; envio: EnvioLineaDto | null }[]): ResumenMedidas {
  const r: ResumenMedidas = { lineas: items.length, sinMedidas: 0, sinPeso: 0, sinDatos: 0, volumenCm3: 0, pesoKg: 0, pesoEstimado: false }
  for (const { qty, envio } of items) {
    const lados = envio?.ladosCm ?? null
    const peso = envio?.pesoKg ?? null
    if (lados) r.volumenCm3 += lados[0] * lados[1] * lados[2] * qty
    else r.sinMedidas++
    if (peso !== null) {
      r.pesoKg += peso * qty
      if (envio?.pesoEstimado) r.pesoEstimado = true
    } else r.sinPeso++
    if (!lados || peso === null) r.sinDatos++
  }
  return r
}

const DEC2 = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 })
const DEC3 = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 3 })
const ENTERO = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0, useGrouping: "always" })

/** cm³ enteros con separador de miles: "2.600 cm³"; desde 1.000.000 cm³ agrega "(1,5 m³)". */
export function fmtVolumen(cm3: number): string {
  if (cm3 > 0 && cm3 < 0.5) return "menos de 1 cm³"
  const base = `${ENTERO.format(cm3)} cm³`
  return cm3 >= 1_000_000 ? `${base} (${DEC2.format(cm3 / 1_000_000)} m³)` : base
}

const fmtLados = (lados: readonly number[]) => `${lados.map((l) => DEC2.format(l)).join(" × ")} cm`

/**
 * Filas de medidas aproximadas del bulto (sin empaquetado real):
 * - Pedido de UNA línea con caja: "Caja por unidad" y, si va más de una unidad, "Total aprox." con
 *   las unidades apiladas sobre el lado más chico (la cantidad decimal se redondea hacia arriba).
 * - Varias líneas: "Total aprox." como un cubo del mismo volumen (lado = raíz cúbica del volumen
 *   de las líneas con caja, redondeada hacia arriba a cm enteros).
 * Sin ninguna caja, nada.
 */
export function cajaAprox(items: { qty: number; envio: EnvioLineaDto | null }[]): { label: string; valor: string }[] {
  if (items.length === 1) {
    const { qty, envio } = items[0]
    const lados = envio?.ladosCm
    if (!lados) return []
    const filas = [{ label: "Caja por unidad", valor: fmtLados(lados) }]
    const unidades = Math.ceil(qty)
    if (unidades > 1) {
      const menor = lados.indexOf(Math.min(...lados))
      filas.push({ label: "Total aprox.", valor: fmtLados(lados.map((l, i) => (i === menor ? l * unidades : l))) })
    }
    return filas
  }
  const volumen = resumirMedidas(items).volumenCm3
  if (volumen <= 0) return []
  const lado = Math.ceil(Math.cbrt(volumen) - 1e-9)
  return [{ label: "Total aprox.", valor: `≈ ${fmtLados([lado, lado, lado])}` }]
}

/** "3,25 kg"; bajo 1 kg con hasta 3 decimales para no perder los gramos. */
export function fmtPeso(kg: number): string {
  return `${(kg < 1 ? DEC3 : DEC2).format(kg)} kg`
}

function fmtPesoLinea(envio: EnvioLineaDto): string {
  return `${fmtPeso(envio.pesoKg!)}${envio.pesoEstimado ? " (estimado)" : ""}`
}

/** Texto de la columna "Caja" de una línea. */
export function textoCaja(envio: EnvioLineaDto | null): string {
  if (!envio || (!envio.ladosCm && envio.pesoKg === null)) return "Sin dato"
  const medidas = envio.ladosCm ? fmtLados(envio.ladosCm) : "Medidas sin dato"
  const peso = envio.pesoKg === null ? "peso sin dato" : fmtPesoLinea(envio)
  return `${medidas} · ${peso}`
}

/** null si todas las líneas tienen medidas y peso. */
export function textoCobertura(r: ResumenMedidas): string | null {
  if (r.sinDatos === 0) return null
  return `Faltan datos en ${r.sinDatos} de ${r.lineas} ${r.lineas === 1 ? "línea" : "líneas"}: los totales son parciales.`
}

/** Volumen total del bloque "Bulto del pedido". */
export function textoVolumenTotal(r: ResumenMedidas): string {
  if (r.sinMedidas === r.lineas) return "Sin dato"
  return `${fmtVolumen(r.volumenCm3)}${r.sinMedidas > 0 ? " (parcial)" : ""}`
}

/** Peso total del bloque "Bulto del pedido". */
export function textoPesoTotal(r: ResumenMedidas): string {
  if (r.sinPeso === r.lineas) return "Sin dato"
  const notas = [r.sinPeso > 0 && "parcial", r.pesoEstimado && "incluye pesos estimados"].filter(Boolean)
  return `${fmtPeso(r.pesoKg)}${notas.length ? ` (${notas.join(", ")})` : ""}`
}
