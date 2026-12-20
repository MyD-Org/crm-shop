// Validación pura de una regla de envío gratis por zona (change `envio-gratis-por-zona`, R1). Sin DB
// ni Next: la comparten la API y el editor del admin, así el operador ve el mismo mensaje en los
// dos lados. Textos en usted.
//
// Una regla tiene nombre, mínimo (sin impuestos; null = sin mínimo) y destinos de UN solo tipo:
// todo el país, provincias o localidades de Georef. Un destino pertenece a una sola regla del
// tenant (la base lo garantiza con UNIQUE parciales; acá se valida antes para dar un mensaje claro).

import { PROVINCIAS, claveProvincia, provinciaCanonica } from "@/lib/provincias"
import { claveTexto } from "@/lib/texto-clave"

export const TIPOS_DESTINO = ["pais", "provincia", "localidad"] as const
export type TipoDestinoGratis = (typeof TIPOS_DESTINO)[number]

export interface DestinoGratisDto {
  tipo: TipoDestinoGratis
  /** claveProvincia ('buenosaires'); null sólo en 'pais'. */
  provinciaClave: string | null
  georefId: string | null
  /** "Mar del Plata — Buenos Aires"; null en país y provincia. */
  etiqueta: string | null
  abreviaturas: string[]
}

export interface ReglaGratisDto {
  id: string
  nombre: string
  activo: boolean
  orden: number
  /** Sin impuestos; null = sin mínimo. */
  minimo: number | null
  destinos: DestinoGratisDto[]
}

export interface DestinoGratisValidado extends DestinoGratisDto {
  nombreNorm: string | null
}

export interface ReglaGratisValidada {
  nombre: string
  activo: boolean
  orden: number
  minimo: number | null
  destinos: DestinoGratisValidado[]
}

export type InvalidoGratis = { ok: false; campo: string; error: string }

export const MAX_NOMBRE = 60
export const MAX_DESTINOS = 200
export const MAX_ABREVIATURAS = 10
export const MAX_LARGO_ABREVIATURA = 20
/** La columna es numeric(12,2). */
export const MAX_MINIMO = 1_000_000_000
const MAX_ETIQUETA = 200

export const MSG_NOMBRE = "Ingrese un nombre para la regla."
export const MSG_SIN_DESTINOS = "Indique al menos un destino."
export const MSG_MINIMO = "El mínimo debe ser mayor a cero."

const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)
const falla = (campo: string, error: string): InvalidoGratis => ({ ok: false, campo, error })

const nombreProvincia = (clave: string | null): string => (clave ? (PROVINCIAS.find((p) => claveProvincia(p) === clave) ?? clave) : "")

/** "Mar del Plata (General Pueyrredón) — Buenos Aires" → "Mar del Plata". */
export function nombreDeEtiqueta(etiqueta: string): string {
  return etiqueta.split("—")[0].replace(/\([^)]*\)/g, "").replace(/\s+/g, " ").trim()
}

/** Provincia de la etiqueta de Georef ("… — Buenos Aires"); null si no es una jurisdicción conocida. */
function provinciaDeEtiqueta(etiqueta: string): string | null {
  const partes = etiqueta.split("—")
  return partes.length < 2 ? null : (provinciaCanonica(partes[partes.length - 1].trim())?.clave ?? null)
}

type Minimo = { ok: true; minimo: number | null } | { ok: false; error: string }

function parsearMinimo(v: unknown): Minimo {
  if (v === null || v === undefined || (typeof v === "string" && v.trim() === "")) return { ok: true, minimo: null }
  let n: number
  if (typeof v === "number") {
    if (!Number.isFinite(v)) return { ok: false, error: "Ingrese el mínimo como un número, con hasta dos decimales." }
    if (v <= 0) return { ok: false, error: MSG_MINIMO }
    if (Math.abs(Math.round(v * 100) - v * 100) > 1e-6) {
      return { ok: false, error: "Ingrese el mínimo como un número, con hasta dos decimales." }
    }
    n = v
  } else if (typeof v === "string") {
    const t = v.trim()
    if (/^-/.test(t)) return { ok: false, error: MSG_MINIMO }
    if (!/^\d+([.,]\d{1,2})?$/.test(t)) return { ok: false, error: "Ingrese el mínimo como un número, con hasta dos decimales." }
    n = Number(t.replace(",", "."))
  } else {
    return { ok: false, error: "Ingrese el mínimo como un número, con hasta dos decimales." }
  }
  if (n <= 0) return { ok: false, error: MSG_MINIMO }
  if (n > MAX_MINIMO) return { ok: false, error: "El mínimo indicado es demasiado alto." }
  return { ok: true, minimo: Math.round(n * 100) / 100 }
}

