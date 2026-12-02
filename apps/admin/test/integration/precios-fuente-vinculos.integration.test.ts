import { describe, it, expect, beforeEach, afterAll, vi } from "vitest"
import { sql } from "drizzle-orm"
import { NextRequest } from "next/server"
import { getDb } from "@/db"
import type { AlegraPriceList } from "@/lib/alegra"
import { seedOperator, seedTenant, truncateAll } from "./helpers"
import { seedLista } from "./precios-online-helpers"

// /api/admin/precios-fuente/vinculos (change `precios-desde-listas-alegra`, E1): vínculos lista web
// × cuenta -> lista de Alegra de ESA cuenta, sitio de cada tienda, historial y aislamiento por
// tenant. DB real (crm_test), guard real; las listas de Alegra, mockeadas. Datos inventados.

let session: Record<string, unknown>
vi.mock("next/headers", () => ({
  cookies: async () => ({}),
  headers: async () => new Headers({ "x-tenant-id": "tenant-a" }),
}))
vi.mock("iron-session", () => ({ getIronSession: async () => session }))

const lista = (alegraId: string, name: string): AlegraPriceList => ({ alegraId, name, type: null, status: "active" })
const { listasMock } = vi.hoisted(() => ({
  listasMock: { porCuenta: {} as Record<string, AlegraPriceList[]>, cuentasFallidas: [] as string[] },
}))
vi.mock("@/lib/listas-alegra-selector", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/listas-alegra-selector")>()),
  leerListasDeAlegra: async () => listasMock,
}))

const ruta = await import("@/app/api/admin/precios-fuente/vinculos/route")

const A = "tenant-a"
const B = "tenant-b"
const NOT_FOUND = { error: "No encontrado", code: "not_found" }
const db = () => getDb()
type Fila = Record<string, unknown>
const filas = async (q: ReturnType<typeof sql>): Promise<Fila[]> => [...(await db().execute(q))] as Fila[]

function login(userId: string, tenantId = A) {
  session = { mfa: "ok", userId, role: "admin", tenantId, name: "Ana Admin", email: "ana.admin@example.com", save: async () => {} }
}
const req = (method: string, body?: unknown, host = A) =>
  new NextRequest(`http://${host}.localhost/api/admin/precios-fuente/vinculos`, {
    method,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    headers: { host: `${host}.localhost` },
  })
const json = async (res: Response) => (await res.json()) as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any

let adminA: string
let operador: string
let principalA: string
let mdpA: string
let mdpB: string
let general: string
let mayorista: string

async function cuenta(tenant: string, slug: string, nombre: string, principal = false, activa = true) {
  const [c] = await filas(sql`
    INSERT INTO alegra_cuentas (tenant_id, slug, nombre, principal, activa) VALUES (${tenant}, ${slug}, ${nombre}, ${principal}, ${activa}) RETURNING id`)
  return c.id as string
}

beforeEach(async () => {
  await truncateAll()
  await db().execute(sql`truncate table alegra_cuentas restart identity cascade`)
  await seedTenant(A)
  await seedTenant(B)
  adminA = await seedOperator(A, { role: "admin", email: "a@example.com" })
  await seedOperator(B, { role: "admin", email: "b@example.com" })
  operador = await seedOperator(A, { role: "operator", email: "op@example.com" })
  principalA = await cuenta(A, "igz", "Iguazú", true)
  mdpA = await cuenta(A, "mdp", "Mar del Plata")
  await cuenta(A, "vieja", "Cuenta vieja", false, false)
  mdpB = await cuenta(B, "mdp", "Mar del Plata B")
  general = await seedLista(A, "General", "1.5", { esReferencia: true })
  mayorista = await seedLista(A, "Mayorista", "1.3", { privada: true })
  // Mismos ids de lista en las dos cuentas, con nombres distintos: el vínculo es por cuenta.
  listasMock.porCuenta = {
    principal: [lista("1", "General IGZ"), lista("2", "Mayorista IGZ")],
    mdp: [lista("1", "General MDP"), lista("7", "Mayorista MDP")],
  }
  listasMock.cuentasFallidas = []
  login(adminA)
})
afterAll(async () => {
  await truncateAll()
})

describe("autorización", () => {
  it("sin sesión 401 y operator 404, en GET, POST y PATCH", async () => {
    session = {}
    for (const res of [await ruta.GET(req("GET")), await ruta.POST(req("POST", {})), await ruta.PATCH(req("PATCH", {}))]) expect(res.status).toBe(401)
    login(operador)
    for (const res of [
      await ruta.GET(req("GET")),
      await ruta.POST(req("POST", { listaId: general, cuentaId: mdpA, alegraPriceListId: "1" })),
      await ruta.PATCH(req("PATCH", { cuentaId: mdpA, sitioOrigen: "https://luz.cliente.example" })),
    ]) {
      expect(res.status).toBe(404)
      expect(await res.json()).toEqual(NOT_FOUND)
    }
    expect(await filas(sql`SELECT 1 FROM lista_precio_fuente_alegra`)).toHaveLength(0)
  })
})

