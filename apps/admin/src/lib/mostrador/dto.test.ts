import { describe, expect, it } from "vitest"
import { fotosDeProducto, promoVigente, valorAtributo } from "./dto"

const BASE = "https://fotos.example"
const foto = (id: string, w: number) => ({ key: `productos/t/1/${id}-${w}.webp`, w })

describe("fotosDeProducto", () => {
  const url = (archivo: string) => `${BASE}/productos/t/1/${archivo}.webp`

  it("todas las fotos en su orden, cada una con su medida chica, media y grande", () => {
    expect(fotosDeProducto([foto("a", 800), foto("a", 320), foto("a", 1600), foto("b", 1600), foto("b", 320)], BASE)).toEqual([
      { chica: url("a-320"), media: url("a-800"), grande: url("a-1600") },
      { chica: url("b-320"), media: url("b-1600"), grande: url("b-1600") },
    ])
  })
  it("con una sola medida, las tres son la misma", () => {
    expect(fotosDeProducto([foto("a", 320)], BASE)).toEqual([{ chica: url("a-320"), media: url("a-320"), grande: url("a-320") }])
  })
  it("sin fotos o sin base pública, ninguna", () => {
    expect(fotosDeProducto([], BASE)).toEqual([])
    expect(fotosDeProducto(null, BASE)).toEqual([])
    expect(fotosDeProducto([foto("a", 320)], null)).toEqual([])
  })
})

describe("promoVigente", () => {
  const ahora = new Date("2030-05-10T12:00:00Z")
  const e = (pct: number, inicio: string, fin: string) => ({ pct, inicio, fin })
  it("la primera que está corriendo (la que empezó primero)", () => {
    const entradas = [
      e(30, "2030-04-01T00:00:00Z", "2030-04-02T00:00:00Z"),
      e(10, "2030-05-01T00:00:00Z", "2030-05-20T00:00:00Z"),
      e(15, "2030-05-02T00:00:00Z", "2030-05-30T00:00:00Z"),
    ]
    expect(promoVigente(entradas, ahora)).toEqual({ pct: 10, hasta: "2030-05-20T00:00:00.000Z" })
  })
  it("ni las futuras, ni las terminadas, ni datos rotos", () => {
    expect(promoVigente([e(10, "2030-06-01T00:00:00Z", "2030-06-02T00:00:00Z")], ahora)).toBeNull()
    expect(promoVigente([e(10, "x", "y"), e(0, "2030-05-01T00:00:00Z", "2030-05-20T00:00:00Z")], ahora)).toBeNull()
    expect(promoVigente(null, ahora)).toBeNull()
  })
})

describe("valorAtributo", () => {
  it("el texto manda; el número va con coma decimal", () => {
    expect(valorAtributo("85-265", "220")).toBe("85-265")
    expect(valorAtributo(null, "2.50")).toBe("2,5")
    expect(valorAtributo(null, "6500")).toBe("6500")
  })
})
