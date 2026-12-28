import { describe, expect, it } from "vitest"
import { encuadrar } from "./encuadre"

const FOTOS = { apaisada: { w: 1920, h: 1359 }, ancha: { w: 1920, h: 1080 }, vertical: { w: 880, h: 1168 }, panoramica: { w: 1920, h: 722 } }
const PANTALLAS = [[1180, 820], [820, 1180], [1440, 900], [390, 844], [1920, 1080]] as const

describe("encuadrar", () => {
  it.each(PANTALLAS.flatMap(([w, h]) => Object.keys(FOTOS).map((f) => [w, h, f as keyof typeof FOTOS] as const)))("%i×%i, %s: se ve entera y dentro de la pantalla", (w, h, f) => {
    for (const sola of [false, true]) {
      const c = encuadrar(w, h, FOTOS[f], sola)
      expect(c.w / c.h).toBeCloseTo(FOTOS[f].w / FOTOS[f].h, 1)
      expect(c.x).toBeGreaterThanOrEqual(0)
      expect(c.x + c.w).toBeLessThanOrEqual(w)
      expect(c.y + c.h).toBeLessThanOrEqual(h)
      // Nada debajo del encabezado.
      expect(c.y).toBeGreaterThanOrEqual(80)
    }
  })
  it("tablet acostada: el texto al costado; una panorámica, arriba y a todo el ancho", () => {
    expect(encuadrar(1180, 820, FOTOS.apaisada)).toMatchObject({ modo: "lado" })
    expect(encuadrar(1180, 820, FOTOS.apaisada).w).toBeGreaterThan(780)
    expect(encuadrar(1180, 820, FOTOS.panoramica)).toMatchObject({ modo: "arriba", w: 1180 })
  })
  it("de pie y en el celular: la foto arriba y lugar para leer debajo", () => {
    expect(encuadrar(820, 1180, FOTOS.apaisada)).toMatchObject({ modo: "arriba", w: 820 })
    const c = encuadrar(390, 844, FOTOS.vertical)
    expect(c.modo).toBe("arriba")
    expect(844 - c.y - c.h).toBeGreaterThanOrEqual(300)
  })
  it("sola es más grande que con texto", () => {
    expect(encuadrar(1180, 820, FOTOS.apaisada, true).w).toBeGreaterThan(encuadrar(1180, 820, FOTOS.apaisada).w)
  })
})
