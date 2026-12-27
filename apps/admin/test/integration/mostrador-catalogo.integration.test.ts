import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { eq, sql } from "drizzle-orm"
import { NextRequest } from "next/server"
import { getDb } from "@/db"
import { adminUsers, shopCategories } from "@/db/schema"
import { POR_PAGINA, type InicioCatalogo } from "@/lib/mostrador/catalogo"
import type { ResultadoCatalogo } from "@/lib/mostrador/catalogo-repo"
import { seedOperator, truncateAll } from "./helpers"
import { quitarConfig, sembrarMostrador, sembrarOverlay, sembrarProducto, type Producto } from "./mostrador-seed"

// Catálogo visual del Mostrador contra Postgres real, con el guard real. Datos inventados.

let session: Record<string, unknown>
let host = "tenant-a"

vi.mock("next/headers", () => ({
  cookies: async () => ({}),
  headers: async () => new Headers({ "x-tenant-id": host }),
}))
vi.mock("iron-session", () => ({ getIronSession: async () => session }))

const catalogo = await import("@/app/api/admin/mostrador/catalogo/route")
const inicio = await import("@/app/api/admin/mostrador/catalogo/inicio/route")

const A = "tenant-a"
const B = "tenant-b"
const db = () => getDb()
let cuentaA: string
let cuentaB: string
let luz: string
let colgantes: string
let exteriores: string
let cables: string

function login(userId: string, tenant = A) {
  host = tenant
  session = { mfa: "ok", userId, role: "operator", tenantId: tenant, name: "Ana", email: "ana@cliente.example", save: async () => {} }
}
const req = (ruta: string) => new NextRequest(`http://${host}.localhost${ruta}`, { headers: { host: `${host}.localhost` } })
const ver = async (consulta = ""): Promise<ResultadoCatalogo> => {
  const res = await catalogo.GET(req(`/api/admin/mostrador/catalogo?${consulta}`))
  expect(res.status).toBe(200)
  return res.json()
}
const ids = async (consulta = "") => (await ver(consulta)).items.map((p) => p.id)
const abrirInicio = async (): Promise<InicioCatalogo> => (await inicio.GET(req("/api/admin/mostrador/catalogo/inicio"))).json()

async function categoria(tenantId: string, nombre: string, orden: number, parentId?: string) {
  const [c] = await db().insert(shopCategories)
    .values({ tenantId, nombre, slug: nombre.toLowerCase().replace(/\W+/g, "-"), orden, parentId, nivel: parentId ? 2 : 1 })
    .returning({ id: shopCategories.id })
  return c.id
}
const foto = (n: string) => [{ key: `productos/${n}-320.webp`, w: 320 }]
async function producto(p: Producto, categoriaId?: string, conFoto = false, tenant = A) {
  await sembrarProducto(tenant, tenant === A ? cuentaA : cuentaB, p)
  await sembrarOverlay(tenant, p.id, { categoriaId, fotos: conFoto ? foto(p.id) : [] })
}

beforeEach(async () => {
  vi.stubEnv("R2_SHOP_MEDIA_PUBLIC_URL", "https://fotos.test")
  await truncateAll()
  await db().execute(sql`truncate table alegra_cuentas cascade`)
  cuentaA = await sembrarMostrador(A)
  cuentaB = await sembrarMostrador(B)
  const vendedor = await seedOperator(A, { email: "vende@cliente.example" })
  await db().update(adminUsers).set({ seccionesPermitidas: ["mostrador"] }).where(eq(adminUsers.role, "operator"))
  login(vendedor)

  const elec = await categoria(A, "ELECTRICIDAD", 1)
  luz = await categoria(A, "ILUMINACION", 2)
  cables = await categoria(A, "Cables", 1, elec)
  colgantes = await categoria(A, "Colgantes", 1, luz)
  exteriores = await categoria(A, "Luminarias exteriores", 2, luz)
  await producto({ id: "c1", name: "Campana chica", brand: "Uno", stock: 0, atributos: [["color", "negro"]] }, colgantes, true)
  await producto({ id: "c2", name: "Campana grande", brand: "Dos", stock: 3, atributos: [["color", "blanco"], ["ip", 65]] }, colgantes)
  await producto({ id: "e1", name: "Farola de jardín", brand: "Uno", stock: 2, atributos: [["montaje", "aplicar"], ["tono", "calido"]] }, exteriores, true)
  await producto({ id: "l1", name: "Panel para embutir", brand: "Uno", stock: 1, atributos: [["montaje", "embutir"], ["ip", 44]] }, luz)
  await producto({ id: "k1", name: "Cable celeste", stock: 9 }, cables)
  await producto({ id: "s1", name: "Reflector sin categoría para intemperie", stock: 0 })
})

afterAll(async () => {
  vi.unstubAllEnvs()
  await truncateAll()
})

