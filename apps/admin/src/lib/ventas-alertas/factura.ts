import type { AlegraFacturaResumen } from "@/lib/alegra"
import { hoyBA } from "./mensajes"

// Qué hacer con un aviso de factura de Alegra, ya leída la factura de Alegra. Puro.
//
// Una venta de mostrador es una factura que se ve por primera vez en un estado que no es borrador
// y con fecha de hoy o de ayer (Buenos Aires): así un cambio sobre una factura vieja (un cobro
// tardío) no se avisa como venta nueva. La factura de un pedido web no es venta de mostrador: la
// venta es el pedido.

export interface VentaPrevia {
  anulada: boolean
  pedidoId: string | null
}

export type AccionFactura =
  | { tipo: "nada"; motivo: "borrador" | "vieja" | "duplicada" }
  | { tipo: "venta_mostrador" }
  | { tipo: "de_pedido" }
  | { tipo: "anular"; avisar: boolean }

const DIA_MS = 24 * 60 * 60 * 1000

export function decidirFactura(e: {
  evento: string
  /** Lo que devolvió Alegra; null = ya no existe (404). */
  factura: AlegraFacturaResumen | null
  existente: VentaPrevia | null
  /** Pedido web cuya factura es ésta, si lo hay. */
  pedidoId: string | null
  ahora: Date
}): AccionFactura {
  const estado = e.factura?.estado.toLowerCase() ?? null
  if (e.evento === "delete-invoice" || e.factura === null || estado === "void") {
    if (!e.existente || e.existente.anulada) return { tipo: "nada", motivo: "duplicada" }
    return { tipo: "anular", avisar: e.existente.pedidoId === null }
  }
  if (estado === "draft") return { tipo: "nada", motivo: "borrador" }
  if (e.existente) return { tipo: "nada", motivo: "duplicada" }
  const ayer = hoyBA(new Date(e.ahora.getTime() - DIA_MS))
  if (!e.factura.fecha || e.factura.fecha < ayer) return { tipo: "nada", motivo: "vieja" }
  if (e.pedidoId) return { tipo: "de_pedido" }
  return { tipo: "venta_mostrador" }
}
