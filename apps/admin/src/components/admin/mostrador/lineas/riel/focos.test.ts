import { describe, expect, it } from "vitest"
import { agrupar, type Foco } from "./focos"

const foco = (x: number, grados = 90, w = 10): Foco => ({ p: [x, 2.7, 0], d: [0, -1, 0], grados, w })

describe("agrupar focos", () => {
  it("si alcanzan, quedan como están", () => expect(agrupar([foco(0), foco(1)], 4)).toHaveLength(2))
  it("junta las más cercanas y no pierde potencia", () => {
    const r = agrupar([foco(0), foco(0.2), foco(3)], 2)
    expect(r.map((f) => f.p[0])).toEqual([0.1, 3])
    expect(r.reduce((s, f) => s + f.w, 0)).toBe(30)
  })
  it("prefiere no mezclar una puntual con una difusa", () => {
    const r = agrupar([foco(0, 90), foco(0.1, 24), foco(1, 90)], 2)
    expect(r.map((f) => f.grados)).toEqual([90, 24])
  })
})
