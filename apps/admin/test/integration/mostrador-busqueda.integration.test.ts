import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { eq, sql } from "drizzle-orm"
import { NextRequest } from "next/server"
import { getDb } from "@/db"
import { adminUsers } from "@/db/schema"
import { seedOperator, truncateAll } from "./helpers"
import {
  activarSucursal,
  LEIDO,
  quitarConfig,
  sembrarMostrador,
  sembrarOverlay,
  sembrarProducto,
  type Producto,
} from "./mostrador-seed"

// Rutas de búsqueda y ficha del Mostrador contra Postgres real, con el guard real. Datos inventados.

let session: Record<string, unknown>
let host = "tenant-a"

vi.mock("next/headers", () => ({
  cookies: async () => ({}),
  headers: async () => new Headers({ "x-tenant-id": host }),
}))
vi.mock("iron-session", () => ({ getIronSession: async () => session }))

const lista = await import("@/app/api/admin/mostrador/productos/route")
const ficha = await import("@/app/api/admin/mostrador/productos/[id]/route")
const codigo = await import("@/app/api/admin/mostrador/codigo/route")

const A = "tenant-a"
const B = "tenant-b"
const db = () => getDb()
let cuentaA: string
let cuentaB: string
let vendedorA: string
let vendedorB: string

function login(userId: string | null, tenant = A) {
  host = tenant
  session = userId
    ? { mfa: "ok", userId, role: "operator", tenantId: tenant, name: "Ana", email: "ana@cliente.example", save: async () => {} }
    : { save: async () => {} }
}

const req = (ruta: string) => new NextRequest(`http://${host}.localhost${ruta}`, { headers: { host: `${host}.localhost` } })
const pedir = (q: string, extra = "") => lista.GET(req(`/api/admin/mostrador/productos?q=${encodeURIComponent(q)}${extra}`))
const buscar = async (q: string) => {
  const res = await pedir(q)
  expect(res.status).toBe(200)
  return res.json()
}
const ids = async (q: string) => ((await buscar(q)).items as { id: string }[]).map((p) => p.id)
const abrir = (id: string, extra = "") =>
  ficha.GET(req(`/api/admin/mostrador/productos/${encodeURIComponent(id)}${extra}`), {
    params: Promise.resolve({ id: encodeURIComponent(id) }),
  })

const escanear = async (c: string) => {
  const res = await codigo.GET(req(`/api/admin/mostrador/codigo?c=${encodeURIComponent(c)}`))
  expect(res.status).toBe(200)
  return ((await res.json()).items as { id: string }[]).map((p) => p.id)
}

const producto = (p: Producto, tenant = A) => sembrarProducto(tenant, tenant === A ? cuentaA : cuentaB, p)

beforeEach(async () => {
  await truncateAll()
  await db().execute(sql`truncate table alegra_cuentas cascade`)
  cuentaA = await sembrarMostrador(A)
  cuentaB = await sembrarMostrador(B)
  vendedorA = await seedOperator(A, { email: "vende@cliente.example" })
  vendedorB = await seedOperator(B, { email: "vende-b@cliente.example" })
  await db().update(adminUsers).set({ seccionesPermitidas: ["mostrador"] }).where(eq(adminUsers.role, "operator"))
  login(vendedorA)
  vi.spyOn(console, "warn").mockImplementation(() => {})
})

afterAll(async () => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  await truncateAll()
})