describe("categorías", () => {
  it("una principal trae lo suyo y lo de sus hijas; primero con stock, después con foto", async () => {
    const r = await ver(`cat=${luz}`)
    expect(r.items.map((p) => p.id)).toEqual(["e1", "c2", "l1", "c1"])
    expect(r.total).toBe(4)
    expect(r.camino).toEqual([{ id: luz, nombre: "Iluminacion" }])
    expect(r.facetas.categorias).toEqual([
      { id: colgantes, nombre: "Colgantes", n: 2 },
      { id: exteriores, nombre: "Luminarias exteriores", n: 1 },
    ])
    expect((await ver(`cat=${colgantes}`)).camino.map((c) => c.id)).toEqual([luz, colgantes])
  })
  it("sin categoría también aparece lo que no tiene ninguna", async () => {
    const r = await ver()
    expect(r.total).toBe(6)
    expect(r.items.map((p) => p.id)).toContain("s1")
    expect(r.facetas.categorias.map((c) => c.n)).toEqual([1, 4])
  })
  it("el inicio: cantidades con las hijas y la foto de un producto, o la propia", async () => {
    await db().update(shopCategories).set({ imagenKey: "cat/ext.webp" }).where(eq(shopCategories.id, exteriores))
    const { principales } = await abrirInicio()
    expect(principales.map((p) => [p.nombre, p.n])).toEqual([["Electricidad", 1], ["Iluminacion", 4]])
    expect(principales[1].hijas).toEqual([
      { id: colgantes, nombre: "Colgantes", n: 2, fotoUrl: "https://fotos.test/productos/c1-320.webp" },
      { id: exteriores, nombre: "Luminarias exteriores", n: 1, fotoUrl: "https://fotos.test/cat/ext.webp" },
    ])
    expect(principales[0].hijas[0].fotoUrl).toBeNull()
  })
})

describe("filtros", () => {
  it("la colocación que no está cargada la dice la categoría", async () => {
    expect(await ids(`cat=${luz}&montaje=colgante`)).toEqual(["c2", "c1"])
    expect(await ids(`cat=${luz}&montaje=embutir&montaje=aplicar`)).toEqual(["e1", "l1"])
  })
  it("exterior: por grado IP, por categoría o por el nombre", async () => {
    expect((await ids("exterior=1")).sort()).toEqual(["c2", "e1", "s1"])
  })
  it("se cruzan entre grupos y cada cantidad es lo que quedaría al elegirla", async () => {
    const r = await ver(`cat=${luz}&color=negro`)
    expect(r.items.map((p) => p.id)).toEqual(["c1"])
    expect(r.facetas.grupos.color).toEqual([{ valor: "blanco", n: 1 }, { valor: "negro", n: 1 }])
    expect(r.facetas.grupos.marca).toEqual([{ valor: "Uno", n: 1 }])
    expect(r.facetas).toMatchObject({ conStock: 0, exterior: 0 })
    expect((await ver(`cat=${luz}&color=negro&stock=1`)).total).toBe(0)
  })
  it("lo escrito busca dentro de lo filtrado, y el nombre va antes que la descripción", async () => {
    await producto({ id: "d1", name: "Soporte", description: "Para campana", stock: 50 }, colgantes, true)
    expect(await ids(`cat=${luz}&q=campana`)).toEqual(["c2", "c1", "d1"])
    expect(await ids(`cat=${cables}&q=campana`)).toEqual([])
    expect(await ids("q=farola%20jardin")).toEqual(["e1"])
  })
  it("lo que no se entiende se ignora", async () => {
    expect((await ver("cat=%27%20OR%201%3D1&desde=-3&color=")).total).toBe(6)
  })
})

it("de a páginas, sin repetir ni saltear", async () => {
  for (let i = 0; i < POR_PAGINA; i++) await producto({ id: `x${i}`, name: "Colgante igual", stock: 1 }, colgantes)
  const primera = await ver(`cat=${colgantes}`)
  const segunda = await ver(`cat=${colgantes}&desde=${POR_PAGINA}`)
  expect([primera.items.length, segunda.items.length, primera.total]).toEqual([POR_PAGINA, 2, POR_PAGINA + 2])
  expect(new Set([...primera.items, ...segunda.items].map((p) => p.id)).size).toBe(POR_PAGINA + 2)
})

it("no devuelve costos", async () => {
  const texto = JSON.stringify([await ver(), await abrirInicio()])
  for (const s of ["987.65", "876.54", "765.43", "Proveedor Secreto", "costo"]) expect(texto).not.toContain(s)
})

it("cada empresa ve lo suyo, y la categoría de otra no abre nada", async () => {
  const ajena = await categoria(B, "Iluminación", 1)
  await producto({ id: "b1", name: "Ajeno" }, ajena, false, B)
  expect((await ver(`cat=${ajena}`)).total).toBe(0)
  expect(await ids()).not.toContain("b1")
  const otro = await seedOperator(B, { email: "vende-b@cliente.example" })
  await db().update(adminUsers).set({ seccionesPermitidas: ["mostrador"] }).where(eq(adminUsers.id, otro))
  login(otro, B)
  expect(await ids()).toEqual(["b1"])
  expect((await abrirInicio()).principales.map((p) => p.id)).toEqual([ajena])
})

it("sin la sección o con el Mostrador apagado, no existe", async () => {
  await quitarConfig(A)
  expect((await catalogo.GET(req("/api/admin/mostrador/catalogo"))).status).toBe(404)
  expect((await inicio.GET(req("/api/admin/mostrador/catalogo/inicio"))).status).toBe(404)
  await sembrarMostrador(A).catch(() => {})
  await db().update(adminUsers).set({ seccionesPermitidas: ["pedidos"] })
  expect((await catalogo.GET(req("/api/admin/mostrador/catalogo"))).status).toBeGreaterThanOrEqual(403)
})
