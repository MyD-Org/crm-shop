import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { sql } from "drizzle-orm"
import { NextRequest } from "next/server"
import { getDb } from "@/db"
import { AlegraHttpError, AlegraRateLimitError, mapRawContactRow } from "@/lib/alegra"
import { upsertContactos } from "@/lib/alegra-contacts-repo"
import { invalidateTenantRegistry } from "@/lib/tenants"
import { seedOperator, truncateAll } from "./helpers"
import { sembrarMostrador, sembrarProducto } from "./mostrador-seed"

// Clientes del Mostrador: buscar, crear, ponerlos en el pedido y qué se manda a Alegra. Inventados.

let session: Record<string, unknown>
let tenant = "tenant-a"
let tareas: Promise<unknown>[] = []

vi.mock("next/headers", () => ({ cookies: async () => ({}), headers: async () => new Headers({ "x-tenant-id": tenant }) }))
vi.mock("iron-session", () => ({ getIronSession: async () => session }))
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (t: () => Promise<unknown>) => void tareas.push(t()),
}))
const vivo = vi.hoisted(() => ({ createContactRaw: vi.fn(), findContactRawByIdentifier: vi.fn(), searchContactsRaw: vi.fn(), getContactRaw: vi.fn() }))
vi.mock("@/lib/alegra", async (original) => ({ ...(await original<typeof import("@/lib/alegra")>()), ...vivo }))

const clientes = await import("@/app/api/admin/mostrador/clientes/route")
const pedido = await import("@/app/api/admin/mostrador/pedidos/[id]/route")
const { enviarClientesPendientes } = await import("@/lib/mostrador/clientes-alegra")

const CUIT = "20123456786"
let n = 0
const uuid = () => `11111111-1111-4111-8111-${String(++n).padStart(12, "0")}`
const contacto = (id: number, extra: object = {}) => ({ id, name: `Cliente ${id}`, status: "active", type: ["client"], ...extra })
const espejar = (cuenta: string, ...raws: object[]) => upsertContactos(tenant, raws.map((r) => mapRawContactRow(r as Record<string, unknown>)), "sync", { cuenta })

