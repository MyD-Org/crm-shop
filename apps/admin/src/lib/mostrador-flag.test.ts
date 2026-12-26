import { beforeEach, describe, expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({
  flag: true as boolean | "falla",
  activa: true as boolean | "falla",
  consultas: 0,
}))

vi.mock("@/lib/flags", () => ({
  mostradorFlag: async () => {
    if (state.flag === "falla") throw new Error("sin flags")
    return state.flag
  },
}))
vi.mock("@/lib/mostrador/config-repo", () => ({
  hayConfigActiva: async () => {
    state.consultas++
    if (state.activa === "falla") throw new Error("sin base")
    return state.activa
  },
}))

import { mostradorHabilitado } from "./mostrador-flag"

describe("mostradorHabilitado", () => {
  beforeEach(() => {
    state.flag = true
    state.activa = true
    state.consultas = 0
  })

  it("exige el flag Y una configuración activa", async () => {
    expect(await mostradorHabilitado("t1")).toBe(true)
    state.activa = false
    expect(await mostradorHabilitado("t1")).toBe(false)
  })

  it("con el flag apagado no consulta la base", async () => {
    state.flag = false
    expect(await mostradorHabilitado("t1")).toBe(false)
    expect(state.consultas).toBe(0)
  })

  it("falla cerrado si fallan el flag o la base", async () => {
    state.flag = "falla"
    expect(await mostradorHabilitado("t1")).toBe(false)
    state.flag = true
    state.activa = "falla"
    expect(await mostradorHabilitado("t1")).toBe(false)
  })
})
