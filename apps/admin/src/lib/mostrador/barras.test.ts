import { describe, expect, it } from "vitest"
import { codigoAsociable, normalizarCodigoBarras } from "./barras"

// Códigos inventados, con dígito verificador GS1 válido.
describe("normalizarCodigoBarras", () => {
  it("EAN-13 y EAN-8 quedan igual", () => {
    expect(normalizarCodigoBarras("2000000000015")).toEqual({ codigo: "2000000000015", tipo: "unidad" })
    expect(normalizarCodigoBarras("20000004")).toEqual({ codigo: "20000004", tipo: "unidad" })
  })

  it("UPC-A (12) se completa a 13 con un cero", () => {
    expect(normalizarCodigoBarras("200000000004")).toEqual({ codigo: "0200000000004", tipo: "unidad" })
  })

  it("14 dígitos con cero inicial es la unidad en 13", () => {
    expect(normalizarCodigoBarras("02000000000015")).toEqual({ codigo: "2000000000015", tipo: "unidad" })
  })

  it("14 dígitos con indicador 1 a 8 es un bulto", () => {
    expect(normalizarCodigoBarras("12000000000012")).toEqual({ codigo: "12000000000012", tipo: "bulto" })
  })

  it("14 dígitos con indicador 9 (medida variable) no se acepta", () => {
    expect(normalizarCodigoBarras("92000000000018")).toBeNull()
  })

  it("dígito verificador incorrecto: no se acepta", () => {
    expect(normalizarCodigoBarras("2000000000016")).toBeNull()
    expect(normalizarCodigoBarras("20000005")).toBeNull()
    expect(normalizarCodigoBarras("200000000005")).toBeNull()
    expect(normalizarCodigoBarras("12000000000013")).toBeNull()
  })

  it("numérico de otro largo no es un código de barras", () => {
    for (const c of ["1234", "123456", "1234567890", "123456789012345"]) expect(normalizarCodigoBarras(c), c).toBeNull()
  })

  it("recorta espacios", () => {
    expect(normalizarCodigoBarras("  2000000000015\n")).toEqual({ codigo: "2000000000015", tipo: "unidad" })
  })

  it("alfanumérico de 4 a 48: en mayúsculas, tipo texto", () => {
    expect(normalizarCodigoBarras("ab-123/x.z")).toEqual({ codigo: "AB-123/X.Z", tipo: "texto" })
    expect(normalizarCodigoBarras("a".repeat(48))).toEqual({ codigo: "A".repeat(48), tipo: "texto" })
  })

  it("alfanumérico demasiado corto o largo, con espacios, URL o vacío: no se acepta", () => {
    for (const c of ["ab1", "a".repeat(49), "abc 123", "https://tienda.example/producto/1", "", "   ", "----"]) {
      expect(normalizarCodigoBarras(c), c).toBeNull()
    }
  })

  it("es idempotente sobre su propia salida", () => {
    for (const c of ["200000000004", "02000000000015", "12000000000012", "ab-12"]) {
      const uno = normalizarCodigoBarras(c)!
      expect(normalizarCodigoBarras(uno.codigo)).toEqual(uno)
    }
  })
})

describe("codigoAsociable", () => {
  it("un código de barras, normalizado", () => {
    expect(codigoAsociable("200000000004")).toEqual({ codigo: "0200000000004", tipo: "unidad" })
    expect(codigoAsociable("12000000000012")?.tipo).toBe("bulto")
  })

  it("también las numeraciones propias de un fabricante", () => {
    for (const c of ["123456", "1234567890", "2000000000016", "ab+12/3"]) {
      expect(codigoAsociable(` ${c} `), c).toEqual({ codigo: c.toUpperCase(), tipo: "texto" })
    }
  })

  it("no un nombre, algo muy corto ni signos sueltos", () => {
    for (const c of ["", "123", "cable 2,5", "----", "9".repeat(65)]) expect(codigoAsociable(c), c).toBeNull()
  })

  it("es idempotente", () => {
    for (const c of ["200000000004", "123456", "ab+12"]) expect(codigoAsociable(codigoAsociable(c)!.codigo)).toEqual(codigoAsociable(c))
  })
})
