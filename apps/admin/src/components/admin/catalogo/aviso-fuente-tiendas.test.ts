import { describe, expect, it } from "vitest"
import { resumirFuente, type TiendaFuente } from "@/lib/precios-fuente-tiendas"
import { lineasAviso } from "./aviso-fuente-tiendas"

// Avisos "Los precios de <tienda> salen de Alegra <cuenta>" según el modo de cada tienda (E6).

const tienda = (t: Partial<TiendaFuente>): TiendaFuente => ({
  cuentaId: "c",
  cuenta: "principal",
  cuentaNombre: "Iguazú",
  tienda: "Central Led",
  principal: true,
  modo: "calculo",
  sitioOrigen: null,
  stockSoloPropio: false,
  sucursalesPropias: [],
  ...t,
})
const central = tienda({})
const luz = tienda({ cuentaId: "m", cuenta: "mdp", cuentaNombre: "Mar del Plata", tienda: "Luz Atlántica", principal: false, sitioOrigen: "https://luz.cliente.example" })

describe("lineasAviso", () => {
  it("todas en cálculo (hoy): nada que avisar en ninguna pantalla", () => {
    const r = resumirFuente([central, luz])
    for (const c of ["calculo", "campanias", "medios"] as const) expect(lineasAviso(r, c)).toBeNull()
    expect(lineasAviso(null, "calculo")).toBeNull()
  })

  it("una tienda en Alegra: su aviso y a quién afecta el cálculo", () => {
    const r = resumirFuente([central, { ...luz, modo: "alegra" }])
    expect(lineasAviso(r, "calculo")).toEqual({
      avisos: ["Los precios de Luz Atlántica salen de Alegra Mar del Plata."],
      extra: "Los coeficientes, ajustes y costos retenidos sólo cambian los precios de Central Led.",
      bloqueado: false,
    })
    expect(lineasAviso(r, "campanias")?.extra).toBe("Las campañas y los cupones se aplican también sobre esos precios.")
    expect(lineasAviso(r, "medios")?.extra).toBe("Los medios de pago y las cuotas se aplican sobre esos precios.")
  })

  it("todas en Alegra: bloqueado sólo en las pantallas del cálculo", () => {
    const r = resumirFuente([{ ...central, modo: "alegra" }, { ...luz, modo: "alegra" }])
    expect(lineasAviso(r, "calculo")).toMatchObject({ bloqueado: true, extra: null })
    expect(lineasAviso(r, "calculo")?.avisos).toHaveLength(2)
    expect(lineasAviso(r, "campanias")?.bloqueado).toBe(false)
    expect(lineasAviso(r, "medios")?.bloqueado).toBe(false)
  })
})
