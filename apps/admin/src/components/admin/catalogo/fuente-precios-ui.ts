import type { StepItem, StepState } from "@myd-org/ui"
import type { EstadoCuentaFuente } from "@/lib/precios-fuente-modo"
import type { ResumenFuente } from "@/lib/precios-fuente-tiendas"
import { TEXTOS } from "./precios-online-textos"

// Partes puras de la solapa Listas (precios-desde-listas-alegra): los pasos de cada tienda para
// usar los precios de Alegra, la acción que toca ahora y los textos que dependen del modo de cada
// tienda. Sin pintar: las usan FuentePreciosPanel, ListasPrecioPanel y PreciosOnlinePanel.

const T = TEXTOS.fuentePanel

/** Acción primaria de la tienda: el primer paso que falta (null = nada que hacer). */
export type AccionFuente = "vincular" | "preparar" | "informe" | "activar"

export interface Vinculadas {
  n: number
  total: number
}

const num = (n: number) => n.toLocaleString("es-AR")

/**
 * Checklist de la tienda: (1) listas vinculadas, (2) precios de Alegra preparados, (3) informe de
 * comparación aprobado, (4) precios de Alegra activos. El primer paso sin completar es el actual.
 * La acción primaria sólo existe en `calculo`. `fecha` formatea el ISO de la aprobación.
 */
export function pasosTienda(
  c: Pick<EstadoCuentaFuente, "modo" | "sombra" | "informeAprobadoAt">,
  vinculadas: Vinculadas,
  fecha: (iso: string) => string,
): { pasos: StepItem[]; accion: AccionFuente | null } {
  const sombra = c.sombra
  const preparado = sombra !== null && !sombra.pendiente
  const hechos = [
    vinculadas.total > 0 && vinculadas.n >= vinculadas.total,
    preparado,
    c.informeAprobadoAt !== null,
    c.modo === "alegra",
  ]
  const etiquetas = [
    T.pasoVinculadas(vinculadas.n, vinculadas.total),
    preparado ? T.pasoPreparados : sombra?.pendiente ? T.pasoPreparando(num(sombra.procesados), num(sombra.total)) : T.pasoSinPreparar,
    T.pasoInforme(c.informeAprobadoAt ? fecha(c.informeAprobadoAt) : null),
    T.pasoActivo(c.modo === "alegra"),
  ]
  const actual = hechos.indexOf(false)
  const pasos = etiquetas.map((label, i): StepItem => {
    const state: StepState = hechos[i] ? "done" : i === actual ? "current" : "pending"
    return { label, state }
  })
  const acciones: AccionFuente[] = ["vincular", "preparar", "informe", "activar"]
  return { pasos, accion: c.modo === "calculo" && actual >= 0 ? acciones[actual] : null }
}

/** Texto de arriba de Precios online: el de siempre si todas usan el cálculo; si no, qué usa cada tienda. */
export function textoFuenteGeneral(r: Pick<ResumenFuente, "tiendas"> | null): string {
  const enAlegra = (r?.tiendas ?? []).filter((t) => t.modo === "alegra")
  if (!r || enAlegra.length === 0) return TEXTOS.ayudaGeneral
  const enCalculo = r.tiendas.filter((t) => t.modo === "calculo").map((t) => t.tienda)
  return [
    ...enAlegra.map((t) => TEXTOS.fuenteTiendas.vendeAlegra(t.tienda, t.cuentaNombre)),
    ...(enCalculo.length > 0 ? [TEXTOS.fuenteTiendas.vendeCalculo(enCalculo)] : []),
  ].join(" ")
}

/** Tiendas (principal + secundarias configuradas) que usan el cálculo, y si nadie lo usa. */
export function usoDelCalculo(cuentas: readonly { tienda: string; principal: boolean; configurada: boolean; modo: "calculo" | "alegra" }[]): {
  tiendas: string[]
  algunaEnAlegra: boolean
  sinUso: boolean
} {
  const tiendas = cuentas.filter((c) => c.principal || c.configurada)
  const enCalculo = tiendas.filter((c) => c.modo === "calculo").map((c) => c.tienda)
  return { tiendas: enCalculo, algunaEnAlegra: tiendas.some((c) => c.modo === "alegra"), sinUso: tiendas.length > 0 && enCalculo.length === 0 }
}
