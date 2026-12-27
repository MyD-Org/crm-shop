import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { eq, sql } from "drizzle-orm"
import { NextRequest } from "next/server"
import { getDb } from "@/db"
import { adminUsers } from "@/db/schema"
import type { Linea, ResumenLinea } from "@/lib/mostrador/lineas"
import type { LineaConProductos } from "@/lib/mostrador/lineas-repo"
import { seedOperator, truncateAll } from "./helpers"
import { sembrarMostrador, sembrarProducto } from "./mostrador-seed"

// Catálogo por línea contra Postgres real, con el guard real. Datos inventados.

let session: Record<string, unknown>
let host = "tenant-a"

vi.mock("next/headers", () => ({
  cookies: async () => ({}),
  headers: async () => new Headers({ "x-tenant-id": host }),
}))
vi.mock("iron-session", () => ({ getIronSession: async () => session }))

const lista = await import("@/app/api/admin/mostrador/lineas/route")
const una = await import("@/app/api/admin/mostrador/lineas/[slug]/route")
const { guardarLinea } = await import("@/lib/mostrador/lineas-repo")

const A = "tenant-a"
const B = "tenant-b"
const m = (src: string) => ({ src, w: 10, h: 10 })
const linea = (slug: string): Linea => ({
  slug, nombre: slug, marca: "Marca", rotuloEscenas: "Obras",
  portada: { titulo: `Línea ${slug}`, texto: "", foto: m(`lineas/${slug}.webp`), foco: [0.5, 0.5] },
  escenas: [], grupos: [{ id: "g", nombre: "G" }],
  familias: [
    { id: "f", nombre: "F", corto: "", texto: "", grupos: ["g"], fotos: [], datos: [], opciones: [], variantes: [{ producto: "p1", valores: {} }] },
    { id: "baja", nombre: "Baja", corto: "", texto: "", grupos: ["g"], fotos: [], datos: [], opciones: [], variantes: [{ producto: "p2", valores: {} }] },
  ],
})
const req = (ruta: string) => new NextRequest(`http://${host}.localhost${ruta}`, { headers: { host: `${host}.localhost` } })
const ver = (slug: string) => una.GET(req(`/api/admin/mostrador/lineas/${slug}`), { params: Promise.resolve({ slug }) })
const slugs = async () => ((await (await lista.GET(req("/api/admin/mostrador/lineas"))).json()) as { lineas: ResumenLinea[] }).lineas.map((l) => l.slug)

function login(userId: string, tenant = A) {
  host = tenant
  session = { mfa: "ok", userId, role: "operator", tenantId: tenant, name: "Ana", email: "ana@cliente.example", save: async () => {} }
}

let vendedorB: string
beforeEach(async () => {
  vi.stubEnv("R2_SHOP_MEDIA_PUBLIC_URL", "https://fotos.test")
  await truncateAll()
  await getDb().execute(sql`truncate table alegra_cuentas, mostrador_lineas cascade`)
  const cuenta = await sembrarMostrador(A)
  await sembrarMostrador(B)
  const vendedor = await seedOperator(A, { email: "vende@cliente.example" })
  vendedorB = await seedOperator(B, { email: "otro@cliente.example" })
  await getDb().update(adminUsers).set({ seccionesPermitidas: ["mostrador"] }).where(eq(adminUsers.role, "operator"))
  login(vendedor)
  await sembrarProducto(A, cuenta, { id: "p1", name: "Uno", stock: 3, precios: [["1", 100]] })
  await sembrarProducto(A, cuenta, { id: "p2", name: "Dos", estado: "inactive" })
  await guardarLinea(A, linea("segunda"), { orden: 2, activa: true })
  await guardarLinea(A, linea("primera"), { orden: 1, activa: true })
  await guardarLinea(A, linea("apagada"), { orden: 0, activa: false })
})
afterAll(() => vi.unstubAllEnvs())

describe("líneas del Mostrador", () => {
  it("lista las activas en su orden, con la foto lista para mostrar", async () => {
    expect(await slugs()).toEqual(["primera", "segunda"])
    const r = await (await lista.GET(req("/api/admin/mostrador/lineas"))).json()
    expect(r.lineas[0].foto.src).toBe("https://fotos.test/lineas/primera.webp")
  })
  it("una línea trae precio y stock de ahora, sin lo que no se vende y sin costos", async () => {
    const res = await ver("primera")
    expect(res.status).toBe(200)
    const texto = await res.text()
    const r = JSON.parse(texto) as LineaConProductos
    expect(r.linea.familias.map((f) => f.id)).toEqual(["f"])
    expect(r.productos).toMatchObject([{ id: "p1", stock: 3, precios: { lista: 121 } }])
    expect(texto).not.toMatch(/987\.65|876\.54|765\.43|Proveedor Secreto/)
  })
  it.each(["apagada", "no-existe", "Mal Escrito"])("%s → 404", async (slug) => expect((await ver(slug)).status).toBe(404))
  it("volver a guardar reemplaza", async () => {
    await guardarLinea(A, { ...linea("primera"), nombre: "Nueva" }, { orden: 3, activa: true })
    expect(await slugs()).toEqual(["segunda", "primera"])
  })
  it("otra empresa no la ve", async () => {
    login(vendedorB, B)
    expect(await slugs()).toEqual([])
    expect((await ver("primera")).status).toBe(404)
  })
  it("sin la sección no existe", async () => {
    await getDb().update(adminUsers).set({ seccionesPermitidas: ["catalogo"] }).where(eq(adminUsers.role, "operator"))
    expect((await lista.GET(req("/api/admin/mostrador/lineas"))).status).toBe(404)
    expect((await ver("primera")).status).toBe(404)
  })
})
