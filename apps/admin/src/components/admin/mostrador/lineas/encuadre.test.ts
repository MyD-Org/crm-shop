import { describe, expect, it } from "vitest"
import { encuadrar } from "./encuadre"

describe("encuadrar", () => {
  const apaisada = { w: 1920, h: 1080 }
  const vertical = { w: 880, h: 1168 }
  it("tablet acostada: una apaisada llena la pantalla", () => expect(encuadrar(1180, 820, apaisada)).toEqual({ w: 1180, h: 820, modo: "entera" }))
  it("tablet acostada: una vertical va al costado, casi entera", () => {
    const c = encuadrar(1180, 820, vertical)
    expect(c.modo).toBe("lado")
    expect(c.w).toBeLessThan(700)
  })
  it("celular: una apaisada va arriba y una vertical llena la pantalla", () => {
    expect(encuadrar(390, 844, apaisada)).toMatchObject({ w: 390, modo: "arriba" })
    expect(encuadrar(390, 844, vertical).modo).toBe("entera")
  })
})
