import { describe, expect, it } from "vitest"
import { recorte, tinteBlanco } from "./motorLuz"

describe("recorte", () => {
  it("foto más ancha que la pantalla: pierde a los costados, según el foco", () => {
    const r = recorte({ w: 200, h: 100 }, [1, 0.5], 100, 100)
    expect(r).toEqual({ x: 0.5, y: 0, w: 0.5, h: 1 })
  })
  it("foto más alta: pierde arriba y abajo", () => {
    expect(recorte({ w: 100, h: 200 }, [0.5, 0], 100, 100)).toEqual({ x: 0, y: 0, w: 1, h: 0.5 })
  })
  it("misma proporción: se ve entera", () => expect(recorte({ w: 30, h: 20 }, [0.2, 0.9], 300, 200)).toMatchObject({ w: 1, h: 1 }))
})

describe("temperatura de color", () => {
  it("a la temperatura de la foto no cambia nada", () => expect(tinteBlanco(4000, 4000)).toEqual([1, 1, 1]))
  it("más cálida baja el azul; más fría lo sube", () => {
    expect(tinteBlanco(2000, 4000)[2]).toBeLessThan(0.4)
    expect(tinteBlanco(5000, 4000)[2]).toBeGreaterThan(1.1)
  })
})
