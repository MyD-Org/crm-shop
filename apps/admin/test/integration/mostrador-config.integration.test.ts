import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { eq, sql } from "drizzle-orm"
import { NextRequest } from "next/server"
import { getDb } from "@/db"
import { adminUsers, mostradorConfig } from "@/db/schema"
import { crearSucursal } from "@/lib/sucursales-repo"
import { seedOperator, seedTenant, truncateAll } from "./helpers"

// Configuración del Mostrador (0123): ruta, habilitación y aislamiento entre tenants. DB real y
// guard real; Alegra mockeado. Datos inventados.

let session: Record<string, unknown>
let host = "tenant-a"
const listas = vi.hoisted(() => ({ falla: false, llamadas: [] as string[] }))

vi.mock("next/headers", () => ({
  cookies: async () => ({}),
  headers: async () => new Headers({ "x-tenant-id": host }),
}))
vi.mock("iron-session", () => ({ getIronSession: async () => session }))
vi.mock("@/lib/alegra", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/alegra")>()),
  listPriceLists: async (cfg: { alegraToken: string }) => {
    listas.llamadas.push(cfg.alegraToken)
    if (listas.falla) throw new Error("Alegra no responde")
    return [
      { alegraId: "11", name: "General", type: "amount", status: "active" },
      { alegraId: "12", name: "Mayorista", type: "amount", status: "active" },
      { alegraId: "13", name: "Vieja", type: "amount", status: "inactive" },
    ]
  },
}))

const ruta = await import("@/app/api/admin/sucursales/[slug]/mostrador/route")
const { mostradorHabilitado } = await import("@/lib/mostrador-flag")
const { requireSeccion } = await import("@/lib/admin-route-guard")
const { vaciarCacheListasAlegra } = await import("@/lib/listas-alegra-selector")

const A = "tenant-a"
const B = "tenant-b"
const db = () => getDb()
let adminA: string
let adminB: string
let vendedor: string

function login(userId: string, role: string, tenant = A) {
  host = tenant
  session = { mfa: "ok", userId, role, tenantId: tenant, name: "Ana", email: "ana@cliente.example", save: async () => {} }
}

const req = (slug: string, body?: unknown) =>
  new NextRequest(`http://${host}.localhost/api/admin/sucursales/${slug}/mostrador`, {
    method: body === undefined ? "GET" : "PUT",
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    headers: { host: `${host}.localhost` },
  })
const ctx = (slug: string) => ({ params: Promise.resolve({ slug }) })
const get = (slug: string) => ruta.GET(req(slug), ctx(slug))
const put = (slug: string, body: unknown) => ruta.PUT(req(slug, body), ctx(slug))
const config = () => db().select().from(mostradorConfig)

async function sembrar(tenant: string) {
  await seedTenant(tenant)
  await db().execute(sql`INSERT INTO alegra_cuentas (tenant_id, slug, nombre, principal) VALUES (${tenant}, 'principal', 'Cuenta uno', true)`)
  await db().execute(sql`INSERT INTO alegra_cuentas (tenant_id, slug, nombre, alegra_email, alegra_token) VALUES (${tenant}, 'dos', 'Cuenta dos', 'dos@cliente.example', ${`tok-${tenant}`})`)
  for (const slug of ["centro", "norte", "libre"]) await crearSucursal(tenant, { slug, nombre: slug })
  await asignar(tenant, "centro", "principal")
  await asignar(tenant, "norte", "dos")
}

async function asignar(tenant: string, sucursal: string, cuenta: string) {
  await db().execute(sql`UPDATE sucursales SET cuenta_alegra_id = (SELECT id FROM alegra_cuentas WHERE tenant_id = ${tenant} AND slug = ${cuenta}) WHERE tenant_id = ${tenant} AND slug = ${sucursal}`)
}

beforeEach(async () => {
  await truncateAll()
  await db().execute(sql`truncate table alegra_cuentas cascade`)
  vaciarCacheListasAlegra()
  listas.falla = false
  listas.llamadas = []
  await sembrar(A)
  await sembrar(B)
  adminA = await seedOperator(A, { role: "admin", email: "admin@cliente.example" })
  adminB = await seedOperator(B, { role: "admin", email: "admin-b@cliente.example" })
  vendedor = await seedOperator(A, { role: "operator", email: "vende@cliente.example" })
  await db().update(adminUsers).set({ seccionesPermitidas: ["mostrador"] }).where(eq(adminUsers.id, vendedor))
  login(adminA, "admin")
  vi.spyOn(console, "warn").mockImplementation(() => {})
})

afterAll(async () => {
  vi.restoreAllMocks()
  await truncateAll()
})

