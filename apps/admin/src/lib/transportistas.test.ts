import { describe, expect, it } from "vitest"
import { leerConfigTransportista, transportistaPorId, validarTransportista } from "./transportistas"

const base = { proveedor: "correo-argentino", sucursalOrigen: "mdp", servicios: ["CP"], entregas: ["sucursal", "domicilio"] }

describe("validarTransportista", () => {
  it("un alta mínima nace inactiva, sin recargo y con envío gratis encendido", () => {
    expect(validarTransportista(base)).toEqual({
      ok: true,
      valor: {
        proveedor: "correo-argentino", sucursalOrigen: "mdp", servicios: ["CP"], entregas: ["domicilio", "sucursal"],
        recargoPct: 0, recargoFijo: 0, activo: false, orden: 10, gratisAplica: true, itemAlegraId: null, itemAlegraIva: 21,
      },
    })
  })
  it("activar exige el ítem de Alegra", () => {
    expect(validarTransportista({ ...base, activo: true })).toMatchObject({ ok: false, campo: "itemAlegraId" })
    expect(validarTransportista({ ...base, activo: true, itemAlegraId: "9001" })).toMatchObject({ ok: true })
  })
  it("acepta recargos con coma y rechaza los que no son números", () => {
    expect(validarTransportista({ ...base, recargoPct: "7,5", recargoFijo: "500" })).toMatchObject({ valor: { recargoPct: 7.5, recargoFijo: 500 } })
    expect(validarTransportista({ ...base, recargoPct: "abc" })).toMatchObject({ ok: false, campo: "recargoPct" })
    expect(validarTransportista({ ...base, recargoPct: -1 })).toMatchObject({ ok: false, campo: "recargoPct" })
  })
  it.each([
    ["proveedor", { proveedor: "otro" }],
    ["sucursalOrigen", { sucursalOrigen: " " }],
    ["servicios", { servicios: ["XX"] }],
    ["servicios", { servicios: [] }],
    ["entregas", { entregas: ["dron"] }],
    ["itemAlegraIva", { itemAlegraIva: 200 }],
  ])("rechaza %s inválido", (campo, over) => {
    expect(validarTransportista({ ...base, ...over })).toMatchObject({ ok: false, campo })
  })
})

it("leerConfigTransportista descarta lo que no entiende", () => {
  expect(leerConfigTransportista({ servicios: ["ZZ"], entregas: "x", recargoPct: "5" }, transportistaPorId("correo-argentino"))).toEqual({
    servicios: [], entregas: [], recargoPct: 0, recargoFijo: 0,
  })
})
