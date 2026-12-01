import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({
  barridos: [] as string[],
  emails: [] as { to: string; subject: string; text: string }[],
  escaladas: [] as string[][],
  grupos: [] as { botId: string; tenantId: string; emailAvisos: string; ids: string[] }[],
}))

vi.mock("@/lib/telegram/repo", () => ({
  tenantsConBot: async () => ["tenant-a"],
  sinEntregarPorBot: async () => state.grupos,
  marcarEscaladas: async (ids: string[]) => {
    state.escaladas.push(ids)
  },
}))
vi.mock("@/lib/ventas-alertas/servicio", () => ({
  barrerTenant: async (t: string) => {
    state.barridos.push(t)
  },
}))
vi.mock("@/lib/tenants", () => ({ getTenantByIdFromDb: async (id: string) => ({ id }) }))
vi.mock("@/lib/email", () => ({
  sendEmail: async (_t: unknown, to: string, subject: string, _html: string, text: string) => {
    state.emails.push({ to, subject, text })
    return true
  },
}))

import { POST } from "./route"

const SECRETO = "c".repeat(40)
const req = (auth = `Bearer ${SECRETO}`) => new Request("https://crm.plataforma.example/api/cron/ventas-alertas", { headers: { authorization: auth } })

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", SECRETO)
  vi.spyOn(console, "log").mockImplementation(() => {})
  state.barridos = []
  state.emails = []
  state.escaladas = []
  state.grupos = []
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe("cron de alertas de venta", () => {
  it("sin el secreto → 401", async () => {
    expect((await POST(req("Bearer otro"))).status).toBe(401)
  })

  it("barre cada tenant con bot", async () => {
    const res = await POST(req())
    expect(res.status).toBe(200)
    expect(state.barridos).toEqual(["tenant-a"])
    expect(state.emails).toEqual([])
  })

  it("con avisos sin entregar manda un email por bot (sin contenido de los mensajes) y los marca", async () => {
    state.grupos = [
      { botId: "b1", tenantId: "tenant-a", emailAvisos: "avisos@cliente.example", ids: ["m1", "m2"] },
      { botId: "b2", tenantId: "tenant-a", emailAvisos: "", ids: ["m3"] },
    ]
    const r = await (await POST(req())).json()
    expect(r.escaladas).toBe(1)
    expect(state.emails).toHaveLength(1)
    expect(state.emails[0].to).toBe("avisos@cliente.example")
    expect(state.emails[0].text).toContain("2 avisos sin entregar")
    expect(state.escaladas).toEqual([["m1", "m2"]])
  })
})