describe("GET/PUT configuración del Mostrador", () => {
  it("guarda la cuenta de la sucursal y las listas con el nombre de Alegra", async () => {
    const antes = await (await get("norte")).json()
    expect(antes).toMatchObject({ cuenta: { nombre: "Cuenta dos" }, config: null, listasLeidas: true })
    expect(antes.opciones).toEqual([{ id: "11", nombre: "General" }, { id: "12", nombre: "Mayorista" }])

    const res = await put("norte", { activo: true, listas: { lista: "11", mayorista: "12" }, cuentaId: "otra" })
    expect(res.status).toBe(200)
    const [fila] = await config()
    expect(fila).toMatchObject({
      tenantId: A,
      sucursal: "norte",
      activo: true,
      listas: { lista: { id: "11", nombre: "General" }, mayorista: { id: "12", nombre: "Mayorista" } },
      updatedPor: adminA,
    })
    // Sólo se consultan las listas de la cuenta de la sucursal.
    expect(new Set(listas.llamadas)).toEqual(new Set([`tok-${A}`]))
    expect((await (await get("norte")).json()).config).toMatchObject({ activo: true, vigente: true })
    expect(await mostradorHabilitado(A)).toBe(true)
  })

  it("rechaza la cuenta principal y la sucursal sin cuenta", async () => {
    for (const slug of ["centro", "libre"]) {
      expect((await put(slug, { activo: true, listas: { lista: "11" } })).status).toBe(409)
      expect((await get(slug)).status).toBe(409)
    }
    expect(await config()).toEqual([])
    expect(listas.llamadas).toEqual([])
  })

  it("la lista del precio de lista es obligatoria y tiene que existir y estar activa en la cuenta", async () => {
    for (const elegidas of [{ mayorista: "12" }, { lista: "99" }, { lista: "13" }]) {
      const res = await put("norte", { activo: true, listas: elegidas })
      expect(res.status).toBe(400)
      expect((await res.json()).campo).toBe("lista")
    }
    expect(await config()).toEqual([])
  })

  it("con Alegra caída no se eligen listas nuevas, pero se puede desactivar", async () => {
    await put("norte", { activo: true, listas: { lista: "11" } })
    vaciarCacheListasAlegra()
    listas.falla = true
    expect((await put("norte", { activo: true, listas: { lista: "12" } })).status).toBe(502)
    expect((await put("norte", { activo: false, listas: { lista: "11" } })).status).toBe(200)
    expect((await config())[0]).toMatchObject({ activo: false, listas: { lista: { id: "11", nombre: "General" } } })
    expect(await mostradorHabilitado(A)).toBe(false)
  })

  it("si la cuenta de la sucursal cambia, la configuración deja de valer", async () => {
    await put("norte", { activo: true, listas: { lista: "11" } })
    await db().execute(sql`INSERT INTO alegra_cuentas (tenant_id, slug, nombre, alegra_email, alegra_token) VALUES (${A}, 'tres', 'Cuenta tres', 'tres@cliente.example', 'tok-tres')`)
    await asignar(A, "norte", "tres")
    expect((await (await get("norte")).json()).config).toMatchObject({ vigente: false })
    expect(await mostradorHabilitado(A)).toBe(false)
    await asignar(A, "norte", "principal")
    expect(await mostradorHabilitado(A)).toBe(false)
  })

  it("sólo admin con la sección Sucursales", async () => {
    login(vendedor, "operator")
    expect((await get("norte")).status).toBe(404)
    expect((await put("norte", { activo: true, listas: { lista: "11" } })).status).toBe(404)
    await db().update(adminUsers).set({ seccionesPermitidas: ["sucursales"] }).where(eq(adminUsers.id, vendedor))
    expect((await put("norte", { activo: true, listas: { lista: "11" } })).status).toBe(404)
    expect(await config()).toEqual([])
  })

  it("la base exige la lista del precio de lista", async () => {
    await expect(
      db().execute(sql`INSERT INTO mostrador_config (tenant_id, sucursal, cuenta_id, listas)
        SELECT tenant_id, slug, cuenta_alegra_id, '{}'::jsonb FROM sucursales WHERE tenant_id = ${A} AND slug = 'norte'`),
    ).rejects.toMatchObject({ cause: { code: "23514" } })
  })
})

describe("aislamiento entre tenants", () => {
  it("la configuración de uno no habilita ni se ve desde el otro", async () => {
    await put("norte", { activo: true, listas: { lista: "11" } })
    expect(await mostradorHabilitado(B)).toBe(false)

    login(adminB, "admin", B)
    expect((await (await get("norte")).json()).config).toBeNull()
    await put("norte", { activo: false, listas: { lista: "12" } })
    expect((await config()).map((f) => [f.tenantId, f.activo]).sort()).toEqual([
      [A, true],
      [B, false],
    ])
  })

  it("el vendedor pasa a Mostrador sólo en su tenant y con el módulo activo", async () => {
    const api = () => requireSeccion(req("norte"), "mostrador")
    login(vendedor, "operator")
    expect((await api()).ok).toBe(false)

    login(adminB, "admin", B)
    await put("norte", { activo: true, listas: { lista: "11" } })
    login(vendedor, "operator")
    expect((await api()).ok).toBe(false)

    login(adminA, "admin")
    await put("norte", { activo: true, listas: { lista: "11" } })
    login(vendedor, "operator")
    expect((await api()).ok).toBe(true)
    expect((await requireSeccion(req("norte"), "inbox")).ok).toBe(false)
  })
})