const req = (ruta: string, method = "GET", body?: unknown) =>
  new NextRequest(`http://${tenant}.localhost/api/admin/mostrador/${ruta}`, {
    method,
    headers: { host: `${tenant}.localhost`, origin: `http://${tenant}.localhost`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
const buscar = async (q = "", extra = "") => {
  const r = await clientes.GET(req(`clientes?sucursal=norte&q=${encodeURIComponent(q)}${extra}`))
  await Promise.all(tareas)
  return { status: r.status, ...(await r.json()) }
}
const nombres = async (q = "", extra = "") => ((await buscar(q, extra)).items as { nombre: string }[]).map((c) => c.nombre)
const crear = async (d: object) => {
  const r = await clientes.POST(req("clientes?sucursal=norte", "POST", { id: uuid(), nombre: "Ana Gómez", ...d }))
  await Promise.all(tareas)
  return { status: r.status, ...(await r.json()) }
}
const enviar = async (d: object = {}) => {
  const id = uuid()
  const cuerpo = { toma: uuid(), enviar: true, medio: "lista", items: [{ id: "1", cantidad: 1 }], ...d }
  const r = await pedido.PUT(req(`pedidos/${id}?sucursal=norte`, "PUT", cuerpo), { params: Promise.resolve({ id }) })
  return { status: r.status, ...(await r.json()) }
}
const patch = async (id: string, body: object) => {
  const r = await pedido.PATCH(req(`pedidos/${id}?sucursal=norte`, "PATCH", body), { params: Promise.resolve({ id }) })
  return { status: r.status, ...(await r.json()) }
}
const reabrirIntento = () => getDb().execute(sql`UPDATE mostrador_clientes SET alegra_intento_at = now() - interval '2 minutes'`)

async function entrar(t: string, seccion = "mostrador") {
  tenant = t
  const userId = await seedOperator(t, { role: "operator", email: `${seccion}@${t}.example` })
  await getDb().execute(sql`UPDATE admin_users SET secciones_permitidas = ARRAY[${seccion}] WHERE id = ${userId}::uuid`)
  session = { mfa: "ok", userId, role: "operator", tenantId: t, name: "Ana", email: `${seccion}@${t}.example`, save: async () => {} }
}

let cuenta: string

beforeEach(async () => {
  tareas = []
  for (const f of Object.values(vivo)) f.mockReset()
  vivo.createContactRaw.mockImplementation(async (_c, i) => contacto(900, {
    name: i.name, ivaCondition: i.ivaCondition, phonePrimary: i.phone, identification: i.identification,
  }))
  vivo.findContactRawByIdentifier.mockResolvedValue(null)
  vivo.searchContactsRaw.mockResolvedValue([])
  vi.stubEnv("VERCEL_ENV", "preview")
  vi.spyOn(console, "warn").mockImplementation(() => {})
  await truncateAll()
  await getDb().execute(sql`truncate table alegra_cuentas cascade`)
  invalidateTenantRegistry()
  cuenta = await sembrarMostrador("tenant-a")
  await sembrarProducto("tenant-a", cuenta, { id: "1", name: "Térmica", precios: [["1", 100]] })
  await entrar("tenant-a")
})

afterAll(async () => {
  vi.unstubAllEnvs()
  await truncateAll()
})

describe("buscar", () => {
  beforeEach(async () => {
    await espejar("dos",
      contacto(1, { name: "PÉREZ, Juan", identification: CUIT, ivaCondition: "IVA_RESPONSABLE", mobile: "+54 9 223 555-0112" }),
      contacto(2, { name: "Ferretería Pérez", email: "compras@ferreteria.example", identification: "30-71234567-1" }),
      contacto(3, { name: "Proveedor Pérez", type: ["provider"] }),
      contacto(4, { name: "Pérez Inactivo", status: "inactive" }),
    )
    await espejar("principal", contacto(5, { name: "Pérez de la otra cuenta" }))
  })

  it("por nombre sin tildes y en cualquier orden; sólo clientes activos de la cuenta de la sucursal", async () => {
    expect(await nombres("perez")).toEqual(["PÉREZ, Juan", "Ferretería Pérez"])
    expect(await nombres("juan pérez")).toEqual(["PÉREZ, Juan"])
    expect((await buscar("juan")).items).toEqual([
      { id: "a:1", nombre: "PÉREZ, Juan", documento: CUIT, iva: "IVA_RESPONSABLE", telefono: "+54 9 223 555-0112", alegra: "ok" },
    ])
  })
  it("por CUIT o DNI, teléfono escrito de cualquier forma, y correo", async () => {
    for (const q of ["20-12345678-6", "12.345.678", "223 555 0112", "02235550112", "+5492235550112"]) expect(await nombres(q), q).toEqual(["PÉREZ, Juan"])
    expect(await nombres("ferreteria.example")).toEqual(["Ferretería Pérez"])
    expect(await nombres("%")).toEqual([])
    expect(await nombres("zzz")).toEqual([])
  })
  it("sin escribir nada, los últimos usados en la sucursal", async () => {
    expect(await nombres()).toEqual([])
    await enviar({ cliente: "a:2" })
    await enviar({ cliente: "a:1" })
    await enviar({ cliente: "a:2" })
    expect(await nombres()).toEqual(["Ferretería Pérez", "PÉREZ, Juan"])
  })
  it("sin la sección Mostrador no se ven clientes", async () => {
    await entrar("tenant-a", "pedidos")
    expect((await clientes.GET(req("clientes?sucursal=norte&q=perez"))).status).toBe(404)
    expect((await crear({})).status).toBe(404)
  })
  it("otro negocio no los ve", async () => {
    await sembrarMostrador("tenant-b")
    await entrar("tenant-b")
    expect(await nombres("perez")).toEqual([])
  })
})

describe("buscar en Alegra", () => {
  it("trae el que se cargó allí hoy y queda disponible", async () => {
    vivo.searchContactsRaw.mockResolvedValue([contacto(7, { name: "Recién Cargado" })])
    expect(await nombres("recien")).toEqual([])
    expect(vivo.searchContactsRaw).not.toHaveBeenCalled()
    expect(await nombres("recien", "&alegra=1")).toEqual(["Recién Cargado"])
    expect(await nombres("recien")).toEqual(["Recién Cargado"])
  })
  it("si Alegra no contesta avisa", async () => {
    vivo.searchContactsRaw.mockRejectedValue(new AlegraRateLimitError("/contacts", ""))
    expect(await buscar("ana", "&alegra=1")).toMatchObject({ status: 502, code: "alegra" })
  })
})

describe("crear", () => {
  it("sólo con el nombre; aparece al buscar y fuera de producción no va a Alegra", async () => {
    const r = await crear({ nombre: " Ana  Gómez " })
    expect(r).toMatchObject({ status: 201, cliente: { nombre: "Ana Gómez", documento: null, iva: "FINAL_CONSUMER", alegra: "pendiente" } })
    expect((await buscar("gomez")).items).toEqual([{ ...r.cliente, alegra: "omitido" }])
    expect(vivo.createContactRaw).not.toHaveBeenCalled()
  })
  it("repetir el envío no crea otro, y un documento repetido devuelve el que ya está", async () => {
    const id = uuid()
    await Promise.all([crear({ id, documento: "12.345.678" }), crear({ id, documento: "12.345.678" })])
    expect(await nombres("gomez")).toEqual(["Ana Gómez"])
    await espejar("dos", contacto(1, { name: "PÉREZ, Juan", identification: CUIT }))
    expect(await crear({ nombre: "Juan", documento: "20-12345678-6", iva: "IVA_EXEMPT" })).toMatchObject({ status: 409, code: "existe", cliente: { id: "a:1" } })
    expect(await crear({ nombre: "Otra", documento: "12345678" })).toMatchObject({ status: 409, code: "existe", cliente: { nombre: "Ana Gómez" } })
  })
  it("datos inválidos → 400", async () => {
    expect((await crear({ nombre: "" })).status).toBe(400)
    expect((await crear({ documento: CUIT })).status).toBe(400)
  })
})

describe("en Alegra (producción)", () => {
  beforeEach(() => void vi.stubEnv("VERCEL_ENV", "production"))

  it("lo crea en la cuenta de la sucursal y pasa a verse como uno más, sin duplicarse", async () => {
    const { cliente } = await crear({ documento: CUIT, iva: "IVA_RESPONSABLE", telefono: "223 555-0112" })
    expect(vivo.createContactRaw).toHaveBeenCalledTimes(1)
    const [config, input] = vivo.createContactRaw.mock.calls[0]
    expect(config.alegraToken).toBe("tok-tenant-a")
    expect(input).toEqual({ name: "Ana Gómez", type: "client", ivaCondition: "IVA_RESPONSABLE", identification: CUIT, identificationType: "CUIT", phone: "223 555-0112" })
    expect((await buscar("gomez")).items).toMatchObject([{ id: "a:900", alegra: "ok" }])
    // El dispositivo todavía tiene el id anterior.
    expect((await enviar({ cliente: cliente.id })).cliente).toMatchObject({ id: "a:900", alegra: "ok" })
  })
  it("si ya estaba en Alegra con ese documento usa ése", async () => {
    vivo.findContactRawByIdentifier.mockResolvedValue(contacto(55, { name: "ANA GOMEZ", identification: CUIT }))
    await crear({ documento: CUIT, iva: "IVA_RESPONSABLE" })
    expect(vivo.createContactRaw).not.toHaveBeenCalled()
    expect((await buscar("gomez")).items).toMatchObject([{ id: "a:55" }])
  })
  it("si Alegra se corta queda pendiente y reintenta sin crear dos veces", async () => {
    vivo.createContactRaw.mockRejectedValueOnce(new Error("timeout"))
    expect((await crear({})).status).toBe(201)
    expect((await buscar("gomez")).items).toMatchObject([{ alegra: "pendiente" }])
    // El primer intento sí lo había creado.
    vivo.searchContactsRaw.mockResolvedValue([contacto(8, { name: "Ana Gómez Hijo" }), contacto(9, { name: "ana gomez" })])
    await reabrirIntento()
    await enviarClientesPendientes("tenant-a", cuenta)
    expect(vivo.createContactRaw).toHaveBeenCalledTimes(1)
    expect((await buscar("gomez")).items).toMatchObject([{ id: "a:9", alegra: "ok" }])
  })
  it("si Alegra lo rechaza, sigue sirviendo acá y no insiste", async () => {
    vivo.createContactRaw.mockRejectedValue(new AlegraHttpError(400, "/contacts", '{"code":2055,"message":"x"}'))
    const { cliente } = await crear({})
    expect((await enviar({ cliente: cliente.id })).cliente).toMatchObject({ nombre: "Ana Gómez", alegra: "error" })
    await reabrirIntento()
    await enviarClientesPendientes("tenant-a", cuenta)
    expect(vivo.createContactRaw).toHaveBeenCalledTimes(1)
  })
})

describe("en el pedido", () => {
  beforeEach(() => espejar("dos", contacto(1, { name: "PÉREZ, Juan", identification: CUIT, ivaCondition: "IVA_RESPONSABLE" })))

  it("el vendedor lo envía con el cliente; los datos los pone el servidor", async () => {
    expect(await enviar({ cliente: "a:1" })).toMatchObject({ status: 200, cliente: { id: "a:1", nombre: "PÉREZ, Juan", documento: CUIT, alegra: "ok" } })
    expect((await enviar()).cliente).toBeNull()
    expect(await enviar({ cliente: "a:77" })).toMatchObject({ status: 409, code: "cliente" })
    expect((await enviar({ cliente: { nombre: "x" } })).status).toBe(400)
  })
  it("el cajero lo pone, lo cambia y lo quita; con una versión vieja no", async () => {
    const p = await enviar()
    const con = await patch(p.id, { version: 1, cliente: "a:1" })
    expect(con).toMatchObject({ status: 200, version: 2, estado: "en_caja", cliente: { nombre: "PÉREZ, Juan" } })
    expect(await patch(p.id, { version: 1, cliente: null })).toMatchObject({ status: 409, code: "conflicto" })
    expect(await patch(p.id, { version: 2, cliente: null })).toMatchObject({ status: 200, cliente: null })
    await patch(p.id, { version: 3, estado: "cobrado", medio: "lista" })
    expect((await patch(p.id, { version: 4, cliente: "a:1" })).status).toBe(409)
  })
})
