import { escaparHtml } from "@/lib/telegram/api"

// Textos de los avisos de venta (Telegram, parse_mode HTML). Puro. Todo texto variable se escapa.

const ZONA = "America/Argentina/Buenos_Aires"

/** "$45.000": pesos enteros con punto de miles. */
export function pesos(n: number): string {
  const entero = Math.round(n)
  const signo = entero < 0 ? "-" : ""
  return `${signo}$${String(Math.abs(entero)).replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`
}

/** Día calendario (YYYY-MM-DD) en Buenos Aires. */
export function hoyBA(ahora: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: ZONA, year: "numeric", month: "2-digit", day: "2-digit" }).format(ahora)
}

export interface TotalHoy {
  cantidad: number
  total: number
}

function lineaHoy(h: TotalHoy): string {
  return `Hoy: ${h.cantidad} ${h.cantidad === 1 ? "venta" : "ventas"} · ${pesos(h.total)}`
}

const e = escaparHtml
const cliente = (c: string | null) => e(c?.trim() || "Consumidor final")

export function mensajeVentaMostrador(v: {
  total: number
  local: string
  numero: string | null
  cliente: string | null
  hoy: TotalHoy
}): string {
  const tercera = [v.numero ? `Factura ${e(v.numero)}` : null, cliente(v.cliente)].filter(Boolean).join(" · ")
  return [`🟢 <b>Venta ${pesos(v.total)}</b>`, `Mostrador · ${e(v.local)}`, tercera, lineaHoy(v.hoy)].join("\n")
}

export function mensajeVentaWeb(v: {
  estado: "pagada" | "facturada"
  total: number
  local: string
  numeroPedido: string
  cliente: string | null
  medio: string | null
  entrega: string | null
  hoy: TotalHoy
}): string {
  const tercera = [cliente(v.cliente), v.medio ? e(v.medio) : null, v.entrega ? e(v.entrega) : null].filter(Boolean).join(" · ")
  return [
    `🛒 <b>Venta web ${pesos(v.total)}</b> · ${v.estado}`,
    `Tienda online · ${e(v.local)} · Pedido ${e(v.numeroPedido)}`,
    tercera,
    lineaHoy(v.hoy),
  ].join("\n")
}

export function mensajeFacturado(numeroPedido: string, numeroFactura: string | null): string {
  return `🧾 Facturado el pedido ${e(numeroPedido)}${numeroFactura ? ` · Factura ${e(numeroFactura)}` : ""}`
}

export function mensajeAnulada(numeroFactura: string | null, total: number): string {
  return `❌ Se anuló ${numeroFactura ? `la factura ${e(numeroFactura)}` : "una factura"} · ${pesos(total)}`
}

export function mensajeCancelado(numeroPedido: string, total: number): string {
  return `↩️ Se canceló el pedido ${e(numeroPedido)} · ${pesos(total)}`
}
