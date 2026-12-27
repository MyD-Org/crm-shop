// Pedido del Mostrador (puro): renglones, totales por lista, validación de lo que manda la pantalla
// y el texto para compartir. Sin I/O: lo usan el servidor, el schema y la pantalla.

import { formatNombreProducto } from "@/lib/formato-nombre"
import { esIdCliente, type ClienteMostrador } from "./clientes"
import { PAPELES_LISTA, type PapelLista } from "./config"
import type { ProductoMostrador } from "./repo"
import { cantidadTexto, precio } from "./rotulos"

/** `abierto`: lo está armando un vendedor. `descartado`: no llegó a la caja. */
export type EstadoPedido = "abierto" | "en_caja" | "cobrado" | "anulado" | "descartado"

export const MAX_RENGLONES = 100
export const MAX_CANTIDAD = 99_999

export interface ItemPedido {
  id: string
  cantidad: number
}

export interface RenglonPedido extends ItemPedido {
  nombre: string
  codigo: string | null
  /** Código de barras de Alegra, normalizado. */
  barras: string | null
  unidad: string | null
  fotoUrl: string | null
  /** Stock de la sucursal al cotizar; null = sin dato. */
  stock: number | null
  /** Con IVA, por unidad (o por metro). */
  precios: Record<PapelLista, number | null>
}

export interface PedidoMostrador {
  id: string
  numero: number
  /** Sólo en pedidos viejos: antes se podía escribir un nombre suelto en lugar del cliente. */
  nombre: string | null
  cliente: ClienteMostrador | null
  estado: EstadoPedido
  medio: PapelLista
  renglones: RenglonPedido[]
  version: number
  /** Quién lo empezó. */
  vendedor: string | null
  /** Quién lo está armando ahora; null = nadie. */
  tiene: string | null
  /** La del dispositivo que lo está armando (o que lo envió). */
  toma: string | null
  creadoAt: string
  actualizadoAt: string
  enviadoAt: string | null
  cerradoPor: string | null
  cerradoAt: string | null
}

export function aRenglon(p: ProductoMostrador, cantidad: number): RenglonPedido {
  const nombre = formatNombreProducto(p.nombre, p.marca)
  return {
    id: p.id,
    cantidad,
    nombre: p.variante ? `${nombre} · ${p.variante}` : nombre,
    codigo: p.codigo,
    barras: null,
    unidad: p.unidad,
    fotoUrl: p.fotoUrl,
    stock: p.stock,
    precios: {
      lista: p.precios.lista,
      transferencia_debito: p.precios.transferenciaDebito?.monto ?? null,
      efectivo: p.precios.efectivo?.monto ?? null,
      mayorista: p.precios.mayorista?.monto ?? null,
    },
  }
}

/** En centavos y centésimos enteros: 0,1 × 3 no arrastra decimales. */
export function subtotal(r: RenglonPedido, medio: PapelLista): number | null {
  const p = r.precios[medio]
  return p === null ? null : Math.round((Math.round(p * 100) * Math.round(r.cantidad * 100)) / 100) / 100
}

/** null: a algún producto le falta el precio en esa lista, y un total incompleto engaña. */
export function total(renglones: RenglonPedido[], medio: PapelLista): number | null {
  let centavos = 0
  for (const r of renglones) {
    const s = subtotal(r, medio)
    if (s === null) return null
    centavos += Math.round(s * 100)
  }
  return centavos / 100
}

/** Sólo las unidades sueltas son enteras: el cable se vende por metro, con decimales. */
export const admiteDecimales = (unidad: string | null): boolean => unidad !== "unit"

/** «2,5» → 2.5. null si no es una cantidad válida para esa unidad. */
export function leerCantidad(texto: string, unidad: string | null): number | null {
  const t = texto.trim().replace(",", ".")
  if (!/^\d{1,5}(\.\d{1,2})?$/.test(t)) return null
  const n = Number(t)
  return cantidadValida(n) && (admiteDecimales(unidad) || Number.isInteger(n)) ? n : null
}

const cantidadValida = (n: unknown): n is number =>
  typeof n === "number" && n > 0 && n <= MAX_CANTIDAD && Math.abs(n * 100 - Math.round(n * 100)) < 1e-6

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const esUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v)

export const esMedio = (v: unknown): v is PapelLista => (PAPELES_LISTA as readonly unknown[]).includes(v)

export const esVersion = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0

export interface EntradaPedido {
  /** Id del cliente; null = sin cliente. */
  cliente: string | null
  medio: PapelLista
  items: ItemPedido[]
}

/** `[{ id, cantidad }]`, sin repetidos. null si algo no es válido. */
export function validarItems(v: unknown): ItemPedido[] | null {
  if (!Array.isArray(v) || v.length === 0 || v.length > MAX_RENGLONES) return null
  const items: ItemPedido[] = []
  const vistos = new Set<string>()
  for (const x of v as { id?: unknown; cantidad?: unknown }[]) {
    if (typeof x?.id !== "string" || !x.id || x.id.length > 100 || vistos.has(x.id) || !cantidadValida(x.cantidad)) return null
    vistos.add(x.id)
    items.push({ id: x.id, cantidad: Math.round(x.cantidad * 100) / 100 })
  }
  return items
}

/** Cuerpo `{ cliente?, medio, items }`. Los precios los pone el servidor: nunca se leen del cuerpo. */
export function validarEntradaPedido(body: unknown): EntradaPedido | null {
  if (!body || typeof body !== "object") return null
  const { cliente = null, medio, items } = body as Record<string, unknown>
  if (cliente !== null && !esIdCliente(cliente)) return null
  const validos = validarItems(items)
  if (!esMedio(medio) || !validos) return null
  return { cliente, medio, items: validos }
}

export function tituloPedido(p: { numero: number; nombre: string | null; cliente: { nombre: string } | null }): string {
  const nombre = p.cliente?.nombre ?? p.nombre
  return nombre ? `Pedido ${p.numero} · ${nombre}` : `Pedido ${p.numero}`
}

/**
 * Texto para WhatsApp u otra app. Puede llegarle al cliente: nunca lleva el precio mayorista, y el
 * de efectivo sólo si se eligió para este pedido.
 */
export function textoCompartir(p: { titulo: string; medio: PapelLista; renglones: RenglonPedido[] }): string {
  const lineas = p.renglones.map((r) => {
    const codigo = r.codigo ? ` (${r.codigo})` : ""
    return `• ${cantidadTexto(r.cantidad, r.unidad)} · ${r.nombre}${codigo}: ${precio(subtotal(r, "lista"))}`
  })
  const totales = [`Total: ${precio(total(p.renglones, "lista"))}`]
  const otro = (rotulo: string, medio: PapelLista) => {
    const t = total(p.renglones, medio)
    if (t !== null) totales.push(`${rotulo}: ${precio(t)}`)
  }
  otro("Con transferencia o débito", "transferencia_debito")
  if (p.medio === "efectivo") otro("En efectivo", "efectivo")
  return [p.titulo, "", ...lineas, "", ...totales].join("\n")
}
