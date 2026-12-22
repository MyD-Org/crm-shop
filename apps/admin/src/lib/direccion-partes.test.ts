import { describe, expect, it } from "vitest"
import { separarDireccion } from "./direccion-partes"

describe("separarDireccion", () => {
  it.each([
    ["Av. Ejemplo 1234", "Av. Ejemplo", "1234"],
    ["Ejemplo N° 45", "Ejemplo", "45"],
    ["25 de Mayo 300", "25 de Mayo", "300"],
    ["Calle 12 345", "Calle 12", "345"],
    ["Ejemplo 1234, piso 2 depto B", "Ejemplo", "1234"],
    ["Ejemplo 1234 piso 2", "Ejemplo", "1234"],
    ["Ejemplo 1234 entre Uno y Dos", "Ejemplo", "1234"],
    ["Calle 12", "Calle 12", ""],
    ["Ruta 88", "Ruta 88", ""],
    ["Ejemplo sin número", "Ejemplo sin número", ""],
    ["", "", ""],
  ])("%s", (entrada, calle, altura) => {
    expect(separarDireccion(entrada)).toEqual({ calle, altura })
  })
  it("sin dirección", () => {
    expect(separarDireccion(null)).toEqual({ calle: "", altura: "" })
  })
})
