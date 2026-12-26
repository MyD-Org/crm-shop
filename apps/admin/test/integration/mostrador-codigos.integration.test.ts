import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { sql } from "drizzle-orm"
import { NextRequest } from "next/server"
import { getDb } from "@/db"
import { invalidateTenantRegistry } from "@/lib/tenants"
import { seedOperator, truncateAll } from "./helpers"
import { sembrarMostrador, sembrarProducto } from "./mostrador-seed"

// Asociar códigos desde el Mostrador: qué abre cada código después, y qué se manda a Alegra.

let session: Record<string, unknown>
let tenant = "tenant-a"
let tareas: Promise<unknown>[] = []

vi.mock("next/headers", () => ({ cookies: async () => ({}), headers: async () => new Headers({ "x-tenant-id": tenant }) }))
vi.mock("iron-session", () => ({ getIronSession: async () => session }))
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (t: () => Promise<unknown>) => void tareas.push(t()),
}))
const enAlegra = vi.fn()
vi.mock("@/lib/alegra", async (original) => ({
  ...(await original<typeof import("@/lib/alegra")>()),
  actualizarCodigoBarras: (...a: unknown[]) => enAlegra(...a),
}))

const codigos = await import("@/app/api/admin/mostrador/codigos/route")
const codigo = await import("@/app/api/admin/mostrador/codigo/route")
const productos = await import("@/app/api/admin/mostrador/productos/route")
const { enviarCodigosPendientes } = await import("@/lib/mostrador/codigos-alegra")

const EAN = "2000000000015"
const itemAlegra = (codigoBarras: string | null) => ({ name: "x", prices: [{ idPriceList: "1", price: 100 }], status: "active", tipo: "simple", unidad: "unit", ivaPorcentaje: 21, codigoBarras })
let n = 0
const uuid = () => `11111111-1111-4111-8111-${String(++n).padStart(12, "0")}`

const req = (ruta: string, method = "GET", body?: unknown) =>
  new NextRequest(`http://${tenant}.localhost/api/admin/mostrador/${ruta}`, {
    method,
    headers: { host: `${tenant}.localhost`, origin: `http://${tenant}.localhost`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })

async function asociar(d: object) {
  const r = await codigos.POST(req("codigos?sucursal=norte", "POST", { id: uuid(), codigo: EAN, producto: null, desde: null, ...d }))
  await Promise.all(tareas)
  return { status: r.status, ...(await r.json()) }
}
const ids = async (r: Response) => ((await r.json()).items as { id: string }[]).map((p) => p.id)
const escanear = async (c = EAN) => ids(await codigo.GET(req(`codigo?sucursal=norte&c=${encodeURIComponent(c)}`)))
const buscar = async (q = EAN) => ids(await productos.GET(req(`productos?sucursal=norte&q=${encodeURIComponent(q)}`)))
const estado = async (c = EAN) => (await (await codigos.GET(req(`codigos?sucursal=norte&c=${c}`))).json()).asociacion
const llamadas = () => enAlegra.mock.calls.map((c) => [c[1], c[2], c[3]])

async function entrar(t: string, secciones = "mostrador") {
  tenant = t
  const userId = await seedOperator(t, { role: "operator", email: `v@${t}.example` })
  await getDb().execute(sql`UPDATE admin_users SET secciones_permitidas = ARRAY[${secciones}] WHERE id = ${userId}::uuid`)
  session = { mfa: "ok", userId, role: "operator", tenantId: t, name: "Ana", email: `v@${t}.example`, save: async () => {} }
}

let cuenta: string

beforeEach(async () => {
  tareas = []
  enAlegra.mockReset()
  enAlegra.mockImplementation(async (_c, _i, accion, c) => ({ kind: "ok", item: itemAlegra(accion === "poner" ? c : null) }))
  vi.stubEnv("VERCEL_ENV", "preview")
  vi.spyOn(console, "warn").mockImplementation(() => {})
  await truncateAll()
  await getDb().execute(sql`truncate table alegra_cuentas cascade`)
  invalidateTenantRegistry()
  cuenta = await sembrarMostrador("tenant-a")
  await sembrarProducto("tenant-a", cuenta, { id: "1", name: "Térmica", code: "TM-1" })
  await sembrarProducto("tenant-a", cuenta, { id: "2", name: "Cable", code: "C-2", barras: EAN })
  await sembrarProducto("tenant-a", cuenta, { id: "3", name: "Ficha", code: "445566-MARCA" })
  await entrar("tenant-a")
})

afterAll(async () => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  await truncateAll()
})

