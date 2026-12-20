// Estado puro del editor de reglas de envío gratis (change `envio-gratis-por-zona`, R1): ida y vuelta
// entre la regla de la API y el formulario, y los resúmenes que muestra la lista. Sin React ni DB.

import { formatearMonto } from "@/lib/envios-validacion"
import { nombreDeEtiqueta, type DestinoGratisDto, type ReglaGratisDto, type TipoDestinoGratis } from "@/lib/envio-gratis-validacion"
import { PROVINCIAS, claveProvincia } from "@/lib/provincias"

export interface FormLocalidadGratis {
  georefId: string
  etiqueta: string
  provinciaClave: string | null
  /** Separadas por coma, como las escribe el operador. */
  abreviaturas: string
}

export interface FormReglaGratis {
  nombre: string
  activo: boolean
  tipo: TipoDestinoGratis
  /** claveProvincia de las provincias marcadas (tipo 'provincia'). */
  provincias: string[]
  localidades: FormLocalidadGratis[]
  minimoModo: "sin_minimo" | "desde"
  /** Texto del input (acepta coma decimal). */
  minimo: string
}

/** Multiplicador para mostrar el mínimo "con IVA" (21 %). Sólo orientativo. */
export const FACTOR_IVA = 1.21
const MAX_EN_RESUMEN = 5

export const formVacio = (): FormReglaGratis => ({
  nombre: "",
  activo: true,
  tipo: "localidad",
  provincias: [],
  localidades: [],
  minimoModo: "sin_minimo",
  minimo: "",
})

const montoATexto = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(".", ","))

export function formDesdeRegla(r: ReglaGratisDto): FormReglaGratis {
  const tipo = r.destinos[0]?.tipo ?? "localidad"
  return {
    nombre: r.nombre,
    activo: r.activo,
    tipo,
    provincias: r.destinos.filter((d) => d.tipo === "provincia" && d.provinciaClave).map((d) => d.provinciaClave as string),
    localidades: r.destinos
      .filter((d) => d.tipo === "localidad" && d.georefId)
      .map((d) => ({ georefId: d.georefId as string, etiqueta: d.etiqueta ?? "", provinciaClave: d.provinciaClave, abreviaturas: d.abreviaturas.join(", ") })),
    minimoModo: r.minimo === null ? "sin_minimo" : "desde",
    minimo: r.minimo === null ? "" : montoATexto(r.minimo),
  }
}

/** Cuerpo para POST/PUT de /api/admin/envios/gratis (lo valida `validarReglaGratis`). */
export function payloadDeForm(f: FormReglaGratis) {
  const destinos =
    f.tipo === "pais"
      ? [{ tipo: "pais" as const }]
      : f.tipo === "provincia"
        ? f.provincias.map((provinciaClave) => ({ tipo: "provincia" as const, provinciaClave }))
        : f.localidades.map((l) => ({
            tipo: "localidad" as const,
            georefId: l.georefId,
            etiqueta: l.etiqueta,
            provinciaClave: l.provinciaClave,
            abreviaturas: l.abreviaturas
              .split(",")
              .map((a) => a.trim())
              .filter(Boolean),
          }))
  return { nombre: f.nombre, activo: f.activo, minimo: f.minimoModo === "desde" ? f.minimo : null, destinos }
}

const nombreProvincia = (clave: string | null): string => PROVINCIAS.find((p) => claveProvincia(p) === clave) ?? clave ?? ""

function listar(nombres: string[]): string {
  if (nombres.length <= 1) return nombres[0] ?? ""
  if (nombres.length > MAX_EN_RESUMEN) return `${nombres.slice(0, MAX_EN_RESUMEN).join(", ")} y ${nombres.length - MAX_EN_RESUMEN} más`
  return `${nombres.slice(0, -1).join(", ")} y ${nombres[nombres.length - 1]}`
}

/** "Todo el país" / "Buenos Aires y Córdoba" / "Mar del Plata y Batán". */
export function resumenDestinos(destinos: DestinoGratisDto[]): string {
  if (destinos.length === 0) return "Sin destinos"
  if (destinos.some((d) => d.tipo === "pais")) return "Todo el país"
  return listar(destinos.map((d) => (d.tipo === "provincia" ? nombreProvincia(d.provinciaClave) : nombreDeEtiqueta(d.etiqueta ?? ""))))
}

/** "Sin mínimo" / "Desde $X sin impuestos · ≈ $Y con IVA". */
export function textoMinimo(minimo: number | null): string {
  if (minimo === null) return "Sin mínimo"
  const conIva = Math.round(minimo * FACTOR_IVA * 100) / 100
  return `Desde ${formatearMonto(minimo)} sin impuestos · ≈ ${formatearMonto(conIva)} con IVA`
}

/** El mismo texto con lo que hay escrito en el form; null si el monto todavía no es válido. */
export function textoMinimoDeForm(f: FormReglaGratis): string | null {
  if (f.minimoModo === "sin_minimo") return textoMinimo(null)
  const t = f.minimo.trim()
  if (!/^\d+([.,]\d{1,2})?$/.test(t)) return null
  const n = Number(t.replace(",", "."))
  return n > 0 ? textoMinimo(n) : null
}
