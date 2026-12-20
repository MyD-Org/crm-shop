import { describe, it, expect, beforeEach, vi } from "vitest"

/**
 * /api/admin/envios/gratis y /[id]: guard, tenant del guard, 400 (formato, en usted), 409 (destino
 * repetido entre reglas), 404 para una regla de otro tenant sin cambios, y aviso al Shop tras cada
 * cambio. El repo se simula con un almacén en memoria por tenant que usa la validación real; la DB
 * real se cubre en test/integration/envio-gratis-0120.integration.test.ts. Datos inventados.
 */

type Regla = { id: string; tenant: string; nombre: string; activo: boolean; orden: number; minimo: number | null; destinos: unknown[] }

const state = vi.hoisted(() => ({
  guarded: {} as Record<string, unknown>,
  pingTenants: [] as string[],
  reglas: [] as Regla[],
  seq: 0,
}))

const SESION = { ok: true, tenantId: "tenant-a", user: { id: "u1", name: "Ana", email: "ana@cliente.example", role: "admin" } }

vi.mock("@/lib/admin-session", () => ({ getGuardedAdminSession: async () => state.guarded }))
vi.mock("@/lib/shop-revalidar", () => ({
  pingShopRevalidarSucursales: async (tenantId: string) => {
    state.pingTenants.push(tenantId)
    return { propagado: true }
  },
}))
vi.mock("@/lib/envio-gratis-repo", async () => {
  const { validarReglaGratis } = await import("@/lib/envio-gratis-validacion")
  const dto = (r: Regla) => ({ id: r.id, nombre: r.nombre, activo: r.activo, orden: r.orden, minimo: r.minimo, destinos: r.destinos })
  const delTenant = (t: string) => state.reglas.filter((r) => r.tenant === t)
  return {
    listarReglas: async (t: string) => delTenant(t).map(dto),
    guardarRegla: async (t: string, id: string | null, body: unknown) => {
      const f = validarReglaGratis(body, [])
      if (!f.ok) return { kind: "invalid", campo: f.campo, error: f.error }
      const actual = id ? delTenant(t).find((r) => r.id === id) : null
      if (id && !actual) return { kind: "not_found" }
      const v = validarReglaGratis(body, delTenant(t).filter((r) => r.id !== id).map(dto) as never)
      if (!v.ok) return { kind: "conflict", campo: v.campo, error: v.error }
      const regla: Regla = { id: id ?? `00000000-0000-4000-8000-00000000000${++state.seq}`, tenant: t, ...v.regla }
      state.reglas = [...state.reglas.filter((r) => r.id !== regla.id), regla]
      return { kind: "ok", regla: dto(regla) }
    },
    activarRegla: async (t: string, id: string, activo: boolean) => {
      const r = delTenant(t).find((x) => x.id === id)
      if (!r) return { kind: "not_found" }
      r.activo = activo
      return { kind: "ok", regla: dto(r) }
    },
    borrarRegla: async (t: string, id: string) => {
      const r = delTenant(t).find((x) => x.id === id)
      if (!r) return { kind: "not_found" }
      state.reglas = state.reglas.filter((x) => x !== r)
      return { kind: "ok" }
    },
  }
})

