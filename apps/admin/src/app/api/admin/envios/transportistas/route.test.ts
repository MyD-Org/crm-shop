import { beforeEach, describe, expect, it, vi } from "vitest"

// Rutas de transportistas y valores típicos: guard, tenant del guard, validación en usted y 404/409.
// El repo se simula; la base real se cubre en test/integration/envios-transportistas-0122.

const state = vi.hoisted(() => ({ guarded: {} as Record<string, unknown>, llamadas: [] as unknown[][], resultado: {} as unknown, pings: 0, guardo: true }))

vi.mock("@/lib/admin-session", () => ({ getGuardedAdminSession: async () => state.guarded }))
vi.mock("@/lib/shop-revalidar", () => ({ pingShopRevalidarSucursales: async () => (state.pings++, { propagado: true }) }))
vi.mock("@/lib/transportistas-shop", () => ({ cuentasConCredenciales: async () => ["correo-argentino:mdp"] }))
vi.mock("@/lib/transportistas-repo", () => ({
  listarTransportistas: async (t: string) => (state.llamadas.push(["listar", t]), []),
  guardarTransportista: async (...a: unknown[]) => (state.llamadas.push(["guardar", ...a]), state.resultado),
  eliminarTransportista: async (...a: unknown[]) => (state.llamadas.push(["eliminar", ...a]), state.resultado),
}))
vi.mock("@/lib/categoria-datos-envio-repo", () => ({
  listarValoresTipicos: async () => [],
  guardarValoresTipicos: async (...a: unknown[]) => (state.llamadas.push(["valores", ...a]), state.guardo),
}))

const { GET, POST } = await import("./route")
const { PUT, DELETE } = await import("./[id]/route")
const categorias = await import("../categorias/route")

const ID = "00000000-0000-4000-8000-000000000001"
const req = (method: string, body?: unknown) =>
  new Request("http://admin.test/api", { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) })
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) })
const valido = { proveedor: "correo-argentino", sucursalOrigen: "mdp", servicios: ["CP"], entregas: ["domicilio"], tenantId: "tenant-ajeno" }

beforeEach(() => {
  state.guarded = { ok: true, tenantId: "tenant-a", user: { id: "u1", name: "Ana", email: "ana@cliente.example", role: "admin" } }
  state.llamadas = []
  state.resultado = { kind: "ok", transportista: { id: ID } }
  state.pings = 0
  state.guardo = true
})

describe("transportistas", () => {
  it("sin sesión no llega al repo", async () => {
    state.guarded = { ok: false, reason: "no-session" }
    for (const r of [await GET(req("GET")), await POST(req("POST", valido)), await PUT(req("PUT", valido), ctx()), await DELETE(req("DELETE"), ctx())]) {
      expect([401, 404]).toContain(r.status)
    }
    expect(state.llamadas).toEqual([])
  })
  it("lista con las credenciales de la tienda", async () => {
    expect(await (await GET(req("GET"))).json()).toEqual({ transportistas: [], credenciales: ["correo-argentino:mdp"] })
  })
  it("crea con el tenant del guard y avisa al Shop", async () => {
    const r = await POST(req("POST", valido))
    expect(r.status).toBe(201)
    expect(state.llamadas[0].slice(0, 3)).toEqual(["guardar", "tenant-a", null])
    expect(state.pings).toBe(1)
  })
  it("400 con el campo, 409 duplicado, 404 de otro tenant; sin avisar", async () => {
    const r = await POST(req("POST", { ...valido, activo: true }))
    expect(r.status).toBe(400)
    expect(await r.json()).toMatchObject({ campo: "itemAlegraId" })
    state.resultado = { kind: "conflict", campo: "sucursalOrigen", error: "x" }
    expect((await POST(req("POST", valido))).status).toBe(409)
    state.resultado = { kind: "not_found" }
    expect((await PUT(req("PUT", valido), ctx())).status).toBe(404)
    expect((await DELETE(req("DELETE"), ctx("no-uuid"))).status).toBe(404)
    expect(state.pings).toBe(0)
  })
})

describe("valores típicos", () => {
  const valores = { pesoKg: "1", altoCm: "10", anchoCm: "10", largoCm: "10" }
  it("guarda, y null borra", async () => {
    expect((await categorias.PUT(req("PUT", { categoriaId: ID, valores }))).status).toBe(200)
    expect((await categorias.PUT(req("PUT", { categoriaId: ID, valores: null }))).status).toBe(200)
    expect(state.llamadas).toEqual([
      ["valores", "tenant-a", ID, { pesoKg: 1, altoCm: 10, anchoCm: 10, largoCm: 10 }],
      ["valores", "tenant-a", ID, null],
    ])
  })
  it("un cuerpo sin `valores` no borra; incompleto es 400; ajena es 404", async () => {
    expect((await categorias.PUT(req("PUT", { categoriaId: ID }))).status).toBe(400)
    expect((await categorias.PUT(req("PUT", { categoriaId: ID, valores: { pesoKg: 1 } }))).status).toBe(400)
    expect(state.llamadas).toEqual([])
    state.guardo = false
    expect((await categorias.PUT(req("PUT", { categoriaId: ID, valores }))).status).toBe(404)
  })
})