describe("asociar", () => {
  it("un código que nadie tenía: lo abren el escáner y el lector", async () => {
    expect(await escanear("123456")).toEqual([])
    expect(await asociar({ codigo: "123456", producto: "1" })).toMatchObject({ status: 200, ok: true })
    expect(await escanear("123456")).toEqual(["1"])
    expect(await buscar("123456")).toEqual(["1"])
    expect(await estado("123456")).toMatchObject({ al: expect.any(String), alegra: { estado: "omitido", motivo: "entorno" } })
  })

  it("corregir: pasa a ser del otro producto y de ninguno más, aunque Alegra diga lo contrario", async () => {
    expect(await escanear()).toEqual(["2"])
    expect((await asociar({ producto: "1", desde: "2" })).status).toBe(200)
    expect(await escanear()).toEqual(["1"])
    expect(await buscar()).toEqual(["1"])
  })

  it("también corrige un código que coincidía con la referencia de otro producto", async () => {
    expect(await escanear("445566")).toEqual(["3"])
    await asociar({ codigo: "445566", producto: "1", desde: "3" })
    expect(await escanear("445566")).toEqual(["1"])
  })

  it("quitar: el código no abre nada hasta asociarlo de nuevo", async () => {
    expect((await asociar({ desde: "2" })).status).toBe(200)
    expect(await escanear()).toEqual([])
    await asociar({ producto: "3" })
    expect(await escanear()).toEqual(["3"])
  })

  it("un producto puede tener varios códigos", async () => {
    await asociar({ codigo: "123456", producto: "1" })
    await asociar({ codigo: "654321", producto: "1" })
    expect([await escanear("123456"), await escanear("654321")]).toEqual([["1"], ["1"]])
  })

  it("repetir el envío no guarda dos veces y conserva la historia", async () => {
    const id = uuid()
    for (let i = 0; i < 2; i++) expect((await asociar({ id, producto: "1", desde: "2" })).status).toBe(200)
    await asociar({ producto: "3", desde: "1" })
    const filas = (await getDb().execute(sql`SELECT item_id, reemplazado_at IS NULL AS vigente FROM mostrador_codigos ORDER BY creado_at`)) as unknown as object[]
    expect([...filas]).toEqual([{ item_id: "i-1", vigente: false }, { item_id: "i-3", vigente: true }])
  })

  it("si otra persona lo cambió, no lo pisa; dos a la vez, gana una", async () => {
    expect(await asociar({ producto: "1" })).toMatchObject({ status: 409, code: "en_uso" })
    const r = await Promise.all([asociar({ producto: "1", desde: "2" }), asociar({ producto: "3", desde: "2" })])
    expect(r.map((x) => x.status).sort()).toEqual([200, 409])
  })

  it("rechaza un producto que no se vende, datos inválidos y a quien no tiene la sección", async () => {
    expect(await asociar({ codigo: "123456", producto: "99" })).toMatchObject({ status: 409, code: "producto" })
    expect((await asociar({ codigo: "a b", producto: "1" })).status).toBe(400)
    session = {}
    expect((await asociar({ producto: "1" })).status).toBe(401)
  })

  it("no cambia nada en otro negocio", async () => {
    await asociar({ producto: "1", desde: "2" })
    const otra = await sembrarMostrador("tenant-b")
    await sembrarProducto("tenant-b", otra, { id: "2", name: "Cable", barras: EAN })
    invalidateTenantRegistry()
    await entrar("tenant-b")
    expect(await escanear()).toEqual(["2"])
    expect(await estado()).toBeNull()
  })
})

describe("en Alegra", () => {
  it("fuera de producción no se escribe", async () => {
    await asociar({ producto: "1", desde: "2" })
    expect(enAlegra).not.toHaveBeenCalled()
  })

  it("en producción: primero lo saca del equivocado y después lo pone, en la cuenta de la sucursal", async () => {
    vi.stubEnv("VERCEL_ENV", "production")
    await asociar({ producto: "1", desde: "2" })
    expect(llamadas()).toEqual([["i-2", "quitar", EAN], ["i-1", "poner", EAN]])
    expect(enAlegra.mock.calls[0][0]).toMatchObject({ alegraEmail: "dos@cliente.example" })
    expect((await estado()).alegra).toEqual({ estado: "ok", motivo: null })
  })

  it("nunca en la cuenta principal", async () => {
    vi.stubEnv("VERCEL_ENV", "production")
    await getDb().execute(sql`UPDATE alegra_cuentas SET principal = false WHERE slug = 'principal'`)
    await getDb().execute(sql`UPDATE alegra_cuentas SET principal = true WHERE id = ${cuenta}::uuid`)
    await enviarCodigosPendientes("tenant-a", cuenta)
    const { configSecundaria } = await import("@/lib/alegra-cuentas-repo")
    expect(await configSecundaria("tenant-a", cuenta)).toBeNull()
    expect(enAlegra).not.toHaveBeenCalled()
  })

  it("si el producto conserva otro código se avisa; al liberarlo, entra", async () => {
    vi.stubEnv("VERCEL_ENV", "production")
    enAlegra.mockResolvedValueOnce({ kind: "otro_codigo", item: itemAlegra(EAN) })
    await asociar({ codigo: "123456", producto: "2" })
    expect((await estado("123456")).alegra).toEqual({ estado: "omitido", motivo: "otro_codigo" })
    expect(await escanear("123456")).toEqual(["2"])
    enAlegra.mockClear()
    await asociar({ producto: "1", desde: "2" })
    expect(llamadas()).toEqual([["i-2", "quitar", EAN], ["i-1", "poner", EAN], ["i-2", "poner", "123456"]])
    expect((await estado("123456")).alegra.estado).toBe("ok")
  })

  it("si Alegra no responde vale igual en el Mostrador y se reintenta", async () => {
    vi.stubEnv("VERCEL_ENV", "production")
    enAlegra.mockRejectedValueOnce(new Error("sin respuesta"))
    await asociar({ codigo: "123456", producto: "1" })
    expect(await escanear("123456")).toEqual(["1"])
    expect((await estado("123456")).alegra.estado).toBe("pendiente")
    await getDb().execute(sql`UPDATE mostrador_codigos SET alegra_intento_at = now() - interval '5 minutes'`)
    await enviarCodigosPendientes("tenant-a", cuenta)
    expect((await estado("123456")).alegra.estado).toBe("ok")
  })
})