function validarDestino(d: unknown): { ok: true; destino: DestinoGratisValidado } | InvalidoGratis {
  if (!esObjeto(d) || !(TIPOS_DESTINO as readonly unknown[]).includes(d.tipo)) return falla("destinos", "Uno de los destinos no es válido.")
  const tipo = d.tipo as TipoDestinoGratis
  if (tipo === "pais") {
    return { ok: true, destino: { tipo, provinciaClave: null, georefId: null, etiqueta: null, nombreNorm: null, abreviaturas: [] } }
  }
  if (tipo === "provincia") {
    const entrada = typeof d.provinciaClave === "string" ? d.provinciaClave : typeof d.provincia === "string" ? d.provincia : null
    const canon = provinciaCanonica(entrada)
    if (!canon) return falla("destinos", "Una de las provincias indicadas no es válida.")
    return { ok: true, destino: { tipo, provinciaClave: canon.clave, georefId: null, etiqueta: null, nombreNorm: null, abreviaturas: [] } }
  }
  const georefId = typeof d.georefId === "string" ? d.georefId.trim() : ""
  const etiqueta = typeof d.etiqueta === "string" ? d.etiqueta.replace(/\s+/g, " ").trim() : ""
  if (!/^\d{1,12}$/.test(georefId) || !etiqueta || etiqueta.length > MAX_ETIQUETA) {
    return falla("destinos", "Una de las localidades no es válida. Búsquela y selecciónela de la lista.")
  }
  const nombre = nombreDeEtiqueta(etiqueta)
  const provinciaClave = (typeof d.provinciaClave === "string" ? provinciaCanonica(d.provinciaClave)?.clave : null) ?? provinciaDeEtiqueta(etiqueta)
  if (!provinciaClave || !nombre) {
    return falla("destinos", `No pudimos identificar la provincia de «${nombre || etiqueta}». Búsquela nuevamente y selecciónela de la lista.`)
  }
  const crudas = d.abreviaturas === undefined || d.abreviaturas === null ? [] : d.abreviaturas
  const errorAbrev = `Las abreviaturas de «${nombre}» no son válidas (hasta ${MAX_ABREVIATURAS}, de hasta ${MAX_LARGO_ABREVIATURA} caracteres).`
  if (!Array.isArray(crudas) || crudas.length > MAX_ABREVIATURAS) return falla("destinos", errorAbrev)
  if (crudas.some((a) => typeof a !== "string" || a.trim().length > MAX_LARGO_ABREVIATURA)) return falla("destinos", errorAbrev)
  const abreviaturas = [...new Set((crudas as string[]).map((a) => claveTexto(a)))].filter(Boolean)
  return { ok: true, destino: { tipo, provinciaClave, georefId, etiqueta, nombreNorm: claveTexto(nombre), abreviaturas } }
}

/**
 * Valida una regla COMPLETA (alta o reemplazo). `otras` son las demás reglas del tenant (activas o
 * no, sin la que se edita): un destino no puede repetirse entre reglas.
 */
