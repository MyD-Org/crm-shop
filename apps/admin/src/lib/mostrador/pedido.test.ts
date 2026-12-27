import { describe, expect, it } from "vitest"
import { leerCantidad, subtotal, textoCompartir, total, validarEntradaPedido, type RenglonPedido } from "./pedido"

const r = (d: Partial<RenglonPedido> = {}): RenglonPedido => ({
  id: "1", cantidad: 1, nombre: "Térmica 20 A", codigo: "TM-20", barras: null, unidad: "unit", fotoUrl: null, stock: 5,
  precios: { lista: 100, transferencia_debito: 87.5, efectivo: 80, mayorista: 78 },
  ...d,
})
const sinEspacioDuro = (s: string) => s.replace(/\u00a0/g, " ")

describe("totales", () => {
  it("metros con decimales, sin arrastrar error de redondeo", () => {
    const cable = r({ cantidad: 12.5, unidad: "meter", precios: { lista: 1199.33, transferencia_debito: 1.1, efectivo: null, mayorista: 0.1 } })
    expect(subtotal(cable, "lista")).toBe(14991.63)
    expect(total([cable, r({ cantidad: 3 })], "transferencia_debito")).toBe(276.25)
    expect(total([r({ cantidad: 3, precios: { lista: 0.1, transferencia_debito: null, efectivo: null, mayorista: null } })], "lista")).toBe(0.3)
  })
  it("sin precio en una lista no hay total de esa lista", () => {
    expect(total([r(), r({ id: "2", precios: { lista: 5, transferencia_debito: null, efectivo: null, mayorista: null } })], "efectivo")).toBeNull()
  })
})

describe("leerCantidad", () => {
  it("coma o punto por metro; las unidades son enteras", () => {
    expect(leerCantidad("2,5", "meter")).toBe(2.5)
    expect(leerCantidad(" 12.25 ", "meter")).toBe(12.25)
    expect(leerCantidad("3", "unit")).toBe(3)
    expect(leerCantidad("2,5", "unit")).toBeNull()
    for (const mal of ["", "0", "-1", "1,234", "abc", "100000", "1e3"]) expect(leerCantidad(mal, "meter"), mal).toBeNull()
  })
})

describe("validarEntradaPedido", () => {
  const items = [{ id: "1", cantidad: 2 }]
  it("limpia el nombre e ignora los precios del cuerpo", () => {
    expect(validarEntradaPedido({ nombre: "  Juan   cables ", medio: "lista", items: [{ id: "1", cantidad: 2, precios: { lista: 1 } }] }))
      .toEqual({ nombre: "Juan cables", cliente: null, medio: "lista", items })
    expect(validarEntradaPedido({ medio: "efectivo", items })?.nombre).toBeNull()
  })
  it.each([
    [null],
    [{ medio: "otro", items }],
    [{ medio: "lista", items: [] }],
    [{ medio: "lista", items: [{ id: "1", cantidad: 0 }] }],
    [{ medio: "lista", items: [{ id: "1", cantidad: 1.234 }] }],
    [{ medio: "lista", items: [{ id: "1", cantidad: "2" }] }],
    [{ medio: "lista", items: [...items, ...items] }],
    [{ medio: "lista", items: [null] }],
    [{ medio: "lista", nombre: "x".repeat(61), items }],
  ])("rechaza %j", (body) => {
    expect(validarEntradaPedido(body)).toBeNull()
  })
})

describe("textoCompartir", () => {
  const renglones = [r({ cantidad: 2 })]
  it("códigos, cantidades y los dos totales; nunca el mayorista", () => {
    expect(sinEspacioDuro(textoCompartir({ titulo: "Pedido 14 · Juan", medio: "mayorista", renglones }))).toBe(
      "Pedido 14 · Juan\n\n• 2 unidades · Térmica 20 A (TM-20): $ 200,00\n\nTotal: $ 200,00\nCon transferencia o débito: $ 175,00",
    )
  })
  it("efectivo sólo si se eligió", () => {
    expect(sinEspacioDuro(textoCompartir({ titulo: "x", medio: "efectivo", renglones }))).toContain("En efectivo: $ 160,00")
    expect(textoCompartir({ titulo: "x", medio: "lista", renglones })).not.toContain("efectivo")
  })
})
