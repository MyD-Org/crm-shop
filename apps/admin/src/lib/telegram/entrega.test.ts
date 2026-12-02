import { describe, expect, it, vi } from "vitest"
import { entregar, type MensajeSalida } from "./entrega"
import type { ResultadoEnvio } from "./api"

const msg = (id: string, intentos = 0): MensajeSalida => ({ id, destinoId: `d-${id}`, chatId: 1, token: "T", texto: "x", intentos })

function deps(resultados: ResultadoEnvio[]) {
  const enviar = vi.fn(async () => resultados.shift() ?? { ok: true as const })
  const marcar = vi.fn(async () => {})
  const desactivarDestino = vi.fn(async () => {})
  return { enviar, marcar, desactivarDestino, esperar: async () => {} }
}

const lejos = () => Date.now() + 60_000

describe("entregar", () => {
  it("bloqueado desactiva el destino y no reintenta", async () => {
    const d = deps([{ ok: false, motivo: "bloqueado" }])
    const r = await entregar([msg("a")], d, { deadline: lejos(), maxIntentos: 5 })
    expect(d.enviar).toHaveBeenCalledTimes(1)
    expect(d.desactivarDestino).toHaveBeenCalledWith("d-a")
    expect(d.marcar).toHaveBeenCalledWith("a", { ok: false, motivo: "bloqueado" }, "fallida", 1)
    expect(r).toEqual({ enviadas: 0, fallidas: 1, pendientes: 0 })
  })

  it("reintenta hasta 3 veces en la corrida", async () => {
    const d = deps([
      { ok: false, motivo: "red" },
      { ok: false, motivo: "red" },
      { ok: true },
    ])
    const r = await entregar([msg("a")], d, { deadline: lejos(), maxIntentos: 5 })
    expect(d.enviar).toHaveBeenCalledTimes(3)
    expect(d.marcar).toHaveBeenCalledWith("a", { ok: true }, "enviada", 3)
    expect(r.enviadas).toBe(1)
  })

  it("si falla 3 veces queda pendiente mientras no agote los intentos acumulados", async () => {
    const d = deps([
      { ok: false, motivo: "red" },
      { ok: false, motivo: "red" },
      { ok: false, motivo: "red" },
    ])
    const r = await entregar([msg("a", 0)], d, { deadline: lejos(), maxIntentos: 5 })
    expect(d.marcar).toHaveBeenCalledWith("a", { ok: false, motivo: "red" }, "pendiente", 3)
    expect(r.pendientes).toBe(1)
  })

  it("con los intentos acumulados agotados queda fallida", async () => {
    const d = deps([{ ok: false, motivo: "red" }])
    const r = await entregar([msg("a", 4)], d, { deadline: lejos(), maxIntentos: 5 })
    expect(d.enviar).toHaveBeenCalledTimes(1)
    expect(d.marcar).toHaveBeenCalledWith("a", { ok: false, motivo: "red" }, "fallida", 5)
    expect(r.fallidas).toBe(1)
  })

  it("con el deadline vencido no envía nada y suelta lo tomado", async () => {
    const soltar = vi.fn(async () => {})
    const d = { ...deps([]), soltar }
    const r = await entregar([msg("a"), msg("b")], d, { deadline: Date.now() - 1, maxIntentos: 5 })
    expect(d.enviar).not.toHaveBeenCalled()
    expect(soltar).toHaveBeenCalledWith(["a", "b"])
    expect(r).toEqual({ enviadas: 0, fallidas: 0, pendientes: 2 })
  })
})
