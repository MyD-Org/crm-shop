import { describe, expect, it } from "vitest"
import { repartir } from "./haces"

const luz = (id: number, orientable: boolean) => ({ id, orientable })
const ids = (l: { id: number }[]) => l.map((x) => x.id)

describe("qué luces dan sombra", () => {
  it("si alcanza, todas", () => expect(repartir([luz(1, false), luz(2, true)], 8).sin).toEqual([]))
  it("primero las orientables, y ninguna se pierde ni se junta", () => {
    const r = repartir([luz(1, false), luz(2, true), luz(3, false), luz(4, true)], 3)
    expect([ids(r.con), ids(r.sin)]).toEqual([[2, 4, 1], [3]])
  })
  it("sumar una luz no cambia cuáles eran las primeras", () => {
    const luces = Array.from({ length: 9 }, (_, i) => luz(i, true))
    expect(ids(repartir([...luces, luz(9, true)], 8).con)).toEqual(ids(repartir(luces, 8).con))
  })
})