describe("GET", () => {
  it("principal + secundarias activas, en calculo, con las listas de Alegra de cada una", async () => {
    const res = await ruta.GET(req("GET"))
    expect(res.status).toBe(200)
    expect(res.headers.get("Cache-Control")).toBe("private, no-store")
    const r = await json(res)
    expect(r.cuentas.map((c: Fila) => [c.slug, c.principal, c.modo, c.configurada])).toEqual([
      ["igz", true, "calculo", false],
      ["mdp", false, "calculo", false],
    ])
    expect(r.listasAlegra[principalA]).toEqual([{ id: "1", nombre: "General IGZ" }, { id: "2", nombre: "Mayorista IGZ" }])
    expect(r.listasAlegra[mdpA]).toEqual([{ id: "1", nombre: "General MDP" }, { id: "7", nombre: "Mayorista MDP" }])
    expect(r.vinculos).toEqual([])
    expect(JSON.stringify(r)).not.toContain(mdpB)
  })

  it("avisa las cuentas cuyas listas no se pudieron leer", async () => {
    listasMock.porCuenta = { principal: listasMock.porCuenta.principal }
    listasMock.cuentasFallidas = ["mdp"]
    const r = await json(await ruta.GET(req("GET")))
    expect(r.cuentasConAviso).toEqual(["Mar del Plata"])
    expect(r.listasAlegra[mdpA]).toEqual([])
  })
})

describe("POST vínculo", () => {
  it("guarda el vínculo, crea la fila de la cuenta en calculo y deja historial", async () => {
    const res = await ruta.POST(req("POST", { listaId: general, cuentaId: mdpA, alegraPriceListId: "1" }))
    expect(res.status).toBe(200)
    expect((await json(res)).vinculo).toMatchObject({ listaId: general, cuentaId: mdpA, alegraPriceListId: "1", alegraPriceListNombre: "General MDP", updatedPor: "a@example.com" })
    expect(await filas(sql`SELECT tenant_id, cuenta_id, modo FROM precios_fuente_cuenta`)).toEqual([{ tenant_id: A, cuenta_id: mdpA, modo: "calculo" }])
    const h = await filas(sql`SELECT tipo, objeto, lista_id, antes, despues, usuario FROM precios_online_cambios WHERE tenant_id = ${A}`)
    expect(h).toEqual([
      {
        tipo: "fuente_vinculo",
        objeto: `fuente:${mdpA}:${general}`,
        lista_id: general,
        antes: null,
        despues: expect.objectContaining({ alegraPriceListId: "1", alegraPriceListNombre: "General MDP", cuenta: "mdp", listaNombre: "General" }),
        usuario: "a@example.com",
      },
    ])
  })

  it("una lista que existe sólo en OTRA cuenta se rechaza (422), sin escribir nada", async () => {
    // "2" es de la principal, no de mdp.
    const res = await ruta.POST(req("POST", { listaId: mayorista, cuentaId: mdpA, alegraPriceListId: "2" }))
    expect(res.status).toBe(422)
    expect((await json(res)).error).toBe("La lista de Alegra indicada no existe en la cuenta Mar del Plata. Seleccione una de esa cuenta.")
    expect(await filas(sql`SELECT 1 FROM lista_precio_fuente_alegra`)).toHaveLength(0)
    expect(await filas(sql`SELECT 1 FROM precios_fuente_cuenta`)).toHaveLength(0)
  })

  it("mismo id de lista en dos cuentas: cada vínculo guarda el nombre de SU cuenta", async () => {
    await ruta.POST(req("POST", { listaId: general, cuentaId: principalA, alegraPriceListId: "1" }))
    await ruta.POST(req("POST", { listaId: general, cuentaId: mdpA, alegraPriceListId: "1" }))
    const v = await filas(sql`SELECT cuenta_id, alegra_price_list_nombre FROM lista_precio_fuente_alegra ORDER BY alegra_price_list_nombre`)
    expect(v).toEqual([
      { cuenta_id: principalA, alegra_price_list_nombre: "General IGZ" },
      { cuenta_id: mdpA, alegra_price_list_nombre: "General MDP" },
    ])
  })

  it("si no se pudieron leer las listas de esa cuenta: 409 en usted", async () => {
    listasMock.porCuenta = {}
    listasMock.cuentasFallidas = ["principal", "mdp"]
    const res = await ruta.POST(req("POST", { listaId: general, cuentaId: mdpA, alegraPriceListId: "1" }))
    expect(res.status).toBe(409)
    expect((await json(res)).error).toMatch(/Inténtelo nuevamente/)
  })

  it("cuenta de otro tenant, cuenta inactiva o lista inexistente: 404", async () => {
    const [{ id: inactiva }] = await filas(sql`SELECT id FROM alegra_cuentas WHERE tenant_id = ${A} AND slug = 'vieja'`)
    for (const body of [
      { listaId: general, cuentaId: mdpB, alegraPriceListId: "1" },
      { listaId: general, cuentaId: inactiva, alegraPriceListId: "1" },
      { listaId: "33333333-3333-4333-8333-333333333333", cuentaId: mdpA, alegraPriceListId: "1" },
    ]) {
      expect((await ruta.POST(req("POST", body))).status).toBe(404)
    }
    expect(await filas(sql`SELECT 1 FROM lista_precio_fuente_alegra`)).toHaveLength(0)
  })

  it("la lista de otro tenant no se puede vincular desde este tenant", async () => {
    const listaB = await seedLista(B, "General", "1.5", { esReferencia: true })
    expect((await ruta.POST(req("POST", { listaId: listaB, cuentaId: mdpA, alegraPriceListId: "1" }))).status).toBe(404)
  })

  it("cambiar y quitar el vínculo deja una entrada de historial por cambio; repetir el mismo no", async () => {
    await ruta.POST(req("POST", { listaId: general, cuentaId: mdpA, alegraPriceListId: "1" }))
    await ruta.POST(req("POST", { listaId: general, cuentaId: mdpA, alegraPriceListId: "1" }))
    await ruta.POST(req("POST", { listaId: general, cuentaId: mdpA, alegraPriceListId: "7" }))
    const quitar = await ruta.POST(req("POST", { listaId: general, cuentaId: mdpA, alegraPriceListId: null }))
    expect(await json(quitar)).toEqual({ vinculo: null })
    expect(await filas(sql`SELECT 1 FROM lista_precio_fuente_alegra`)).toHaveLength(0)
    // La fila de la cuenta queda (en calculo): quitar un vínculo no cambia el modo.
    expect(await filas(sql`SELECT modo FROM precios_fuente_cuenta`)).toEqual([{ modo: "calculo" }])
    const h = await filas(sql`SELECT antes->>'alegraPriceListId' AS antes, despues->>'alegraPriceListId' AS despues FROM precios_online_cambios ORDER BY creado_at`)
    expect(h).toEqual([
      { antes: null, despues: "1" },
      { antes: "1", despues: "7" },
      { antes: "7", despues: null },
    ])
  })

  it("no cambia el modo de una cuenta que ya está en alegra", async () => {
    await ruta.POST(req("POST", { listaId: general, cuentaId: mdpA, alegraPriceListId: "1" }))
    await db().execute(sql`UPDATE precios_fuente_cuenta SET modo = 'alegra' WHERE cuenta_id = ${mdpA}::uuid`)
    await ruta.POST(req("POST", { listaId: mayorista, cuentaId: mdpA, alegraPriceListId: "7" }))
    expect(await filas(sql`SELECT modo FROM precios_fuente_cuenta`)).toEqual([{ modo: "alegra" }])
  })

  it("body inválido: 400", async () => {
    const res = await ruta.POST(req("POST", { listaId: "x", cuentaId: mdpA, alegraPriceListId: "1" }))
    expect(res.status).toBe(400)
  })
})

