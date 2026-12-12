import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * /api/admin/tiendas/stock-propio (tiendas-separadas, S1): sólo superadmin (el resto, el 404 de
 * id inexistente), validación en usted (400), cuenta ajena (404), guardado con el actor de la
 * sesión y aviso al Shop. Repo, lectura de tiendas, guard de sesión y ping se simulan; la DB real
 * se cubre en test/integration/tiendas-shop-0117.integration.test.ts. Datos inventados.
 */

const CUENTA = "7b0c4c0e-1c1f-4c3e-9f55-1f6f4a8f2e01"

const state = vi.hoisted(() => ({
  guarded: {} as Record<string, unknown>,
  guardar: [] as unknown[][],
  ping: [] as string[],
  error: null as Error | null,
}))

vi.mock("@/lib/admin-session", () => ({ getGuardedAdminSession: async () => state.guarded }))
vi.mock("@/lib/shop-revalidar", () => ({
  pingShopRevalidarSucursales: async (tenantId: string) => {
    state.ping.push(tenantId)
    return { propagado: true }
  },
}))
vi.mock("@/lib/precios-fuente-tiendas", () => ({
  leerTiendasFuente: async () => [
    {
      cuentaId: CUENTA,
      cuenta: "principal",
      cuentaNombre: "Iguazú",
      tienda: "Central Led",
      principal: true,
      modo: "calculo",
      sitioOrigen: null,
      stockSoloPropio: true,
      sucursalesPropias: ["igz"],
    },
  ],
}))
vi.mock("@/lib/precios-fuente-repo", async () => {
  const { PreciosOnlineError } = await import("@/lib/precios-online-repo")
  return {
    guardarStockSoloPropio: async (...args: unknown[]) => {
      state.guardar.push(args)
      if (state.error) throw state.error
      if (args[1] !== CUENTA) throw new PreciosOnlineError(404, "cuenta_no_existe", "La cuenta de Alegra indicada no existe o no está activa.")
      return { cuentaId: CUENTA, stockSoloPropio: args[2], cambiadoAt: "2026-12-12T00:00:00.000Z", cambiadoPor: args[3] }
    },
  }
})

const usuario = (role: string) => ({ ok: true, tenantId: "tenant-a", user: { id: "u1", name: "Ana", email: "ana@cliente.example", role } })

const req = (method: string, body?: unknown) =>
  new Request("http://admin.test/api/admin/tiendas/stock-propio", {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  })

beforeEach(() => {
  state.guarded = usuario("superadmin")
  state.guardar = []
  state.ping = []
  state.error = null
})

describe("guard: sólo superadmin", () => {
  it("sin sesión → 401", async () => {
    state.guarded = { ok: false, reason: "no-session" }
    const { PATCH, GET } = await import("./route")
    expect((await PATCH(req("PATCH", { cuentaId: CUENTA, stockSoloPropio: true }))).status).toBe(401)
    expect((await GET(req("GET"))).status).toBe(401)
  })

  it.each(["admin", "operator"])("%s → 404 con el cuerpo de id inexistente, sin guardar ni avisar", async (role) => {
    state.guarded = usuario(role)
    const { PATCH, GET } = await import("./route")
    const res = await PATCH(req("PATCH", { cuentaId: CUENTA, stockSoloPropio: true }))
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: "No encontrado", code: "not_found" })
    expect((await GET(req("GET"))).status).toBe(404)
    expect(state.guardar).toHaveLength(0)
    expect(state.ping).toHaveLength(0)
  })
})

describe("PATCH", () => {
  it("superadmin → 200: guarda con el tenant de la sesión y el actor, y avisa al Shop", async () => {
    const { PATCH } = await import("./route")
    const res = await PATCH(req("PATCH", { cuentaId: CUENTA, stockSoloPropio: true, tenantId: "tenant-b" }))
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json).toMatchObject({ ok: true, propagado: true, tienda: { cuentaId: CUENTA, stockSoloPropio: true, cambiadoPor: "ana@cliente.example" } })
    expect(state.guardar).toEqual([["tenant-a", CUENTA, true, "ana@cliente.example"]])
    expect(state.ping).toEqual(["tenant-a"])
  })

  it.each([
    [{ stockSoloPropio: true }, "Indique la tienda.", "cuentaId"],
    [{ cuentaId: "no-es-uuid", stockSoloPropio: true }, "Indique la tienda.", "cuentaId"],
    [{ cuentaId: CUENTA }, "Indique si la tienda usa sólo el stock de sus sucursales.", "stockSoloPropio"],
    [{ cuentaId: CUENTA, stockSoloPropio: "true" }, "Indique si la tienda usa sólo el stock de sus sucursales.", "stockSoloPropio"],
  ])("body inválido %j → 400 en usted", async (body, error, campo) => {
    const { PATCH } = await import("./route")
    const res = await PATCH(req("PATCH", body))
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error, campo })
    expect(state.guardar).toHaveLength(0)
    expect(state.ping).toHaveLength(0)
  })

  it("JSON roto → 400", async () => {
    const { PATCH } = await import("./route")
    expect((await PATCH(req("PATCH", "{roto"))).status).toBe(400)
  })

  it("cuenta de otro tenant (o inexistente) → 404 y no avisa al Shop", async () => {
    const { PATCH } = await import("./route")
    const res = await PATCH(req("PATCH", { cuentaId: "00000000-0000-4000-8000-000000000009", stockSoloPropio: false }))
    expect(res.status).toBe(404)
    expect(state.ping).toHaveLength(0)
  })
})

describe("GET", () => {
  it("superadmin → tiendas con su interruptor y sus sucursales propias", async () => {
    const { GET } = await import("./route")
    const res = await GET(req("GET"))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      tiendas: [{ cuentaId: CUENTA, cuenta: "principal", tienda: "Central Led", principal: true, stockSoloPropio: true, sucursalesPropias: ["igz"] }],
    })
  })
})
