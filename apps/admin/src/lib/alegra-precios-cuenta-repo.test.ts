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
    expect(f).toEqual({ itemId: "900", tipo: "simple", estado: "active", precios: [{ idPriceList: "9", price: 777.5 }] })
    expect(JSON.stringify(f)).not.toContain("400")
  })
  it("un ítem inactivo en Alegra queda inactive; el tipo se conserva", () => {
    expect(filaDePrecios(item({ status: "inactive", tipo: "variante" } as Partial<AlegraProduct>))).toMatchObject({ estado: "inactive", tipo: "variante" })
  })
})