describe("búsqueda", () => {
  beforeEach(async () => {
    await producto({ id: "1", name: "Cable unipolar celeste 2,5 mm", code: "CAB-250-AAA", brand: "Marca Uno" })
    await producto({ id: "2", name: "Cable unipolar negro 2.5 mm", code: "CAB-250-BBB", brand: "Marca Dos" })
    await producto({ id: "3", name: "Reflector LED 10W cálido", code: "RF10", barras: "7791234567898" })
    await producto({ id: "4", name: "Reflector LED 110W", code: "RF110W" })
  })

  it("palabras en cualquier orden, sin acentos y con coma o punto decimal", async () => {
    expect(await ids("celeste 2.5 CABLES")).toEqual(["1"])
    expect(await ids("calido reflector")).toEqual(["3"])
    expect(await ids("10w")).toEqual(["3"])
  })

  it("por código, sin guiones y sin sufijo de marca", async () => {
    expect(await ids("cab250aaa")).toEqual(["1"])
    expect((await ids("CAB-250")).sort()).toEqual(["1", "2"])
    expect((await ids("cab250")).sort()).toEqual(["1", "2"])
    expect((await buscar("cab-250")).items.map((p: { marca: string }) => p.marca).sort()).toEqual(["Marca Dos", "Marca Uno"])
  })

  it("el código de barras exacto, como lo escribe el lector", async () => {
    expect(await ids("7791234567898")).toEqual(["3"])
    expect(await ids("07791234567898")).toEqual(["3"])
    expect(await ids("7791234567")).toEqual([])
  })

  it("sin coincidencias; con dos o más palabras admite que falte una y lo avisa", async () => {
    expect(await buscar("zzzz")).toEqual({ items: [], parcial: false, hayMas: false })
    const r = await buscar("celeste zzzz")
    expect(r.parcial).toBe(true)
    expect(r.items.map((p: { id: string }) => p.id)).toEqual(["1"])
    expect((await buscar("celeste cable")).parcial).toBe(false)
  })

  it("menos de dos caracteres no busca", async () => {
    expect(await buscar("c")).toEqual({ items: [], parcial: false, hayMas: false })
    expect(await buscar("")).toEqual({ items: [], parcial: false, hayMas: false })
  })

  it("lo que se escribe no es una expresión regular", async () => {
    for (const q of ["((", "a[b", ".*.*", "100%", "x{2,"]) expect((await pedir(q)).status).toBe(200)
    expect((await buscar(".*cable")).items).toHaveLength(2)
  })

  it("usa los atributos cargados, aunque no estén en el nombre, y los pone al final", async () => {
    await producto({
      id: "5",
      name: "Lámpara esférica",
      atributos: [["potencia_w", 10], ["temperatura_k", 6500], ["ip", 65], ["equivalencia_w", 75]],
    })
    expect(await ids("10w 6500k")).toEqual(["5"])
    expect(await ids("ip65 lampara")).toEqual(["5"])
    expect(await ids("10w")).toEqual(["3", "5"])
    expect(await ids("75w")).toEqual([])
  })

  it("el nombre de la tienda también se busca y es el que se muestra", async () => {
    await sembrarOverlay(A, "4", { nombre: "Proyector grande" })
    expect((await buscar("proyector")).items[0]).toMatchObject({ id: "4", nombre: "Proyector grande" })
  })

  it("primero el código exacto, después lo que hay en stock", async () => {
    await producto({ id: "6", name: "Accesorio para RF10", stock: 50 })
    await producto({ id: "7", name: "Reflector LED 10W frío", stock: 0 })
    expect((await ids("rf10"))[0]).toBe("3")
    expect(await ids("reflector 10w")).toEqual(["3", "7"])
  })

  it("como mucho 30, avisando que hay más", async () => {
    for (let i = 0; i < 32; i++) await producto({ id: `m${i}`, name: `Tornillo ${i}` })
    const r = await buscar("tornillo")
    expect(r.items).toHaveLength(30)
    expect(r.hayMas).toBe(true)
  })
})

describe("qué productos aparecen", () => {
  it("activos en la cuenta, publicados o no, incluidos los que sólo están en ella", async () => {
    await producto({ id: "1", name: "Ficha publicada" })
    await sembrarOverlay(A, "1", { visible: true })
    await producto({ id: "2", name: "Ficha oculta" })
    await db().execute(sql`UPDATE catalog_products SET status = 'inactive' WHERE alegra_id = '2'`)
    await producto({ id: "dos:9", item: "9", name: "Ficha propia", propio: true })
    await producto({ id: "dos:8", item: "8", name: "Ficha propia sin stock cargado", propio: true, stock: null })
    await producto({ id: "3", name: "Ficha inactiva", estado: "inactive" })
    await producto({ id: "4", name: "Ficha padre", tipo: "padre" })
    await producto({ id: "5", name: "Ficha absorbida", reemplazadoPor: "1" })
    expect((await ids("ficha")).sort()).toEqual(["1", "2", "dos:8", "dos:9"])
    for (const id of ["3", "4", "5", "no-existe"]) expect((await abrir(id)).status).toBe(404)
    expect((await (await abrir("dos:8")).json()).stock).toBeNull()
  })

  it("el stock es sólo el de la sucursal; 0 es 0", async () => {
    await producto({ id: "1", name: "Ficha con stock", stock: 7 })
    await producto({ id: "2", name: "Ficha en cero", stock: 0 })
    await db().execute(sql`INSERT INTO sucursales (tenant_id, slug, nombre) VALUES (${A}, 'otra', 'Otra')`)
    await db().execute(sql`INSERT INTO catalog_stock_sucursal (tenant_id, sucursal, alegra_id, item_id_cuenta, stock, origen) VALUES (${A}, 'otra', '1', 'x', 20, 'sync')`)
    expect((await (await abrir("1")).json())).toMatchObject({ stock: 7, stockAl: LEIDO.toISOString(), preciosAl: LEIDO.toISOString() })
    expect((await (await abrir("2")).json()).stock).toBe(0)
  })

  it("nunca los de otro tenant, aunque compartan ids", async () => {
    await producto({ id: "1", name: "Ficha propia de A", atributos: [["ip", 65]] })
    await producto({ id: "1", name: "Ficha propia de B", barras: "7791234567898" }, B)
    await producto({ id: "2", name: "Ficha sólo de B" }, B)
    expect(await ids("ficha")).toEqual(["1"])
    expect(await ids("7791234567898")).toEqual([])
    expect((await abrir("2")).status).toBe(404)
    login(vendedorB, B)
    expect((await ids("ficha")).sort()).toEqual(["1", "2"])
    expect(await ids("ip65")).toEqual([])
  })
})

