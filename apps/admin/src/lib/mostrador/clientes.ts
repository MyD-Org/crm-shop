// El cliente de un pedido del Mostrador (puro, compartido con la pantalla). Siempre es opcional: sin
// cliente se vende igual, a consumidor final.

import { cuitValido, formatearCuit, soloDigitos } from "@/lib/alegra-cuentas-validacion"
import { normalizarTexto } from "./busqueda"
import type { EstadoAlegra } from "./codigos"
import { esUuid } from "./pedido"

export const CONDICIONES_IVA = {
  IVA_RESPONSABLE: "Responsable inscripto",
  UNIQUE_TRIBUTE_RESPONSABLE: "Monotributo",
  IVA_EXEMPT: "Exento",
  FINAL_CONSUMER: "Consumidor final",
} as const
export type CondicionIva = keyof typeof CONDICIONES_IVA

export const MAX_NOMBRE_CLIENTE = 100

export interface ClientePedido {
  /** `a:<id>` = contacto de Alegra en la cuenta de la sucursal; `n:<uuid>` = creado en el Mostrador. */
  id: string
  nombre: string
  /** Sólo números. */
  documento: string | null
  /** Condición de IVA de Alegra, tal cual. */
  iva: string | null
  telefono: string | null
}

export interface ClienteMostrador extends ClientePedido {
  /** Cómo está en Alegra; los que vienen de ahí, "ok". */
  alegra: EstadoAlegra
}

export interface ResultadoClientes {
  items: ClienteMostrador[]
  hayMas: boolean
}

export const esIdCliente = (v: unknown): v is string =>
  typeof v === "string" && (/^a:[\w-]{1,40}$/.test(v) || (v.startsWith("n:") && esUuid(v.slice(2))))

const esCondicion = (v: unknown): v is CondicionIva => typeof v === "string" && Object.hasOwn(CONDICIONES_IVA, v)

/**
 * Lo que tiene que contener un cliente para aparecer: cada grupo es «alguna de estas». Un número
 * escrito con puntos, guiones o espacios es uno solo; uno largo también vale por sus últimas 10
 * cifras (el teléfono sin 0 ni +54 9).
 */
export function terminosCliente(q: string): string[][] {
  const texto = normalizarTexto(q)
  if (!/[a-z]/.test(texto)) {
    const d = soloDigitos(texto)
    return d ? [d.length > 10 ? [d, d.slice(-10)] : [d]] : []
  }
  return texto.split(/[^a-z0-9ñ&]+/).filter(Boolean).slice(0, 8).map((t) => [t])
}

export type Documento = { ok: true; numero: string | null; tipo: "CUIT" | "DNI" | null } | { ok: false; error: string }

/** CUIT o DNI escrito de cualquier forma. Vacío es válido. */
export function leerDocumento(texto: string): Documento {
  const d = soloDigitos(texto)
  if (!texto.trim()) return { ok: true, numero: null, tipo: null }
  if (d.length === 11) return cuitValido(d) ? { ok: true, numero: d, tipo: "CUIT" } : { ok: false, error: "Ese CUIT no es válido. Revise los números." }
  if (d.length === 7 || d.length === 8) return { ok: true, numero: d, tipo: "DNI" }
  return { ok: false, error: "El DNI lleva 7 u 8 números y el CUIT, 11." }
}

export const telefonoValido = (texto: string): boolean => {
  const d = soloDigitos(texto)
  return !texto.trim() || (d.length >= 8 && d.length <= 15 && texto.trim().length <= 30)
}

export interface EntradaCliente {
  id: string
  nombre: string
  documento: string | null
  iva: CondicionIva
  telefono: string | null
}

/** Cuerpo `{ id, nombre, documento?, iva?, telefono? }`. Con CUIT la condición de IVA es obligatoria. */
export function validarEntradaCliente(body: unknown): EntradaCliente | null {
  if (!body || typeof body !== "object") return null
  const { id, nombre, documento = "", iva, telefono = "" } = body as Record<string, unknown>
  if (!esUuid(id) || typeof nombre !== "string" || typeof documento !== "string" || typeof telefono !== "string") return null
  const n = nombre.replace(/\s+/g, " ").trim()
  const d = leerDocumento(documento)
  if (!n || n.length > MAX_NOMBRE_CLIENTE || !d.ok || !telefonoValido(telefono)) return null
  if (d.tipo === "CUIT" && !esCondicion(iva)) return null
  return {
    id,
    nombre: n,
    documento: d.numero,
    iva: d.tipo === "CUIT" ? (iva as CondicionIva) : "FINAL_CONSUMER",
    telefono: telefono.trim() || null,
  }
}

/** Lo que se escribió en el buscador, en el campo que corresponde del alta. */
export function altaDesdeBusqueda(q: string): { nombre: string; documento: string; telefono: string } {
  const texto = q.trim()
  const vacia = { nombre: "", documento: "", telefono: "" }
  if (/\p{L}/u.test(texto)) return { ...vacia, nombre: texto }
  const d = leerDocumento(texto)
  if (d.ok) return { ...vacia, documento: texto }
  return soloDigitos(texto).length >= 8 ? { ...vacia, telefono: texto } : { ...vacia, documento: texto }
}

export function documentoTexto(documento: string | null): string | null {
  if (!documento) return null
  if (documento.length === 11) return `CUIT ${formatearCuit(documento)}`
  if (documento.length === 7 || documento.length === 8) return `DNI ${documento.replace(/\B(?=(\d{3})+$)/g, ".")}`
  return null
}

/** Documento, condición de IVA y teléfono, para reconocerlo y corroborarlo. */
export function detalleCliente(c: ClientePedido): string[] {
  return [documentoTexto(c.documento), esCondicion(c.iva) ? CONDICIONES_IVA[c.iva] : null, c.telefono].filter((x) => x !== null)
}

/** null: está en Alegra y no hay nada que avisar. */
export function avisoAlegra(estado: EstadoAlegra): string | null {
  if (estado === "ok") return null
  if (estado === "pendiente") return "Todavía no está en Alegra: se carga solo."
  return "No está en Alegra: hay que crearlo allí para facturarle."
}
