import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({ programados: [] as (() => Promise<void>)[], sincronizados: [] as string[][] }))
vi.mock("@/lib/ventas-alertas/despues", () => ({ despues: (fn: () => Promise<void>) => state.programados.push(fn) }))
vi.mock("@/lib/ventas-alertas/servicio", () => ({
  trasCambioPedido: async (t: string, p: string) => {
    state.sincronizados.push([t, p])
  },
}))
vi.mock("@/lib/tenants", () => ({ getTenantByIdFromDb: async (id: string) => (id === "tenant-a" ? { id } : null) }))

import { POST } from "./route"

const SECRETO = "v".repeat(40)
const PEDIDO = "00000000-0000-4000-8000-000000000001"
const req = (body: unknown, auth = `Bearer ${SECRETO}`) =>
  new Request("https://crm.plataforma.example/api/internal/ventas/pedido", {
    method: "POST",
    headers: { authorization: auth, "content-type": "application/json" },
    body: JSON.stringify(body),
  })

beforeEach(() => {
  vi.stubEnv("VENTAS_AVISO_SECRET", SECRETO)
  state.programados = []
  state.sincronizados = []
})
afterEach(() => vi.unstubAllEnvs())

describe("POST /api/internal/ventas/pedido", () => {
  it("sin el secreto correcto → 401", async () => {
    expect((await POST(req({ tenantId: "tenant-a", pedidoId: PEDIDO }, "Bearer otro"))).status).toBe(401)
  })

  it("sin secreto configurado → 401", async () => {
    vi.stubEnv("VENTAS_AVISO_SECRET", "")
    expect((await POST(req({ tenantId: "tenant-a", pedidoId: PEDIDO }))).status).toBe(401)
  })

  it("cuerpo inválido → 400", async () => {
    expect((await POST(req({ tenantId: "tenant-a", pedidoId: "no-es-uuid" }))).status).toBe(400)
    expect((await POST(req(null))).status).toBe(400)
  })

  it("ok → 200 y sincroniza el pedido después de responder", async () => {
    const res = await POST(req({ tenantId: "tenant-a", pedidoId: PEDIDO }))
    expect(res.status).toBe(200)
    expect(state.sincronizados).toEqual([])
    await Promise.all(state.programados.map((f) => f()))
    expect(state.sincronizados).toEqual([["tenant-a", PEDIDO]])
  })

  it("tenant desconocido → 200 sin hacer nada", async () => {
    expect((await POST(req({ tenantId: "otro", pedidoId: PEDIDO }))).status).toBe(200)
    expect(state.programados).toEqual([])
  })
})
