import { describe, it, expect } from "vitest"
import type { AlegraProduct } from "./alegra"
import { filaDePrecios } from "./alegra-precios-cuenta-repo"

// Fila del espejo de precios de una cuenta secundaria (0111): sin costo, precios {idPriceList, price}.

const item = (over: Partial<AlegraProduct> = {}): AlegraProduct =>
  ({
    alegraId: "900",
    code: "AAA",
    name: "Producto AAA",
    description: null,
    categoryAlegraId: null,
    prices: [{ idPriceList: "9", name: "general", price: 777.5 }],
    stock: 1,
    status: "active",
    images: [],
    brand: null,
    ivaPorcentaje: 21,
    costo: 400,
    raw: {},
    ...over,
  }) as AlegraProduct

describe("filaDePrecios", () => {
  it("guarda id de lista y precio, nunca el costo ni el nombre de la lista", () => {
    const f = filaDePrecios(item())
    expect(f).toEqual({
      itemId: "900",
      tipo: "simple",
      estado: "active",
      precios: [{ idPriceList: "9", price: 777.5 }],
      ivaPorcentaje: 21,
      unidad: null,
      codigoBarras: null,
    })
    expect(JSON.stringify(f)).not.toContain("400")
  })
  it("un ítem inactivo en Alegra queda inactive; el tipo se conserva", () => {
    expect(filaDePrecios(item({ status: "inactive", tipo: "variante" } as Partial<AlegraProduct>))).toMatchObject({ estado: "inactive", tipo: "variante" })
  })
  it("guarda IVA, unidad y el código de barras normalizado", () => {
    expect(filaDePrecios(item({ unidad: "meter", codigoBarras: "200000000004" }))).toMatchObject({
      ivaPorcentaje: 21,
      unidad: "meter",
      codigoBarras: "0200000000004",
    })
  })
  it("IVA 0 se conserva; sin IVA o con un código que no vale queda null", () => {
    expect(filaDePrecios(item({ ivaPorcentaje: 0 })).ivaPorcentaje).toBe(0)
    expect(filaDePrecios(item({ ivaPorcentaje: null, codigoBarras: "1234" }))).toMatchObject({ ivaPorcentaje: null, codigoBarras: null })
  })
})