export function validarReglaGratis(body: unknown, otras: ReglaGratisDto[]): { ok: true; regla: ReglaGratisValidada } | InvalidoGratis {
  if (!esObjeto(body)) return falla("body", "Los datos indicados no son válidos.")

  const nombre = typeof body.nombre === "string" ? body.nombre.replace(/\s+/g, " ").trim() : ""
  if (!nombre) return falla("nombre", MSG_NOMBRE)
  if (nombre.length > MAX_NOMBRE) return falla("nombre", `El nombre admite hasta ${MAX_NOMBRE} caracteres.`)

  if (body.activo !== undefined && typeof body.activo !== "boolean") return falla("activo", "El valor indicado no es válido.")
  const activo = body.activo === undefined ? true : body.activo

  let orden = 0
  if (body.orden !== undefined && body.orden !== null) {
    if (typeof body.orden !== "number" || !Number.isInteger(body.orden) || body.orden < 0 || body.orden > 9999) {
      return falla("orden", "El orden indicado no es válido.")
    }
    orden = body.orden
  }

  const m = parsearMinimo(body.minimo)
  if (!m.ok) return falla("minimo", m.error)

  if (!Array.isArray(body.destinos) || body.destinos.length === 0) return falla("destinos", MSG_SIN_DESTINOS)
  if (body.destinos.length > MAX_DESTINOS) return falla("destinos", `Se admiten hasta ${MAX_DESTINOS} destinos por regla.`)

  const destinos: DestinoGratisValidado[] = []
  for (const crudo of body.destinos) {
    const v = validarDestino(crudo)
    if (!v.ok) return v
    destinos.push(v.destino)
  }
  if (new Set(destinos.map((d) => d.tipo)).size > 1) {
    return falla("destinos", "Los destinos de una regla deben ser de un solo tipo: todo el país, provincias o localidades.")
  }

  // Duplicados dentro de la regla.
  const vistos = new Set<string>()
  const abrevPropias = new Map<string, string>()
  for (const d of destinos) {
    const clave = d.tipo === "pais" ? "pais" : d.tipo === "provincia" ? `p:${d.provinciaClave}` : `l:${d.georefId}`
    if (vistos.has(clave)) {
      if (d.tipo === "pais") return falla("destinos", "«Todo el país» está repetido.")
      if (d.tipo === "provincia") return falla("destinos", `La provincia «${nombreProvincia(d.provinciaClave)}» está repetida.`)
      return falla("destinos", `La localidad «${nombreDeEtiqueta(d.etiqueta ?? "")}» está repetida.`)
    }
    vistos.add(clave)
    for (const a of d.abreviaturas) {
      const k = `${d.provinciaClave}|${a}`
      const previa = abrevPropias.get(k)
      if (previa !== undefined) {
        return falla("destinos", `La abreviatura «${a}» ya se usa en «${previa}» (${nombreProvincia(d.provinciaClave)}).`)
      }
      abrevPropias.set(k, nombreDeEtiqueta(d.etiqueta ?? ""))
    }
  }

  // Duplicados contra las otras reglas del tenant.
  for (const o of otras) {
    for (const od of o.destinos) {
      for (const d of destinos) {
        if (d.tipo === "pais" && od.tipo === "pais") return falla("destinos", `«Todo el país» ya está en la regla «${o.nombre}».`)
        if (d.tipo === "provincia" && od.tipo === "provincia" && d.provinciaClave === od.provinciaClave) {
          return falla("destinos", `La provincia «${nombreProvincia(d.provinciaClave)}» ya está en la regla «${o.nombre}». Quítela de una de las dos.`)
        }
        if (d.tipo === "localidad" && od.tipo === "localidad") {
          if (d.georefId === od.georefId) {
            return falla("destinos", `La localidad «${nombreDeEtiqueta(d.etiqueta ?? "")}» ya está en la regla «${o.nombre}». Quítela de una de las dos.`)
          }
          if (d.provinciaClave === od.provinciaClave) {
            const ajenas = new Set(od.abreviaturas.map((a) => claveTexto(a)))
            const choque = d.abreviaturas.find((a) => ajenas.has(a))
            if (choque) return falla("destinos", `La abreviatura «${choque}» ya se usa en «${o.nombre}» (${nombreProvincia(d.provinciaClave)}).`)
          }
        }
      }
    }
  }

  return { ok: true, regla: { nombre, activo, orden, minimo: m.minimo, destinos } }
}
