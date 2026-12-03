// Piezas puras del informe de comparación de la fuente de precios (change
// `precios-desde-listas-alegra`, E3): diferencias, saltos de escala, huella y CSV. Sin base.

/** Diferencia (en %) a partir de la cual un precio cambia de verdad. */
export const UMBRAL_DIFERENCIA_PCT = 0.5
/** Factores de los saltos de escala que se buscan (×/÷). */
export const FACTORES_ESCALA = [10, 50, 100] as const
/** Tolerancia relativa alrededor de cada factor (±15 %). */
export const TOLERANCIA_ESCALA = 0.15

/** (alegra − mostrado) / mostrado × 100, redondeado a 2 decimales. null si falta alguno o mostrado <= 0. */
export function diferenciaPct(mostrado: number | null, alegra: number | null): number | null {
  if (mostrado === null || alegra === null || !(mostrado > 0)) return null
  return Math.round(((alegra - mostrado) / mostrado) * 10000) / 100
}

/**
 * Salto de escala entre el precio mostrado y el de Alegra: "×10", "÷50", etc. (cociente dentro de
 * ±15 % del factor). null si no hay salto o falta alguno de los dos precios.
 */
export function saltoDeEscala(mostrado: number | null, alegra: number | null): string | null {
  if (mostrado === null || alegra === null || !(mostrado > 0) || !(alegra > 0)) return null
  const r = alegra / mostrado
  for (const k of [...FACTORES_ESCALA].sort((a, b) => b - a)) {
    if (Math.abs(r / k - 1) <= TOLERANCIA_ESCALA) return `×${k}`
    if (Math.abs(r * k - 1) <= TOLERANCIA_ESCALA) return `÷${k}`
  }
  return null
}

/** ¿Entra al informe como diferencia? Más de 0,5 % (en cualquier sentido), o un precio que aparece o desaparece. */
export function esDiferencia(mostrado: number | null, alegra: number | null): boolean {
  if (mostrado === null && alegra === null) return false
  if (mostrado === null || alegra === null) return true
  if (!(mostrado > 0)) return true
  // Sin redondear: 0,501 % ya es más que el umbral.
  return Math.abs((alegra - mostrado) / mostrado) * 100 > UMBRAL_DIFERENCIA_PCT
}

// ── Huella ──
//
// `<id de la última corrida completa o "sin-corrida">.<sha256 del resultado>`. El resultado es lo
// que la tienda pasaría a mostrar (precios de la sombra, en cuenta, motivo, campañas, representante)
// y la configuración de listas y vínculos. Stock, ventas y alícuotas son informativos: no entran
// (una venta nueva no vence la aprobación).

export const HUELLA_RE = /^[0-9A-Za-z-]{1,64}\.[0-9a-f]{64}$/
export const SIN_CORRIDA = "sin-corrida"

export function armarHuella(corridaId: string | null, hashResultado: string): string {
  return `${corridaId ?? SIN_CORRIDA}.${hashResultado}`
}

export function partesHuella(huella: string | null | undefined): { corrida: string; hash: string } | null {
  if (!huella || !HUELLA_RE.test(huella)) return null
  const i = huella.lastIndexOf(".")
  return { corrida: huella.slice(0, i), hash: huella.slice(i + 1) }
}

/**
 * La aprobación sigue vigente mientras el resultado no cambie. Una corrida completa nueva que deja
 * el mismo resultado no la vence; cualquier cambio del resultado (por una corrida, un webhook o un
 * vínculo) sí.
 */
export function aprobacionVigente(aprobada: string | null | undefined, actual: string): boolean {
  const a = partesHuella(aprobada)
  const b = partesHuella(actual)
  return a !== null && b !== null && a.hash === b.hash
}

// ── CSV ──

export const COLUMNAS_CSV = [
  "seccion",
  "lista",
  "alegra_id",
  "codigo",
  "producto",
  "precio_mostrado",
  "precio_alegra",
  "diferencia_pct",
  "salto",
  "motivo",
  "stock",
  "ventas_90_dias",
  "detalle",
] as const

export type FilaCsv = Partial<Record<(typeof COLUMNAS_CSV)[number], string | number | null>>

/** Campo CSV (RFC 4180, separador coma). Neutraliza fórmulas de planilla (=, +, -, @ al inicio de un texto). */
export function campoCsv(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return ""
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : ""
  let s = v
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function aCsv(filas: FilaCsv[]): string {
  const lineas = [COLUMNAS_CSV.join(",")]
  for (const f of filas) lineas.push(COLUMNAS_CSV.map((c) => campoCsv(f[c])).join(","))
  // BOM: que la planilla abra los acentos bien.
  return "﻿" + lineas.join("\r\n") + "\r\n"
}
