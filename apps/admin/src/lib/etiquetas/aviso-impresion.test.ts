import { describe, expect, it } from "vitest"
import { lugaresVacios, textoSinEtiqueta, textoVacios } from "./aviso-impresion"

describe("aviso antes de imprimir", () => {
  it("lugares vacíos por fila (29x20) y por hoja (100x150)", () => {
    expect(lugaresVacios("precio-29x20", 7)).toBe(2)
    expect(lugaresVacios("codigos-29x20", 6)).toBe(0)
    expect(lugaresVacios("precio-4up", 10)).toBe(2)
    expect(lugaresVacios("qr-6up", 7)).toBe(5)
    expect(lugaresVacios("qr-6up", 0)).toBe(0)
    expect(lugaresVacios("grande", 3)).toBe(0)
  })

  it("textos en usted", () => {
    expect(textoVacios("precio-4up", 2)).toBe(
      "Quedan 2 lugares vacíos en la última hoja. Si desea completarla, cancele y agregue más productos a la lista.",
    )
    expect(textoVacios("precio-29x20", 1)).toMatch(/^Queda 1 lugar vacío en la última fila/)
    expect(textoVacios("precio-29x20", 0)).toBeNull()
    const o = { alegraId: "1", nombre: "Lámpara", motivo: "x" }
    expect(textoSinEtiqueta([o, o], "Luz Atlántica")).toBe("2 productos quedan sin etiqueta en Luz Atlántica:")
    expect(textoSinEtiqueta([o], null)).toBe("1 producto queda sin etiqueta:")
    expect(textoSinEtiqueta([], "x")).toBeNull()
  })
})
