import { describe, it, expect, beforeEach, vi } from "vitest"

/**
 * /api/admin/envios: guard (401/404), validación (400, mensajes en usted) y éxito con el aviso al
 * Shop. El repo de datos se simula: la DB real se cubre en
 * test/integration/envio-configurable-0050.integration.test.ts.
 */

const state = vi.hoisted(() => ({
  guarded: { ok: true, tenantId: "tenant-a", user: { id: "u1", name: "Ana", email: "ana@cliente.example", role: "admin" } } as Record<string, unknown>,
  ping: 0,
  propagado: true,
  guardado: [] as unknown[],
  pingTenants: [] as string[],
}))

vi.mock("@/lib/admin-session", () => ({ getGuardedAdminSession: async () => state.guarded }))
vi.mock("@/lib/shop-revalidar", () => ({
  pingShopRevalidarSucursales: async (tenantId: string) => {
    state.pingTenants.push(tenantId)
    state.ping++
    return { propagado: state.propagado }
  },
}))
vi.mock("@/lib/reglas-venta-repo", async () => {
  const { ENVIO_DEFAULT, validarEnvio } = await import("@/lib/envios-validacion")
  return {
    leerEnvio: async () => ({ ...ENVIO_DEFAULT }),
    guardarEnvio: async (tenant: string, body: unknown) => {
      const v = validarEnvio(body)
      if (!v.ok) return { kind: "invalid", campo: v.campo, error: v.error }
      state.guardado.push([tenant, v.envio])
      return { kind: "ok", envio: v.envio }
    },
  }
})

const req = (method: string, body?: unknown) =>
  new Request("http://admin.test/api/admin/envios", {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })

beforeEach(() => {
  state.guarded = { ok: true, tenantId: "tenant-a", user: { id: "u1", name: "Ana", email: "ana@cliente.example", role: "admin" } }
  state.ping = 0
  state.pingTenants = []
  state.propagado = true
  state.guardado = []
  vi.spyOn(console, "warn").mockImplementation(() => {})
})

describe("/api/admin/envios", () => {
  it("sin sesión → 401 y sin aviso al Shop", async () => {
    state.guarded = { ok: false, reason: "no-session" }
    const { GET, PUT } = await import("@/app/api/admin/envios/route")
    expect((await GET(req("GET"))).status).toBe(401)
    expect((await PUT(req("PUT", { domicilioActivo: true, gratisActivo: false }))).status).toBe(401)
    expect(state.ping).toBe(0)
  })

  it("rol desconocido → 404 y sin guardar", async () => {
    state.guarded = { ok: true, tenantId: "tenant-a", user: { id: "u1", name: "X", email: "x@cliente.example", role: "visitante" } }
    const { PUT } = await import("@/app/api/admin/envios/route")
    const res = await PUT(req("PUT", { domicilioActivo: true, gratisActivo: false }))
    expect(res.status).toBe(404)
    expect(state.guardado).toEqual([])
  })

  it("PUT válido avisa al Shop del tenant del guard", async () => {
    const { PUT } = await import("@/app/api/admin/envios/route")
    const res = await PUT(req("PUT", { domicilioActivo: true, gratisActivo: false }))
    expect(res.status).toBe(200)
    expect(state.pingTenants).toEqual(["tenant-a"])
  })

  it("GET devuelve sólo el interruptor de domicilio (sin campos del envío gratis)", async () => {
    const { GET } = await import("@/app/api/admin/envios/route")
    const res = await GET(req("GET"))
    expect(res.status).toBe(200)
    expect(((await res.json()) as { envio: unknown }).envio).toEqual({ domicilioActivo: true })
  })

  it("PUT sin domicilioActivo → 400 con el mensaje en usted y sin aviso", async () => {
    const { PUT } = await import("@/app/api/admin/envios/route")
    const res = await PUT(req("PUT", { gratisActivo: true }))
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: "El valor indicado no es válido.", code: "invalid", campo: "domicilioActivo" })
    expect(state.ping).toBe(0)
  })

  it("PUT con cuerpo roto → 400", async () => {
    const { PUT } = await import("@/app/api/admin/envios/route")
    const res = await PUT(new Request("http://admin.test/api/admin/envios", { method: "PUT", body: "{no-json" }))
    expect(res.status).toBe(400)
  })

  it("PUT guarda sólo el domicilio con el tenant del guard e ignora los campos gratis del cuerpo", async () => {
    const { PUT } = await import("@/app/api/admin/envios/route")
    const res = await PUT(
      req("PUT", {
        tenantId: "otro",
        domicilioActivo: false,
        gratisActivo: true,
        alcance: "provincias",
        provincias: ["Misiones"],
        minimoModo: "desde",
        minimo: 0,
      }),
    )
    expect(res.status).toBe(200)
    const json = (await res.json()) as { propagado: boolean; envio: unknown }
    expect(json.propagado).toBe(true)
    expect(json.envio).toEqual({ domicilioActivo: false })
    expect(state.guardado).toEqual([["tenant-a", { domicilioActivo: false }]])
    expect(state.ping).toBe(1)
  })

  it("si el aviso al Shop no propagó, igual guarda y lo informa", async () => {
    state.propagado = false
    const { PUT } = await import("@/app/api/admin/envios/route")
    const res = await PUT(req("PUT", { domicilioActivo: false, gratisActivo: false }))
    expect(res.status).toBe(200)
    expect(((await res.json()) as { propagado: boolean }).propagado).toBe(false)
    expect(state.guardado).toHaveLength(1)
  })
})
