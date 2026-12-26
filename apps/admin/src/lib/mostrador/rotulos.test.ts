import { describe, expect, it } from "vitest"
import { antiguedad, filasDeListas, porcentaje, precio, stockTexto } from "./rotulos"

const limpio = (s: string) => s.replace(/\s/g, " ")

describe("precio y porcentaje", () => {
  it("pesos con dos decimales; sin precio lo dice", () => {
    expect(limpio(precio(27076.92))).toBe("$ 27.076,92")
    expect(precio(null)).toBe("Sin precio")
  })
  it("el descuento lleva el signo menos y coma decimal", () => {
    expect(porcentaje(12.5)).toBe("−12,5 %")
    expect(porcentaje(20)).toBe("−20 %")
    expect(porcentaje(null)).toBeNull()
  })
})

describe("stock", () => {
  it("sin dato no es cero", () => {
    expect(stockTexto(null, "unit")).toBe("—")
    expect(stockTexto(0, "unit")).toBe("0 unidades")
  })
  it("con la unidad del producto", () => {
    expect(stockTexto(1, "unit")).toBe("1 unidad")
    expect(stockTexto(1416, "unit")).toBe("1.416 unidades")
    expect(stockTexto(416.5, "meter")).toBe("416,5 m")
    expect(stockTexto(3, "box")).toBe("3")
  })
})

describe("antiguedad", () => {
  const ahora = new Date("2026-12-26T18:00:00Z")
  it("hoy con la hora de Argentina", () => {
    expect(antiguedad("2026-12-26T13:40:00Z", ahora)).toEqual({ texto: "Actualizado hoy 10:40", viejo: false })
  })
  it("otro día con la fecha; avisa pasadas las 24 horas", () => {
    expect(antiguedad("2026-12-26T01:00:00Z", ahora)).toEqual({ texto: "Actualizado el 25/12 22:00", viejo: false })
    expect(antiguedad("2026-12-24T13:40:00Z", ahora)).toEqual({ texto: "Actualizado el 24/12 10:40", viejo: true })
  })
  it("sin fecha no hay rótulo", () => {
    expect(antiguedad(null, ahora)).toBeNull()
  })
})

describe("filasDeListas", () => {
  it("las cuatro en orden, sólo con el descuento que corresponde", () => {
    const filas = filasDeListas({
      lista: 100,
      transferenciaDebito: { monto: 87.5, descuentoPct: 12.5 },
      efectivo: { monto: 80, descuentoPct: 20 },
      mayorista: null,
    })
    expect(filas.map((f) => [f.rotulo, f.monto, f.descuentoPct])).toEqual([
      ["Precio de lista", 100, null],
      ["Transferencia o débito", 87.5, 12.5],
      ["Efectivo", 80, 20],
      ["Mayorista", null, null],
    ])
  })
})
