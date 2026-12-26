// Cómo se escriben en pantalla los datos del Mostrador (puro).

import { ROTULO_PAPEL } from "./config"
import type { PreciosMostrador } from "./precios"

const ZONA = "America/Argentina/Buenos_Aires"
const HORAS_VIEJO = 24

const PESOS = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 2 })
const NUMERO = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2, useGrouping: true })

export const precio = (n: number | null): string => (n === null ? "Sin precio" : PESOS.format(n))

export const porcentaje = (n: number | null): string | null => (n === null ? null : `−${NUMERO.format(n)} %`)

export const esPorMetro = (unidad: string | null): boolean => unidad === "meter"

/** null = sin dato: nunca se escribe como 0. */
export function stockTexto(stock: number | null, unidad: string | null): string {
  if (stock === null) return "—"
  const n = NUMERO.format(stock)
  if (esPorMetro(unidad)) return `${n} m`
  if (unidad === "unit") return `${n} ${stock === 1 ? "unidad" : "unidades"}`
  return n
}

export function antiguedad(iso: string | null, ahora: Date): { texto: string; viejo: boolean } | null {
  if (iso === null) return null
  const d = new Date(iso)
  const dia = (x: Date) => x.toLocaleDateString("en-GB", { timeZone: ZONA, day: "2-digit", month: "2-digit" })
  const hora = d.toLocaleTimeString("en-GB", { timeZone: ZONA, hour: "2-digit", minute: "2-digit" })
  const viejo = ahora.getTime() - d.getTime() > HORAS_VIEJO * 3_600_000
  return { texto: !viejo && dia(d) === dia(ahora) ? `Actualizado hoy ${hora}` : `Actualizado el ${dia(d)} ${hora}`, viejo }
}

export interface FilaLista {
  rotulo: string
  monto: number | null
  descuentoPct: number | null
}

export function filasDeListas(p: PreciosMostrador): FilaLista[] {
  return [
    { rotulo: ROTULO_PAPEL.lista, monto: p.lista, descuentoPct: null },
    { rotulo: ROTULO_PAPEL.transferencia_debito, monto: p.transferenciaDebito?.monto ?? null, descuentoPct: p.transferenciaDebito?.descuentoPct ?? null },
    { rotulo: ROTULO_PAPEL.efectivo, monto: p.efectivo?.monto ?? null, descuentoPct: p.efectivo?.descuentoPct ?? null },
    { rotulo: ROTULO_PAPEL.mayorista, monto: p.mayorista?.monto ?? null, descuentoPct: p.mayorista?.descuentoPct ?? null },
  ]
}
