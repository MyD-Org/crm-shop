import { describe, expect, it } from "vitest"
import type { TiendaFuente } from "@/lib/precios-fuente-tiendas"
import { pasosTienda, textoFuenteGeneral, usoDelCalculo } from "./fuente-precios-ui"
import { TEXTOS, enumerar } from "./precios-online-textos"

// Solapa Listas: pasos de cada tienda, acción primaria y textos según el modo de las tiendas.

const fecha = (iso: string) => `F(${iso})`
const cuenta = (o: Partial<Parameters<typeof pasosTienda>[0]> = {}) => ({
  modo: "calculo" as const,
  sombra: { pendiente: false, procesados: 10, total: 10, completaAt: "2026-12-01T00:00:00.000Z" },
  informeAprobadoAt: null,
  ...o,
})
const estados = (r: ReturnType<typeof pasosTienda>) => r.pasos.map((p) => p.state)

describe("pasosTienda", () => {
  it("faltan vínculos: el paso 1 es el actual y la acción es vincular", () => {
    const r = pasosTienda(cuenta(), { n: 2, total: 3 }, fecha)
    expect(estados(r)).toEqual(["current", "done", "pending", "pending"])
    expect(r.accion).toBe("vincular")
    expect(r.pasos[0].label).toBe("Listas vinculadas: 2 de 3 listas web activas")
  })

  it("precios preparándose: muestra el avance; sin sombra, sin preparar", () => {
    const r = pasosTienda(cuenta({ sombra: { pendiente: true, procesados: 1200, total: 28000, completaAt: null } }), { n: 3, total: 3 }, fecha)
    expect(r.accion).toBe("preparar")
    expect(r.pasos[1]).toEqual({ label: "Preparando precios de Alegra… 1.200 de 28.000", state: "current" })
    expect(pasosTienda(cuenta({ sombra: null }), { n: 3, total: 3 }, fecha).pasos[1].label).toBe("Precios de Alegra sin preparar")
  })

  it("sin informe aprobado → ver informe; aprobado → pasar a precios de Alegra", () => {
    expect(pasosTienda(cuenta(), { n: 3, total: 3 }, fecha).accion).toBe("informe")
    const r = pasosTienda(cuenta({ informeAprobadoAt: "2026-12-02" }), { n: 3, total: 3 }, fecha)
    expect(r.accion).toBe("activar")
    expect(estados(r)).toEqual(["done", "done", "done", "current"])
    expect(r.pasos[2].label).toBe("Informe de comparación aprobado el F(2026-12-02)")
  })

  it("en Alegra: sin acción primaria, el último paso completo", () => {
    const r = pasosTienda(cuenta({ modo: "alegra", informeAprobadoAt: "2026-12-02" }), { n: 3, total: 3 }, fecha)
    expect(r.accion).toBeNull()
    expect(estados(r)).toEqual(["done", "done", "done", "done"])
    expect(r.pasos[3].label).toBe("Precios de Alegra activos")
  })

  it("sin listas web activas el paso 1 no está completo", () => {
    expect(pasosTienda(cuenta(), { n: 0, total: 0 }, fecha).accion).toBe("vincular")
  })
})

const tienda = (t: Partial<TiendaFuente>): TiendaFuente => ({
  cuentaId: "p",
  cuenta: "principal",
  cuentaNombre: "Iguazú",
  tienda: "Central LED",
  principal: true,
  modo: "calculo",
  sitioOrigen: "https://central.cliente.example",
  stockSoloPropio: false,
  sucursalesPropias: [],
  ...t,
})
const central = tienda({})
const luz = tienda({ cuentaId: "m", cuenta: "mdp", cuentaNombre: "Mar del Plata", tienda: "Luz Atlántica", principal: false })

describe("textoFuenteGeneral", () => {
  it("todas en cálculo (o sin datos): el texto de siempre", () => {
    expect(textoFuenteGeneral({ tiendas: [central, luz] })).toBe(TEXTOS.ayudaGeneral)
    expect(textoFuenteGeneral(null)).toBe(TEXTOS.ayudaGeneral)
  })

  it("alguna en Alegra: qué usa cada tienda", () => {
    expect(textoFuenteGeneral({ tiendas: [central, { ...luz, modo: "alegra" }] })).toBe(
      "Luz Atlántica vende con los precios de las listas de Alegra Mar del Plata. Central LED vende con los precios calculados por el CRM (costo × coeficiente).",
    )
    expect(textoFuenteGeneral({ tiendas: [{ ...central, modo: "alegra" }, { ...luz, modo: "alegra" }] })).toBe(
      "Central LED vende con los precios de las listas de Alegra Iguazú. Luz Atlántica vende con los precios de las listas de Alegra Mar del Plata.",
    )
    expect(TEXTOS.fuenteTiendas.vendeCalculo(["A", "B", "C"])).toBe("A, B y C venden con los precios calculados por el CRM (costo × coeficiente).")
    expect(enumerar(["A"])).toBe("A")
  })
})

describe("usoDelCalculo", () => {
  const c = (tienda: string, modo: "calculo" | "alegra", principal = false, configurada = true) => ({ tienda, modo, principal, configurada })
  it("cuenta sólo las tiendas (principal y secundarias configuradas)", () => {
    expect(usoDelCalculo([c("Central LED", "calculo", true, false), c("Luz Atlántica", "alegra"), c("Sin tienda", "calculo", false, false)])).toEqual({
      tiendas: ["Central LED"],
      algunaEnAlegra: true,
      sinUso: false,
    })
    expect(usoDelCalculo([c("Central LED", "alegra", true), c("Luz Atlántica", "alegra")]).sinUso).toBe(true)
    expect(usoDelCalculo([])).toEqual({ tiendas: [], algunaEnAlegra: false, sinUso: false })
  })
})