const req = (method: string, body?: unknown, path = "") =>
  new Request(`http://admin.test/api/admin/envios/gratis${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
const ctx = (id: string) => ({ params: Promise.resolve({ id }) })

const MDP = { tipo: "localidad", georefId: "0642008001", etiqueta: "Mar del Plata — Buenos Aires", abreviaturas: ["mdp"] }
const reglaMdp = { nombre: "Mar del Plata", activo: true, minimo: 82644.63, destinos: [MDP] }
const AJENA = "00000000-0000-4000-8000-0000000000ff"

beforeEach(() => {
  state.guarded = { ...SESION }
  state.pingTenants = []
  state.reglas = [{ id: AJENA, tenant: "tenant-b", nombre: "Ajena", activo: true, orden: 0, minimo: null, destinos: [{ tipo: "pais" }] }]
  state.seq = 0
  vi.spyOn(console, "warn").mockImplementation(() => {})
})

describe("/api/admin/envios/gratis", () => {
  it("sin sesión → 401 y sin aviso al Shop", async () => {
    state.guarded = { ok: false, reason: "no-session" }
    const { GET, POST } = await import("@/app/api/admin/envios/gratis/route")
    expect((await GET(req("GET"))).status).toBe(401)
    expect((await POST(req("POST", reglaMdp))).status).toBe(401)
    expect(state.pingTenants).toEqual([])
  })

  it("rol desconocido → 404 y sin guardar", async () => {
    state.guarded = { ...SESION, user: { id: "u1", name: "X", email: "x@cliente.example", role: "visitante" } }
    const { POST } = await import("@/app/api/admin/envios/gratis/route")
    expect((await POST(req("POST", reglaMdp))).status).toBe(404)
    expect(state.reglas).toHaveLength(1)
  })

  it("POST válido crea con el tenant del guard (no el del body), 201 y avisa al Shop", async () => {
    const { POST, GET } = await import("@/app/api/admin/envios/gratis/route")
    const res = await POST(req("POST", { ...reglaMdp, tenantId: "tenant-b" }))
    expect(res.status).toBe(201)
    expect(((await res.json()) as { regla: { nombre: string; minimo: number } }).regla).toMatchObject({ nombre: "Mar del Plata", minimo: 82644.63 })
    expect(state.reglas.filter((r) => r.tenant === "tenant-a")).toHaveLength(1)
    expect(state.pingTenants).toEqual(["tenant-a"])
    const lista = (await (await GET(req("GET"))).json()) as { reglas: { nombre: string }[] }
    expect(lista.reglas.map((r) => r.nombre)).toEqual(["Mar del Plata"])
  })

  it("POST sin nombre → 400 con el campo y el mensaje en usted, sin aviso", async () => {
    const { POST } = await import("@/app/api/admin/envios/gratis/route")
    const res = await POST(req("POST", { ...reglaMdp, nombre: "" }))
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: "Ingrese un nombre para la regla.", code: "invalid", campo: "nombre" })
    expect(state.pingTenants).toEqual([])
  })

  it("POST con cuerpo roto → 400", async () => {
    const { POST } = await import("@/app/api/admin/envios/gratis/route")
    const res = await POST(new Request("http://admin.test/api/admin/envios/gratis", { method: "POST", body: "{no-json" }))
    expect(res.status).toBe(400)
  })

  it("POST con una localidad que ya está en otra regla → 409", async () => {
    const { POST } = await import("@/app/api/admin/envios/gratis/route")
    expect((await POST(req("POST", reglaMdp))).status).toBe(201)
    const res = await POST(req("POST", { ...reglaMdp, nombre: "Costa" }))
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({
      code: "conflict",
      campo: "destinos",
      error: "La localidad «Mar del Plata» ya está en la regla «Mar del Plata». Quítela de una de las dos.",
    })
  })
})

describe("/api/admin/envios/gratis/[id]", () => {
  it("PUT, PATCH y DELETE sobre una regla de otro tenant → 404 sin cambios ni aviso", async () => {
    const { PUT, PATCH, DELETE } = await import("@/app/api/admin/envios/gratis/[id]/route")
    expect((await PUT(req("PUT", reglaMdp), ctx(AJENA))).status).toBe(404)
    expect((await PATCH(req("PATCH", { activo: false }), ctx(AJENA))).status).toBe(404)
    expect((await DELETE(req("DELETE"), ctx(AJENA))).status).toBe(404)
    expect(state.reglas).toEqual([{ id: AJENA, tenant: "tenant-b", nombre: "Ajena", activo: true, orden: 0, minimo: null, destinos: [{ tipo: "pais" }] }])
    expect(state.pingTenants).toEqual([])
  })

  it("id que no es un UUID → 404", async () => {
    const { PUT } = await import("@/app/api/admin/envios/gratis/[id]/route")
    expect((await PUT(req("PUT", reglaMdp), ctx("nada"))).status).toBe(404)
  })

  it("PUT reemplaza, PATCH desactiva y DELETE borra; cada uno avisa al Shop", async () => {
    const { POST } = await import("@/app/api/admin/envios/gratis/route")
    const { PUT, PATCH, DELETE } = await import("@/app/api/admin/envios/gratis/[id]/route")
    const creada = ((await (await POST(req("POST", reglaMdp))).json()) as { regla: { id: string } }).regla
    state.pingTenants = []

    const put = await PUT(req("PUT", { ...reglaMdp, minimo: null }), ctx(creada.id))
    expect(put.status).toBe(200)
    expect(((await put.json()) as { regla: { minimo: number | null } }).regla.minimo).toBeNull()

    const patch = await PATCH(req("PATCH", { activo: false }), ctx(creada.id))
    expect(patch.status).toBe(200)
    expect(((await patch.json()) as { regla: { activo: boolean } }).regla.activo).toBe(false)

    expect((await PATCH(req("PATCH", { activo: "no" }), ctx(creada.id))).status).toBe(400)

    expect((await DELETE(req("DELETE"), ctx(creada.id))).status).toBe(200)
    expect(state.reglas.filter((r) => r.tenant === "tenant-a")).toEqual([])
    expect(state.pingTenants).toEqual(["tenant-a", "tenant-a", "tenant-a"])
  })
})
