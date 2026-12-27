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
const TOMA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const OTRA = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
/** Lo arma y lo manda a la caja. */
const crear = (body: object, q = "?sucursal=norte") => {
  const { id = ID, ...d } = body as { id?: string }
  return uno.PUT(req(`/${id}${q}`, "PUT", { toma: TOMA, enviar: true, ...d }), ctx(id))
}
const armar = (d: object = {}) => crear(pedido({ enviar: false, ...d }))
const accion = (accion: string, toma: string, q = "?sucursal=norte") => patch(ID, { accion, toma }, q)
const patch = (id: string, body: unknown, q = "?sucursal=norte") => uno.PATCH(req(`/${id}${q}`, "PATCH", body), ctx(id))
const leer = async (q = "?sucursal=norte") => (await lista.GET(req(q))).json()

const pedido = (d: object = {}) => ({ id: ID, medio: "lista", items: [{ id: "1", cantidad: 2 }], ...d })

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
    expect(r.status).toBe(200)
    const p = await r.json()
    expect(p).toMatchObject({ id: ID, numero: 1, nombre: null, estado: "en_caja", medio: "lista", version: 1 })
    expect(p.renglones).toEqual([{
      id: "1", cantidad: 2, nombre: "Térmica", codigo: "TM-1", barras: "7790001000019", unidad: "unit", fotoUrl: null, stock: 5,
      precios: { lista: 121, transferencia_debito: 108.9, efectivo: 96.8, mayorista: 84.7 },
    }])
    expect(JSON.stringify(p)).not.toMatch(/costo|987\.65|876\.54|765\.43|Proveedor/)
  })

  it("repetir el envío no crea otro; el número es correlativo aunque lleguen juntos", async () => {
    await crear(pedido())
    expect(await (await crear(pedido())).json()).toMatchObject({ numero: 1, version: 1 })
    expect((await crear(pedido({ medio: "efectivo" }))).status).toBe(409)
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
    expect((await crear(pedido({ id: "x" }))).status).toBe(404)
    expect((await crear(pedido({ toma: "x" }))).status).toBe(400)
    expect((await crear(pedido({ items: [] }))).status).toBe(400)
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

  it("al modificarlo sale de la caja y no se cobra hasta que vuelve, en el mismo lugar de la fila", async () => {
    await crear(pedido())
    await crear(pedido({ id: otroId(2) }))
    expect(await (await accion("tomar", OTRA)).json()).toMatchObject({ estado: "abierto", version: 2, tiene: "Operador" })
    const viejo = await patch(ID, { version: 1, estado: "cobrado", medio: "lista" })
    expect([viejo.status, (await viejo.json()).code]).toEqual([409, "conflicto"])
    expect((await patch(ID, { version: 2, estado: "cobrado", medio: "lista" })).status).toBe(409)
    expect((await leer()).enCaja.map((p: { numero: number }) => p.numero)).toEqual([2])
    const m = await (await crear(pedido({ toma: OTRA, items: [{ id: "1", cantidad: 5 }] }))).json()
    expect(m).toMatchObject({ numero: 1, version: 3, estado: "en_caja", renglones: [{ cantidad: 5 }] })
    expect((await leer()).enCaja.map((p: { numero: number }) => p.numero)).toEqual([1, 2])
    expect((await patch(ID, { version: 3, estado: "cobrado", medio: "lista" })).status).toBe(200)
    expect((await accion("tomar", OTRA)).status).toBe(409)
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

describe("pedidos abiertos", () => {
  it("se guarda mientras se arma, con número, y la caja no lo ve", async () => {
    expect(await (await armar()).json()).toMatchObject({ numero: 1, estado: "abierto", enviadoAt: null })
    await armar({ items: [{ id: "2", cantidad: 1.5 }], medio: "efectivo" })
    const { abiertos, enCaja } = await leer()
    expect(enCaja).toEqual([])
    expect(abiertos).toMatchObject([{ numero: 1, medio: "efectivo", toma: TOMA, renglones: [{ id: "2", cantidad: 1.5 }] }])
    expect((await patch(ID, { version: 2, estado: "cobrado", medio: "lista" })).status).toBe(409)
    expect((await patch(ID, { version: 2, estado: "en_caja" })).status).toBe(409)
  })

  it("otro vendedor lo sigue: el primero ya no lo pisa, lo envía ni lo descarta", async () => {
    await armar()
    const primero = session
    const userId = await seedOperator("tenant-a", { role: "operator", email: "beto@tenant-a.example" })
    await getDb().execute(sql`UPDATE admin_users SET name = 'Beto', secciones_permitidas = ARRAY['mostrador'] WHERE id = ${userId}::uuid`)
    session = { ...primero, userId, email: "beto@tenant-a.example" }
    expect(await (await accion("tomar", OTRA)).json()).toMatchObject({ tiene: "Beto", vendedor: "Operador", toma: OTRA, renglones: [{ cantidad: 2 }] })

    session = primero
    for (const r of [await armar({ items: [{ id: "1", cantidad: 9 }] }), await crear(pedido()), await accion("soltar", TOMA), await accion("descartar", TOMA)]) {
      expect(r.status).toBe(409)
      expect(await r.json()).toMatchObject({ code: "conflicto", pedido: { tiene: "Beto", estado: "abierto" } })
    }
    expect((await leer()).abiertos[0].renglones[0].cantidad).toBe(2)
  })

  it("en espera no lo tiene nadie; hay que seguirlo para cambiarlo", async () => {
    await armar()
    expect(await (await accion("soltar", TOMA)).json()).toMatchObject({ estado: "abierto", tiene: null, toma: null })
    expect((await armar()).status).toBe(409)
    expect((await accion("tomar", OTRA)).status).toBe(200)
    expect((await armar({ toma: OTRA })).status).toBe(200)
  })

  it("dos que lo siguen a la vez: queda uno solo", async () => {
    await armar()
    await accion("soltar", TOMA)
    await Promise.all([accion("tomar", TOMA), accion("tomar", OTRA)])
    const estados = [(await armar({ toma: TOMA })).status, (await armar({ toma: OTRA })).status]
    expect(estados.sort()).toEqual([200, 409])
  })

  it("descartado deja de verse; uno olvidado, también", async () => {
    await armar()
    await armar({ id: otroId(2) })
    expect((await accion("descartar", TOMA)).status).toBe(200)
    expect((await accion("tomar", OTRA)).status).toBe(409)
    expect((await leer()).abiertos).toHaveLength(1)
    await getDb().execute(sql`UPDATE mostrador_pedidos SET updated_at = now() - interval '8 days'`)
    expect(await leer()).toEqual({ abiertos: [], enCaja: [], cerrados: [] })
  })

  it("acción o toma inválidas → 400; inexistente → 404", async () => {
    expect((await accion("tomar", OTRA)).status).toBe(404)
    await armar()
    expect((await accion("otra", TOMA)).status).toBe(400)
    expect((await accion("tomar", "x")).status).toBe(400)
  })
})

describe("aislamiento", () => {
  it("otra sucursal no lo ve ni lo cambia", async () => {
    await crear(pedido())
    await activarSucursal("tenant-a", "sur", cuenta)
    expect((await leer("?sucursal=sur")).enCaja).toEqual([])
    expect((await patch(ID, { version: 1, estado: "anulado" }, "?sucursal=sur")).status).toBe(404)
    expect((await accion("tomar", OTRA, "?sucursal=sur")).status).toBe(404)
    expect((await crear(pedido(), "?sucursal=sur")).status).toBe(409)
  })

  it("otra empresa no lo ve, no lo cambia ni lo pisa con el mismo id", async () => {
    await crear(pedido())
    const cuentaB = await sembrarMostrador("tenant-b")
    await sembrarProducto("tenant-b", cuentaB, { id: "1", name: "De B", precios: [["1", 100], ["2", 90], ["3", 80], ["4", 70]] })
    invalidateTenantRegistry()
    await entrar("tenant-b")
    expect((await leer()).enCaja).toEqual([])
    expect((await patch(ID, { version: 1, estado: "anulado" })).status).toBe(404)
    expect((await accion("tomar", OTRA)).status).toBe(404)
    const pisar = await crear(pedido({ medio: "efectivo" }))
    expect([pisar.status, (await pisar.json()).pedido]).toEqual([409, null])
    const [f] = (await getDb().execute(sql`SELECT tenant_id, medio, estado FROM mostrador_pedidos`)) as unknown as object[]
    expect(f).toEqual({ tenant_id: "tenant-a", medio: "lista", estado: "en_caja" })
  })

  it("sin la sección → 404 en todas", async () => {
    session = {}
    expect((await lista.GET(req("?sucursal=norte"))).status).toBe(401)
    await getDb().execute(sql`DELETE FROM admin_users`)
    await entrar("tenant-a", ["pedidos"])
    const estados = await Promise.all([
      lista.GET(req("?sucursal=norte")),
      crear(pedido()),
      accion("tomar", OTRA),
      patch(ID, { version: 1 }),
      cotizar.POST(req("/cotizar?sucursal=norte", "POST", { items: [] })),
    ])
    expect(estados.map((r) => r.status)).toEqual([404, 404, 404, 404, 404])
  })
})