describe("precios, ficha y foto", () => {
  it("las cuatro listas con IVA; sin IVA conocido no hay precio", async () => {
    await producto({ id: "1", name: "Ficha con listas", precios: [["1", 22377.62], ["2", 19580.42], ["3", 17902.1], ["4", 15000]], unidad: "meter" })
    await producto({ id: "2", name: "Ficha sin IVA", iva: null })
    expect(await (await abrir("1")).json()).toMatchObject({
      unidad: "meter",
      sinIva: false,
      precios: {
        lista: 27076.92,
        transferenciaDebito: { monto: 23692.31, descuentoPct: 12.5 },
        efectivo: { monto: 21661.54, descuentoPct: 20 },
        mayorista: { monto: 18150, descuentoPct: 33 },
      },
    })
    expect(await (await abrir("2")).json()).toMatchObject({ sinIva: true, precios: { lista: null, mayorista: null } })
    // Si el ítem de la cuenta no trae IVA, vale el del producto.
    await db().execute(sql`UPDATE catalog_products SET iva_porcentaje = 10.5 WHERE alegra_id = '2'`)
    expect((await (await abrir("2")).json()).precios.lista).toBe(110.5)
  })

  it("descripción, atributos, foto y ficha PDF, con respaldo en el grupo de la variante", async () => {
    const foto = (w: number) => ({ key: `productos/${A}/g/x-${w}.webp`, w })
    await producto({ id: "g", name: "Ficha grupo", tipo: "padre" })
    await producto({ id: "1", name: "Ficha variante", description: "De Alegra", atributos: [["seccion_mm2", 2.5], ["color", "negro"]] })
    await db().execute(sql`UPDATE catalog_products SET grupo_id = 'g', etiqueta = 'Negro' WHERE alegra_id = '1'`)
    await sembrarOverlay(A, "g", { fotos: [foto(800), foto(320)], videos: [{ id: "AAAAAAAAAAA" }], fichaTecnica: { key: `productos/${A}/g/f.pdf`, nombre: "f.pdf", bytes: 1 } })
    expect(await (await abrir("1")).json()).toMatchObject({
      variante: "Negro",
      descripcion: "De Alegra",
      fotoUrl: `https://fotos.test/productos/${A}/g/x-320.webp`,
      fotos: [{
        chica: `https://fotos.test/productos/${A}/g/x-320.webp`,
        media: `https://fotos.test/productos/${A}/g/x-800.webp`,
        grande: `https://fotos.test/productos/${A}/g/x-800.webp`,
      }],
      videos: ["AAAAAAAAAAA"],
      fichaPdfUrl: `https://fotos.test/productos/${A}/g/f.pdf`,
      atributos: [
        { clave: "seccion_mm2", etiqueta: "Sección (mm²)", valor: "2,5" },
        { clave: "color", etiqueta: "Color del producto", valor: "negro" },
      ],
    })
  })

  it("avisa la campaña vigente de la tienda online sin cambiar precios", async () => {
    await producto({ id: "1", name: "Ficha en promo" })
    const campania = [{ pct: 15, inicio: "2020-01-01T00:00:00Z", fin: "2090-01-01T00:00:00Z", precios: [] }]
    await db().execute(sql`INSERT INTO precios_fuente_cuenta (tenant_id, cuenta_id, modo) VALUES (${A}, ${cuentaA}::uuid, 'alegra')`)
    await db().execute(sql`INSERT INTO catalog_precios_web_alegra (tenant_id, cuenta_id, alegra_id, en_cuenta, campanias_online) VALUES (${A}, ${cuentaA}::uuid, '1', true, ${JSON.stringify(campania)}::jsonb)`)
    expect(await (await abrir("1")).json()).toMatchObject({ promoWeb: { pct: 15, hasta: "2090-01-01T00:00:00.000Z" }, precios: { lista: 121 } })
    await db().execute(sql`UPDATE precios_fuente_cuenta SET modo = 'calculo'`)
    expect((await (await abrir("1")).json()).promoWeb).toBeNull()
  })
})

