import { describe, expect, it } from "vitest"
import type { AlegraProduct } from "./alegra"
import { aLiviano, deLiviano, desempaquetar, empaquetar, necesitaCompleto } from "./alegra-sync-cuenta-lectura"

const item = (over: Partial<AlegraProduct> = {}): AlegraProduct => ({
  alegraId: "10",
  code: "ABC-1",
  name: "Producto de prueba",
  description: "desc",
  categoryAlegraId: "3",
  prices: [{ idPriceList: "9", name: "general", price: 1000 }],
  stock: 4,
  status: "active",
  images: ["https://cdn.cliente.example/a.jpg"],
  brand: "Marca",
  ivaPorcentaje: 21,
  raw: { id: "10", price: [{ idPriceList: "9", price: 1000 }] },
  ...over,
})

describe("necesitaCompleto", () => {
  const activas = new Set(["abc-1", "v#rojo"])

  it("un simple con par activo en la principal va liviano; sin par, completo", () => {
    expect(necesitaCompleto(item(), activas)).toBe(false)
    expect(necesitaCompleto(item({ code: "OTRO" }), activas)).toBe(true)
  })

  it("los padres siempre completos (pueden ser ancla)", () => {
    expect(necesitaCompleto(item({ code: "ABC-1", tipo: "padre" }), activas)).toBe(true)
  })

  it("variantes por código#opción; sin código o sin opción no entran al pareo (livianos)", () => {
    expect(necesitaCompleto(item({ code: "V", tipo: "variante", varianteClave: "rojo" }), activas)).toBe(false)
    expect(necesitaCompleto(item({ code: "V", tipo: "variante", varianteClave: "azul" }), activas)).toBe(true)
    expect(necesitaCompleto(item({ code: "V", tipo: "variante", varianteClave: null }), activas)).toBe(false)
    expect(necesitaCompleto(item({ code: null }), activas)).toBe(false)
  })
})

describe("liviano", () => {
  it("conserva lo que usan el pareo, el stock y el resumen", () => {
    const v = item({ tipo: "variante", padreAlegraId: "20", varianteClave: "rojo" })
    const l = deLiviano(aLiviano(v))
    expect(l).toMatchObject({ alegraId: "10", code: "ABC-1", name: "Producto de prueba", stock: 4, ivaPorcentaje: 21, tipo: "variante", padreAlegraId: "20", varianteClave: "rojo" })
    expect(l.prices).toEqual([])
    expect(l.raw).toEqual({})
  })

  it("un ítem sin tipo sigue sin tipo (simple de antes de las variantes)", () => {
    const l = deLiviano(aLiviano(item()))
    expect(l.tipo).toBeUndefined()
    expect("varianteClave" in l).toBe(false)
  })
})

describe("bloques comprimidos", () => {
  it("ida y vuelta sin pérdida", () => {
    const b = { l: [aLiviano(item({ alegraId: "1" }))], f: [item({ alegraId: "2", name: "Ñandú — 220 V" })] }
    const s = empaquetar(b)
    expect(typeof s).toBe("string")
    expect(desempaquetar(s)).toEqual(b)
  })
})
