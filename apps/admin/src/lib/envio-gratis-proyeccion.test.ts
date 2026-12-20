import { describe, it, expect } from "vitest"
import { proyectarReglasGratis, type ReglaParaProyectar } from "@/lib/envio-gratis-proyeccion"

// Proyección D9 (change `envio-gratis-por-zona`, R1): reglas → columnas viejas de `reglas_venta`
// que sigue leyendo el Shop hasta R2. Conservadora: nunca promete gratis de más.

const r = (activo: boolean, minimo: number | null, destinos: ReglaParaProyectar["destinos"]): ReglaParaProyectar => ({ activo, minimo, destinos })
const pais = { tipo: "pais" as const, provinciaClave: null }
const prov = (c: string) => ({ tipo: "provincia" as const, provinciaClave: c })
const loc = (c: string) => ({ tipo: "localidad" as const, provinciaClave: c })

const APAGADO = { gratisActivo: false, alcance: null, provincias: [], minimoModo: null, minimo: null }

describe("proyectarReglasGratis", () => {
  it("sin reglas → gratis apagado", () => {
    expect(proyectarReglasGratis([])).toEqual(APAGADO)
  })

  it("regla activa con país → alcance país con su mínimo", () => {
    expect(proyectarReglasGratis([r(true, 50000, [pais]), r(true, 10, [prov("cordoba")])])).toEqual({
      gratisActivo: true,
      alcance: "pais",
      provincias: [],
      minimoModo: "desde",
      minimo: 50000,
    })
    expect(proyectarReglasGratis([r(true, null, [pais])])).toMatchObject({ alcance: "pais", minimoModo: "sin_minimo", minimo: null })
  })

  it("provincias: unión y el MAYOR mínimo", () => {
    expect(proyectarReglasGratis([r(true, 30000, [prov("cordoba")]), r(true, 80000, [prov("buenosaires"), prov("santafe")])])).toEqual({
      gratisActivo: true,
      alcance: "provincias",
      provincias: ["cordoba", "buenosaires", "santafe"],
      minimoModo: "desde",
      minimo: 80000,
    })
  })

  it("una regla sin mínimo junto a otra con mínimo → rige el mínimo; sin_minimo sólo si todas lo son", () => {
    expect(proyectarReglasGratis([r(true, null, [prov("cordoba")]), r(true, 40000, [prov("salta")])])).toMatchObject({ minimoModo: "desde", minimo: 40000 })
    expect(proyectarReglasGratis([r(true, null, [prov("cordoba")]), r(true, null, [prov("salta")])])).toMatchObject({ minimoModo: "sin_minimo", minimo: null })
  })

  it("reglas inactivas no cuentan", () => {
    expect(proyectarReglasGratis([r(false, null, [pais]), r(false, 1, [prov("cordoba")])])).toEqual(APAGADO)
  })

  it("sólo localidades → apagado (el Shop viejo no las conoce)", () => {
    expect(proyectarReglasGratis([r(true, 82644.63, [loc("buenosaires")])])).toEqual(APAGADO)
  })

  it("agregar una regla de Mar del Plata no cambia la proyección", () => {
    const base = [r(true, 50000, [prov("buenosaires")])]
    expect(proyectarReglasGratis([...base, r(true, 82644.63, [loc("buenosaires")])])).toEqual(proyectarReglasGratis(base))
  })
})