describe("acceso", () => {
  beforeEach(async () => {
    await producto({ id: "1", name: "Ficha" })
  })

  it("sin sesión 401; sin la sección 404; las dos rutas", async () => {
    login(null)
    expect((await pedir("ficha")).status).toBe(401)
    expect((await abrir("1")).status).toBe(401)
    await db().update(adminUsers).set({ seccionesPermitidas: ["inbox"] }).where(eq(adminUsers.id, vendedorA))
    login(vendedorA)
    expect((await pedir("ficha")).status).toBe(404)
    expect((await abrir("1")).status).toBe(404)
  })

  it("en producción existe sólo con una configuración activa", async () => {
    vi.stubEnv("VERCEL_ENV", "production")
    try {
      expect((await pedir("ficha")).status).toBe(200)
      expect((await abrir("1")).status).toBe(200)
      await quitarConfig(A)
      expect((await pedir("ficha")).status).toBe(404)
      expect((await abrir("1")).status).toBe(404)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it("no se cachea", async () => {
    expect((await pedir("ficha")).headers.get("Cache-Control")).toBe("private, no-store")
    expect((await abrir("1")).headers.get("Cache-Control")).toBe("private, no-store")
  })

  it("con dos sucursales activas hay que indicar cuál", async () => {
    await activarSucursal(A, "sur", cuentaA)
    const res = await pedir("ficha")
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ code: "sucursal_requerida", sucursales: ["norte", "sur"] })
    expect((await pedir("ficha", "&sucursal=norte")).status).toBe(200)
    expect((await (await abrir("1", "?sucursal=norte")).json()).stock).toBe(5)
    expect((await pedir("ficha", "&sucursal=otra")).status).toBe(404)
  })
})

describe("escaneo", () => {
  const QR = "https://tienda.cliente.example/producto/"

  it("código de barras de Alegra, en cualquiera de sus formas; si se repite, todos", async () => {
    await producto({ id: "1", name: "Cinta", code: "CIN-1", barras: "7791234567898" })
    await producto({ id: "2", name: "Otro", code: "7791234567898-X" })
    expect(await escanear("7791234567898")).toEqual(["1"])
    expect(await escanear("07791234567898")).toEqual(["1"])
    await producto({ id: "3", name: "Aislante", barras: "7791234567898" })
    expect(await escanear("7791234567898")).toEqual(["3", "1"])
  })

  it("referencia: exacta, sin signos y, si no hay otra, sin el sufijo de marca", async () => {
    await producto({ id: "1", name: "A", code: "CAB-250-AAA" })
    await producto({ id: "2", name: "B", code: "CAB-250-BBB" })
    await producto({ id: "3", name: "C", code: "CAB-250" })
    expect(await escanear("cab-250-aaa")).toEqual(["1"])
    expect(await escanear("CAB250BBB")).toEqual(["2"])
    expect(await escanear("CAB-250")).toEqual(["3"])
    await producto({ id: "4", name: "D", code: "RF10-AAA" })
    await producto({ id: "5", name: "E", code: "RF10-BBB" })
    expect(await escanear("RF10")).toEqual(["4", "5"])
  })

  it("sólo coincidencias exactas: ni parecidos ni un EAN sin sufijo", async () => {
    await producto({ id: "1", name: "Cable CAB-250", code: "CAB-250-AAA" })
    await producto({ id: "2", name: "B", code: "7791234567898-X" })
    for (const c of ["CAB", "CAB-25", "cable", "7791234567898", "---", ""]) expect(await escanear(c)).toEqual([])
  })

  it("QR del local: el producto, el que lo reemplazó o las variantes de la familia", async () => {
    await producto({ id: "1", name: "Lámpara" })
    await producto({ id: "viejo", name: "Lámpara vieja", reemplazadoPor: "1" })
    await producto({ id: "p", name: "Cable", tipo: "padre", grupo: "p" })
    await producto({ id: "v1", name: "Cable azul", tipo: "variante", grupo: "p" })
    await producto({ id: "v2", name: "Cable rojo", tipo: "variante", grupo: "p" })
    expect(await escanear(`${QR}1`)).toEqual(["1"])
    expect(await escanear(`${QR}viejo?utm_source=qr`)).toEqual(["1"])
    expect(await escanear(`${QR}v2`)).toEqual(["v2"])
    expect(await escanear(`${QR}p`)).toEqual(["v1", "v2"])
    expect(await escanear(`${QR}no-existe`)).toEqual([])
    expect(await escanear("https://cliente.example/otra-cosa")).toEqual([])
  })

  it("ni productos inactivos en la cuenta ni de otra empresa; sin sesión, 401", async () => {
    await producto({ id: "1", name: "A", barras: "7791234567898", estado: "inactive" })
    await producto({ id: "2", name: "B", barras: "7791234567898" }, B)
    expect(await escanear("7791234567898")).toEqual([])
    expect(await escanear(`${QR}2`)).toEqual([])
    login(vendedorB, B)
    expect(await escanear("7791234567898")).toEqual(["2"])
    login(null)
    expect((await codigo.GET(req("/api/admin/mostrador/codigo?c=1"))).status).toBe(401)
  })
})
