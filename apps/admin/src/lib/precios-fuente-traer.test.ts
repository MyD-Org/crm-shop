import { describe, expect, it, vi } from "vitest"
import type { TenantConfig } from "./tenants"

// "Traer precios de Alegra ahora" (precios-desde-listas-alegra, E3): un tramo de la MISMA sync por
// tramos; corrida en curso => 409 con el texto pedido; al terminar, última lectura por cuenta.

vi.mock("./precios-fuente-modo", () => ({
  estadoFuentePorCuenta: vi.fn(async () => ({
    cuentas: [
      { id: "c1", slug: "igz", nombre: "Iguazú", principal: true, ultimaLecturaCompleta: "2026-12-01T10:00:00.000Z", modo: "calculo" },
      { id: "c2", slug: "mdp", nombre: "Mar del Plata", principal: false, ultimaLecturaCompleta: null, modo: "calculo" },
    ],
    retenidos: 0,
  })),
}))

const { traerPreciosTramo, MSG_LECTURA_EN_CURSO, MSG_LECTURA_FALLO } = await import("./precios-fuente-traer")
const { MSG_SYNC_EN_CURSO } = await import("./alegra-sync-guarda")

const cfg = { id: "tenant-a" } as TenantConfig
const base = { itemsSynced: 0, categoriesSynced: 0 }

describe("traerPreciosTramo", () => {
  it("cursor tomado (otra corrida del tenant) => 409 'Ya hay una lectura de Alegra en curso…'", async () => {
    const r = await traerPreciosTramo(cfg, { sync: async () => ({ ok: false, ...base, error: MSG_SYNC_EN_CURSO }) })
    expect(r).toEqual({ status: 409, cuerpo: { ok: false, error: MSG_LECTURA_EN_CURSO } })
  })

  it("abrirCorrida de una cuenta secundaria tomada => 409", async () => {
    const r = await traerPreciosTramo(cfg, {
      sync: async () => ({ ok: false, ...base, cuentas: [{ ok: false, cuenta: "mdp", ...base, error: MSG_SYNC_EN_CURSO }] }),
    })
    expect(r.status).toBe(409)
  })

  it("tramo intermedio => continuar con el avance, sin fechas", async () => {
    const progreso = { cuenta: "principal", leidos: 300, estimado: 1000, restantes: 1 }
    const r = await traerPreciosTramo(cfg, { sync: async () => ({ ok: true, ...base, continuar: true, progreso }) })
    expect(r).toEqual({ status: 200, cuerpo: { ok: true, continuar: true, progreso } })
  })

  it("al terminar => última lectura completa por cuenta", async () => {
    const r = await traerPreciosTramo(cfg, { sync: async () => ({ ok: true, ...base }) })
    expect(r.status).toBe(200)
    expect(r.cuerpo).toEqual({
      ok: true,
      continuar: false,
      parcial: false,
      cuentas: [
        { id: "c1", slug: "igz", nombre: "Iguazú", principal: true, ultimaLecturaCompleta: "2026-12-01T10:00:00.000Z" },
        { id: "c2", slug: "mdp", nombre: "Mar del Plata", principal: false, ultimaLecturaCompleta: null },
      ],
    })
  })

  it("falla de la lectura => 502 sin detalle interno", async () => {
    const r = await traerPreciosTramo(cfg, { sync: async () => ({ ok: false, ...base, error: "Alegra 500: detalle interno" }) })
    expect(r.status).toBe(502)
    expect(r.cuerpo).toMatchObject({ ok: false, error: MSG_LECTURA_FALLO })
    expect(JSON.stringify(r.cuerpo)).not.toContain("detalle interno")
  })
})