describe("PATCH sitio", () => {
  it("normaliza el origen, crea la fila en calculo y deja historial", async () => {
    const res = await ruta.PATCH(req("PATCH", { cuentaId: mdpA, sitioOrigen: " https://Luz.Cliente.example/tienda?x=1 " }))
    expect(res.status).toBe(200)
    expect(await json(res)).toEqual({ sitioOrigen: "https://luz.cliente.example" })
    expect(await filas(sql`SELECT modo, sitio_origen FROM precios_fuente_cuenta`)).toEqual([{ modo: "calculo", sitio_origen: "https://luz.cliente.example" }])
    expect(await filas(sql`SELECT tipo, objeto FROM precios_online_cambios`)).toEqual([{ tipo: "fuente_vinculo", objeto: `fuente-sitio:${mdpA}` }])
  })

  it("rechaza http no local y exige sitio en una secundaria; en la principal vacío = sitio principal", async () => {
    expect((await ruta.PATCH(req("PATCH", { cuentaId: mdpA, sitioOrigen: "http://luz.cliente.example" }))).status).toBe(422)
    expect((await ruta.PATCH(req("PATCH", { cuentaId: mdpA, sitioOrigen: "" }))).status).toBe(422)
    const p = await ruta.PATCH(req("PATCH", { cuentaId: principalA, sitioOrigen: "" }))
    expect(p.status).toBe(200)
    expect(await json(p)).toEqual({ sitioOrigen: null })
  })

  it("un sitio no puede ser de dos cuentas", async () => {
    await ruta.PATCH(req("PATCH", { cuentaId: mdpA, sitioOrigen: "https://luz.cliente.example" }))
    const res = await ruta.PATCH(req("PATCH", { cuentaId: principalA, sitioOrigen: "https://luz.cliente.example" }))
    expect(res.status).toBe(409)
    expect((await json(res)).error).toBe("Ese sitio ya está asignado a otra cuenta.")
  })

  it("cuenta de otro tenant: 404", async () => {
    expect((await ruta.PATCH(req("PATCH", { cuentaId: mdpB, sitioOrigen: "https://otra.cliente.example" }))).status).toBe(404)
  })
})
