import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { sql } from "drizzle-orm"
import { NextRequest } from "next/server"
import { getDb } from "@/db"
import { invalidateTenantRegistry } from "@/lib/tenants"
import { seedOperator, truncateAll } from "./helpers"
import { activarSucursal, sembrarMostrador, sembrarProducto } from "./mostrador-seed"

let session: Record<string, unknown>
let tenant = "tenant-a"

vi.mock("next/headers", () => ({
  cookies: async () => ({}),
  headers: async () => new Headers({ "x-tenant-id": tenant }),
}))
vi.mock("iron-session", () => ({ getIronSession: async () => session }))

const lista = await import("@/app/api/admin/mostrador/pedidos/route")
const uno = await import("@/app/api/admin/mostrador/pedidos/[id]/route")
const cotizar = await import("@/app/api/admin/mostrador/pedidos/cotizar/route")

const ID = "11111111-1111-4111-8111-111111111111"
const otroId = (n: number) => ID.replace(/^1/, String(n))

function req(ruta: string, method = "GET", body?: unknown) {
  return new NextRequest(`http://${tenant}.localhost/api/admin/mostrador/pedidos${ruta}`, {
    method,
    headers: { host: `${tenant}.localhost`, origin: `http://${tenant}.localhost`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}
const ctx = (id: string) => ({ params: Promise.resolve({ id }) })
const crear = (body: unknown, q = "?sucursal=norte") => lista.POST(req(q, "POST", body))
const patch = (id: string, body: unknown, q = "?sucursal=norte") => uno.PATCH(req(`/${id}${q}`, "PATCH", body), ctx(id))
const put = (id: string, body: unknown) => uno.PUT(req(`/${id}?sucursal=norte`, "PUT", body), ctx(id))
const leer = async (q = "?sucursal=norte") => (await lista.GET(req(q))).json()

const pedido = (d: object = {}) => ({ id: ID, nombre: "Juan", medio: "lista", items: [{ id: "1", cantidad: 2 }], ...d })

async function entrar(t: string, secciones: string[] | null = ["mostrador"]) {
  tenant = t
  const userId = await seedOperator(t, { role: "operator", email: `v@${t}.example` })
  await getDb().execute(sql`UPDATE admin_users SET secciones_permitidas = ${secciones === null ? null : sql.raw(`ARRAY['${secciones.join("','")}']`)} WHERE id = ${userId}::uuid`)
  session = { mfa: "ok", userId, role: "operator", tenantId: t, name: "Ana", email: `v@${t}.example`, save: async () => {} }
}

let cuenta: string

beforeEach(async () => {
  await truncateAll()
  await getDb().execute(sql`truncate table alegra_cuentas cascade`)
  cuenta = await sembrarMostrador("tenant-a")
  await sembrarProducto("tenant-a", cuenta, { id: "1", name: "Térmica", code: "TM-1", barras: "7790001000019", precios: [["1", 100], ["2", 90], ["3", 80], ["4", 70]] })
  await sembrarProducto("tenant-a", cuenta, { id: "2", name: "Cable", code: "C-2", unidad: "meter", precios: [["1", 10]] })
  await sembrarProducto("tenant-a", cuenta, { id: "3", name: "Sin IVA", iva: null })
  await entrar("tenant-a")
})

afterAll(async () => {
  await truncateAll()
})

describe("enviar a la caja", () => {
  it("guarda la foto con los precios del servidor y sin costos", async () => {
    const r = await crear(pedido({ items: [{ id: "1", cantidad: 2, precios: { lista: 1 } }] }))
    expect(r.status).toBe(201)
    const p = await r.json()
    expect(p).toMatchObject({ id: ID, numero: 1, nombre: "Juan", estado: "en_caja", medio: "lista", version: 1 })
    expect(p.renglones).toEqual([{
      id: "1", cantidad: 2, nombre: "Térmica", codigo: "TM-1", barras: "7790001000019", unidad: "unit", fotoUrl: null, stock: 5,
      precios: { lista: 121, transferencia_debito: 108.9, efectivo: 96.8, mayorista: 84.7 },
    }])
    expect(JSON.stringify(p)).not.toMatch(/costo|987\.65|876\.54|765\.43|Proveedor/)
  })

  it("repetir el envío no crea otro; el número es correlativo aunque lleguen juntos", async () => {
    await crear(pedido())
    expect((await (await crear(pedido({ nombre: "Otro" }))).json()).nombre).toBe("Juan")
    await Promise.all([2, 3, 4].map((n) => crear(pedido({ id: otroId(n) }))))
    const { enCaja } = await leer()
    expect(enCaja.map((p: { numero: number }) => p.numero).sort()).toEqual([1, 2, 3, 4])
  })

  it("rechaza productos sin precio, inexistentes, una lista incompleta y datos inválidos", async () => {
    const faltan = await crear(pedido({ items: [{ id: "1", cantidad: 1 }, { id: "3", cantidad: 1 }, { id: "99", cantidad: 1 }] }))
    expect(faltan.status).toBe(409)
    expect(await faltan.json()).toMatchObject({ code: "productos", faltan: ["3", "99"] })
    const sinPrecio = await crear(pedido({ medio: "efectivo", items: [{ id: "2", cantidad: 1.5 }] }))
    expect((await sinPrecio.json()).code).toBe("sin_precio")
    expect((await crear(pedido({ id: "x" }))).status).toBe(400)
    expect((await crear(null)).status).toBe(400)
    expect((await leer()).enCaja).toEqual([])
  })

  it("cotizar no guarda nada", async () => {
    const r = await (await cotizar.POST(req("/cotizar?sucursal=norte", "POST", { items: [{ id: "2", cantidad: 1.5 }, { id: "3", cantidad: 1 }] }))).json()
    expect(r.renglones[0]).toMatchObject({ id: "2", cantidad: 1.5, precios: { lista: 12.1, efectivo: null } })
    expect(r.faltan).toEqual(["3"])
    expect((await leer()).enCaja).toEqual([])
  })
})

describe("en la caja", () => {
  it("un cambio de precio posterior no modifica el pedido enviado", async () => {
    await crear(pedido())
    await getDb().execute(sql`UPDATE catalog_alegra_precios_cuenta SET precios = '[{"idPriceList":"1","price":999}]' WHERE item_id = 'i-1'`)
    expect((await leer()).enCaja[0].renglones[0].precios.lista).toBe(121)
  })

  it("cobrar, y volver a la caja", async () => {
    await crear(pedido())
    const cobrado = await (await patch(ID, { version: 1, estado: "cobrado", medio: "transferencia_debito" })).json()
    expect(cobrado).toMatchObject({ estado: "cobrado", medio: "transferencia_debito", version: 2 })
    expect(cobrado.cerradoPor).toBeTruthy()
    const l = await leer()
    expect([l.enCaja.length, l.cerrados.length]).toEqual([0, 1])
    expect(await (await patch(ID, { version: 2, estado: "en_caja" })).json()).toMatchObject({ estado: "en_caja", cerradoAt: null, cerradoPor: null })
  })

  it("no se cobra un pedido que el vendedor acaba de modificar", async () => {
    await crear(pedido())
    const m = await put(ID, { version: 1, medio: "lista", nombre: "Juan", items: [{ id: "1", cantidad: 5 }] })
    expect(await m.json()).toMatchObject({ version: 2, renglones: [{ cantidad: 5 }] })
    const viejo = await patch(ID, { version: 1, estado: "cobrado", medio: "lista" })
    expect([viejo.status, (await viejo.json()).code]).toEqual([409, "conflicto"])
    expect((await patch(ID, { version: 2, estado: "cobrado", medio: "lista" })).status).toBe(200)
    expect((await put(ID, { version: 3, medio: "lista", items: [{ id: "1", cantidad: 1 }] })).status).toBe(409)
  })

  it("estado, medio o versión inválidos → 400; inexistente → 404", async () => {
    await crear(pedido())
    expect((await patch(ID, { version: 1, estado: "cobrado" })).status).toBe(400)
    expect((await patch(ID, { version: 1, estado: "otro" })).status).toBe(400)
    expect((await patch(ID, { estado: "anulado" })).status).toBe(400)
    expect((await patch(otroId(9), { version: 1, estado: "anulado" })).status).toBe(404)
    expect((await patch("no-uuid", { version: 1, estado: "anulado" })).status).toBe(404)
  })
})

describe("aislamiento", () => {
  it("otra sucursal no lo ve ni lo cambia", async () => {
    await crear(pedido())
    await activarSucursal("tenant-a", "sur", cuenta)
    expect((await leer("?sucursal=sur")).enCaja).toEqual([])
    expect((await patch(ID, { version: 1, estado: "anulado" }, "?sucursal=sur")).status).toBe(404)
  })

  it("otra empresa no lo ve, no lo cambia ni lo pisa con el mismo id", async () => {
    await crear(pedido())
    const cuentaB = await sembrarMostrador("tenant-b")
    await sembrarProducto("tenant-b", cuentaB, { id: "1", name: "De B" })
    invalidateTenantRegistry()
    await entrar("tenant-b")
    expect((await leer()).enCaja).toEqual([])
    expect((await patch(ID, { version: 1, estado: "anulado" })).status).toBe(404)
    expect((await crear(pedido({ nombre: "B" }))).status).toBe(409)
    const [f] = (await getDb().execute(sql`SELECT tenant_id, nombre, estado FROM mostrador_pedidos`)) as unknown as object[]
    expect(f).toEqual({ tenant_id: "tenant-a", nombre: "Juan", estado: "en_caja" })
  })

  it("sin la sección → 404 en todas", async () => {
    session = {}
    expect((await lista.GET(req("?sucursal=norte"))).status).toBe(401)
    await getDb().execute(sql`DELETE FROM admin_users`)
    await entrar("tenant-a", ["pedidos"])
    const estados = await Promise.all([
      lista.GET(req("?sucursal=norte")),
      crear(pedido()),
      put(ID, { version: 1 }),
      patch(ID, { version: 1 }),
      cotizar.POST(req("/cotizar?sucursal=norte", "POST", { items: [] })),
    ])
    expect(estados.map((r) => r.status)).toEqual([404, 404, 404, 404, 404])
  })
})
