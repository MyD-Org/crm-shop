// Transportistas que se pueden dar de alta como método de envío (`metodos_envio.tipo = 'transportista'`,
// 0122). Módulo puro: catálogo y validación, compartidos por la API y el formulario. Textos en usted.
//
// Sumar uno: una entrada acá, con el MISMO id que su adaptador del Shop (apps/clientes/src/lib/envios).

export type EntregaTransportista = "domicilio" | "sucursal"

export interface Transportista {
  id: string
  nombre: string
  servicios: { id: string; nombre: string }[]
  entregas: EntregaTransportista[]
}

export const TRANSPORTISTAS: Transportista[] = [
  {
    id: "correo-argentino",
    nombre: "Correo Argentino",
    // El Expreso («EP») se suma acá cuando se confirme que la cotización lo devuelve.
    servicios: [{ id: "CP", nombre: "Clásico" }],
    entregas: ["domicilio", "sucursal"],
  },
]

export const ENTREGA_LABEL: Record<EntregaTransportista, string> = {
  domicilio: "A domicilio",
  sucursal: "A sucursal del transportista",
}

export const transportistaPorId = (id: string): Transportista | null => TRANSPORTISTAS.find((t) => t.id === id) ?? null

/** `metodos_envio.config` de un transportista. */
export interface ConfigTransportista {
  servicios: string[]
  entregas: EntregaTransportista[]
  recargoPct: number
  recargoFijo: number
}

export interface TransportistaParaGuardar extends ConfigTransportista {
  proveedor: string
  sucursalOrigen: string
  activo: boolean
  orden: number
  gratisAplica: boolean
  itemAlegraId: string | null
  itemAlegraIva: number
}

export interface TransportistaDto extends TransportistaParaGuardar {
  id: string
  nombre: string
}

export const RECARGO_PCT_MAX = 100
export const RECARGO_FIJO_MAX = 1_000_000

type Falla = { ok: false; campo: string; error: string }
const falla = (campo: string, error: string): Falla => ({ ok: false, campo, error })

/** Número del body, con coma decimal; undefined/"" = el valor por defecto; NaN = no es un número. */
function numero(v: unknown, porDefecto: number): number {
  if (v === undefined || v === null || v === "") return porDefecto
  if (typeof v === "number") return v
  if (typeof v !== "string" || !/^\d+([.,]\d+)?$/.test(v.trim())) return NaN
  return Number(v.trim().replace(",", "."))
}

/** Elegidos de una lista cerrada, sin repetir y en el orden del catálogo; null si alguno no existe o no hay ninguno. */
function elegidos<T extends string>(v: unknown, posibles: readonly T[]): T[] | null {
  if (!Array.isArray(v) || v.length === 0 || v.some((x) => !posibles.includes(x as T))) return null
  return posibles.filter((p) => v.includes(p))
}

export function validarTransportista(body: unknown): { ok: true; valor: TransportistaParaGuardar } | Falla {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return falla("body", "Los datos enviados no son válidos.")
  const b = body as Record<string, unknown>
  const t = typeof b.proveedor === "string" ? transportistaPorId(b.proveedor) : null
  if (!t) return falla("proveedor", "Seleccione un transportista de la lista.")
  if (typeof b.sucursalOrigen !== "string" || !b.sucursalOrigen.trim()) {
    return falla("sucursalOrigen", "Seleccione la sucursal desde la que se despacha.")
  }
  const servicios = elegidos(b.servicios, t.servicios.map((s) => s.id))
  if (!servicios) return falla("servicios", "Seleccione al menos un servicio.")
  const entregas = elegidos(b.entregas, t.entregas)
  if (!entregas) return falla("entregas", "Seleccione al menos una forma de entrega.")
  const recargoPct = numero(b.recargoPct, 0)
  if (!(recargoPct >= 0 && recargoPct <= RECARGO_PCT_MAX)) return falla("recargoPct", `Ingrese un porcentaje entre 0 y ${RECARGO_PCT_MAX}.`)
  const recargoFijo = numero(b.recargoFijo, 0)
  if (!(recargoFijo >= 0 && recargoFijo <= RECARGO_FIJO_MAX)) return falla("recargoFijo", "Ingrese un importe igual o mayor que cero.")
  const activo = b.activo === true
  const item = typeof b.itemAlegraId === "string" ? b.itemAlegraId.trim() : ""
  if (item && !/^[A-Za-z0-9_-]{1,40}$/.test(item)) return falla("itemAlegraId", "El identificador del ítem de Alegra no es válido.")
  if (activo && !item) {
    return falla("itemAlegraId", "Para activar el transportista indique el ítem de Alegra del servicio de envío; sin él no se puede facturar.")
  }
  const iva = numero(b.itemAlegraIva, 21)
  if (!(iva >= 0 && iva <= 100)) return falla("itemAlegraIva", "Ingrese una alícuota de IVA entre 0 y 100.")
  const orden = b.orden === undefined ? 10 : b.orden
  if (typeof orden !== "number" || !Number.isInteger(orden) || orden < 0 || orden > 9999) return falla("orden", "Ingrese un número entero igual o mayor que cero.")
  return {
    ok: true,
    valor: {
      proveedor: t.id,
      sucursalOrigen: b.sucursalOrigen.trim(),
      servicios,
      entregas,
      recargoPct,
      recargoFijo,
      activo,
      orden,
      // Encendido salvo que lo apaguen: la regla de envío gratis de la tienda ya rige donde hoy no hay método.
      gratisAplica: b.gratisAplica !== false,
      itemAlegraId: item || null,
      itemAlegraIva: iva,
    },
  }
}

/** Config guardada → valores del editor. Lo que no se entiende cae al valor por defecto. */
export function leerConfigTransportista(config: unknown, t: Transportista | null): ConfigTransportista {
  const c = typeof config === "object" && config !== null ? (config as Record<string, unknown>) : {}
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0)
  return {
    servicios: elegidos(c.servicios, t?.servicios.map((s) => s.id) ?? []) ?? [],
    entregas: elegidos(c.entregas, t?.entregas ?? []) ?? [],
    recargoPct: n(c.recargoPct),
    recargoFijo: n(c.recargoFijo),
  }
}
