import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { sql } from "drizzle-orm"
import { NextRequest } from "next/server"
import { getDb } from "@/db"
import { crearSucursal } from "@/lib/sucursales-repo"
import { seedOperator, seedShopCart, seedShopCliente, seedTenant, truncateAll } from "./helpers"
import { aplicar as aplicarCalculo, seedLista, seedProducto } from "./precios-online-helpers"

// Desde 0114 un recálculo completo (ids NULL) sólo deja la sombra pendiente; acá se completa en el
// acto (la ruta completa en SQL, la misma que recorren los tramos) para probar la sombra resultante.
async function aplicar(tenantId: string, ids: string[] | null, modo: "config" | "costo") {
  const r = await aplicarCalculo(tenantId, ids, modo)
  if (ids === null) await getDb().execute(sql`SELECT aplicar_precios_alegra(${tenantId})`)
  return r
}

// CRM por tienda (change `precios-desde-listas-alegra`, E6) contra Postgres real (crm_test):
// avisos según el modo de cada tienda, bloqueo del cálculo SÓLO con todas las tiendas en `alegra`,
// precio por tienda en la grilla y en la previa, y carritos con el precio de la tienda del cliente.
// El aviso al Shop, mockeado. Datos inventados, dominios .example.
//
// Fixture: tenant-a con la principal (Iguazú, sitio central.cliente.example) y `mdp` (Mar del
// Plata, sitio luz.cliente.example, marca "Luz Atlántica"). Lista Tarjeta (referencia, ×1,6)
// vinculada en las dos cuentas a la lista "1" de Alegra. A1: costo 100 ⇒ cálculo 160; en Alegra
// IGZ 170, en Alegra MDP 2000. A2: sólo en IGZ (fuera de mdp).

let session: Record<string, unknown>
vi.mock("next/headers", () => ({
  cookies: async () => ({}),
  headers: async () => new Headers({ "x-tenant-id": "tenant-a" }),
}))
vi.mock("iron-session", () => ({ getIronSession: async () => session }))
vi.mock("@/lib/aviso-shop", () => ({ avisarShop: vi.fn(async () => ({ propagado: true })) }))

const rutaTiendas = await import("@/app/api/admin/precios-fuente/tiendas/route")
const rutaPrevia = await import("@/app/api/admin/precios-online/previsualizar/route")
const { previsualizar, aplicarCambios } = await import("@/lib/precios-online-repo")
const { aprobarRetenidos, rechazarRetenidos } = await import("@/lib/precios-online-costos")
const { listarGrilla } = await import("@/lib/precios-online-grilla")
const { listarCarritosAbandonados } = await import("@/lib/carritos-repo")
const { MSG_CALCULO_SIN_USO } = await import("@/lib/precios-fuente-tiendas")
const { guardarCampania, leerCampania, listarCampanias, previsualizarCampania } = await import("@/lib/campanias-repo")
const { PreciosOnlineError } = await import("@/lib/precios-online-repo")

const A = "tenant-a"
const db = () => getDb()
type Fila = Record<string, unknown>
const filas = async (q: ReturnType<typeof sql>): Promise<Fila[]> => [...(await db().execute(q))] as Fila[]
const json = async (res: Response) => (await res.json()) as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
const usuario = { id: "u1", name: "Ana Admin", email: "ana.admin@cliente.example" }

let admin: string
let P: string
let M: string
let tarjeta: string

function login(userId: string) {
  session = { mfa: "ok", userId, role: "admin", tenantId: A, name: "Ana Admin", email: "ana.admin@cliente.example", save: async () => {} }
}
const req = (method: string, path: string, body?: unknown) =>
  new NextRequest(`http://${A}.localhost/api/admin/${path}`, {
    method,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    headers: { host: `${A}.localhost` },
  })
const modo = (cuenta: string, m: "calculo" | "alegra") =>
  db().execute(sql`UPDATE precios_fuente_cuenta SET modo = ${m} WHERE tenant_id = ${A} AND cuenta_id = ${cuenta}::uuid`)

async function vincular(cuenta: string, listaId: string, idAlegra: string) {
  await db().execute(sql`
    INSERT INTO lista_precio_fuente_alegra (tenant_id, lista_id, cuenta_id, alegra_price_list_id, alegra_price_list_nombre, updated_por)
    VALUES (${A}, ${listaId}::uuid, ${cuenta}::uuid, ${idAlegra}, ${"Lista " + idAlegra}, 'ana@cliente.example')`)
}

beforeEach(async () => {
  await truncateAll()
  await db().execute(
    sql`truncate table catalog_products, catalog_sync_log, catalog_overlay, catalog_stock_sucursal, alegra_cuentas, campanias restart identity cascade`,
  )
  await seedTenant(A)
  await db().execute(sql`
    UPDATE tenants SET name = 'Central Led', shop_url = 'https://central.cliente.example',
      shop_destinos_extra = ${JSON.stringify([{ etiqueta: "luz", url: "https://luz.cliente.example", marca: { nombre: "Luz Atlántica" } }])}::jsonb
    WHERE id = ${A}`)
  admin = await seedOperator(A, { role: "admin", email: "ana.admin@cliente.example" })
  ;[{ id: P }] = (await filas(sql`INSERT INTO alegra_cuentas (tenant_id, slug, nombre, principal) VALUES (${A}, 'igz', 'Iguazú', true) RETURNING id`)) as { id: string }[]
  ;[{ id: M }] = (await filas(sql`INSERT INTO alegra_cuentas (tenant_id, slug, nombre) VALUES (${A}, 'mdp', 'Mar del Plata') RETURNING id`)) as { id: string }[]
  await crearSucursal(A, { slug: "igz", nombre: "Iguazú" })
  await crearSucursal(A, { slug: "mdp", nombre: "Mar del Plata" })
  await db().execute(sql`UPDATE sucursales SET cuenta_alegra_id = ${P}::uuid WHERE tenant_id = ${A} AND slug = 'igz'`)
  await db().execute(sql`UPDATE sucursales SET cuenta_alegra_id = ${M}::uuid WHERE tenant_id = ${A} AND slug = 'mdp'`)

  tarjeta = await seedLista(A, "Tarjeta", "1.6", { esReferencia: true, orden: 0 })
  await db().execute(sql`INSERT INTO precios_fuente_cuenta (tenant_id, cuenta_id) VALUES (${A}, ${P}::uuid)`)
  // Sin sitio guardado: el de Luz se DEDUCE (un solo destino extra y una sola secundaria).
  await db().execute(sql`INSERT INTO precios_fuente_cuenta (tenant_id, cuenta_id) VALUES (${A}, ${M}::uuid)`)
  await vincular(P, tarjeta, "1")
  await vincular(M, tarjeta, "1")
  await db().execute(sql`
    INSERT INTO catalog_sync_log (tenant_id, cuenta_id, trigger, status, started_at, finished_at)
    VALUES (${A}, ${M}::uuid, 'cron', 'ok', now() - interval '1 hour', now() - interval '50 minutes')`)

  for (const id of ["A1", "A2"]) await seedProducto(A, { alegraId: id, costo: "100", rawPrice: [{ idPriceList: "1", name: "Lista 1", price: 170 }] })
  await db().execute(sql`
    INSERT INTO catalog_stock_sucursal (tenant_id, sucursal, alegra_id, item_id_cuenta, stock, origen)
    VALUES (${A}, 'mdp', 'A1', 'm1', 3, 'sync')`)
  await db().execute(sql`
    INSERT INTO catalog_alegra_precios_cuenta (tenant_id, cuenta_id, item_id, tipo, estado, precios, leido_at)
    VALUES (${A}, ${M}::uuid, 'm1', 'simple', 'active', ${JSON.stringify([{ idPriceList: "1", price: 2000 }])}::jsonb, now())`)
  // Cálculo + sombra de las dos cuentas (todo en `calculo`).
  await aplicar(A, null, "config")
  login(admin)
})

afterAll(async () => {
  await truncateAll()
})

describe("avisos según el modo de cada tienda", () => {
  it("todas en cálculo: sin avisos ni bloqueo (como hoy)", async () => {
    const r = await json(await rutaTiendas.GET(req("GET", "precios-fuente/tiendas")))
    expect(r.avisos).toEqual([])
    expect(r.calculoBloqueado).toBe(false)
    expect(r.tiendas.map((t: Fila) => [t.tienda, t.cuentaNombre, t.modo])).toEqual([
      ["Central Led", "Iguazú", "calculo"],
      ["Luz Atlántica", "Mar del Plata", "calculo"],
    ])
  })

  it("una tienda en Alegra: su aviso, y el cálculo sigue en uso para la otra", async () => {
    await modo(M, "alegra")
    const r = await json(await rutaTiendas.GET(req("GET", "precios-fuente/tiendas")))
    expect(r.avisos).toEqual(["Los precios de Luz Atlántica salen de Alegra Mar del Plata."])
    expect(r.tiendasCalculo).toEqual(["Central Led"])
    expect(r.calculoBloqueado).toBe(false)
  })

  it("todas en Alegra: un aviso por tienda y el cálculo bloqueado", async () => {
    await modo(M, "alegra")
    await modo(P, "alegra")
    const r = await json(await rutaTiendas.GET(req("GET", "precios-fuente/tiendas")))
    expect(r.avisos).toEqual([
      "Los precios de Central Led salen de Alegra Iguazú.",
      "Los precios de Luz Atlántica salen de Alegra Mar del Plata.",
    ])
    expect(r.calculoBloqueado).toBe(true)
  })

  it("una secundaria inactiva no cuenta como tienda", async () => {
    await modo(P, "alegra")
    await db().execute(sql`UPDATE alegra_cuentas SET activa = false WHERE id = ${M}::uuid`)
    const r = await json(await rutaTiendas.GET(req("GET", "precios-fuente/tiendas")))
    expect(r.tiendas).toHaveLength(1)
    expect(r.calculoBloqueado).toBe(true)
  })

  it("sin la sección → 404", async () => {
    session = { mfa: "ok", userId: await seedOperator(A, { role: "operator", email: "op@cliente.example" }), role: "operator", tenantId: A, save: async () => {} }
    expect((await rutaTiendas.GET(req("GET", "precios-fuente/tiendas"))).status).toBe(404)
  })
})

describe("bloqueo del cálculo sólo con todas las tiendas en Alegra", () => {
  const ajuste = [{ op: "ajusteProductos" as const, alegraIds: ["A1"], ajustes: [{ listaId: "", coeficiente: "2" }] }]
  const conLista = () => ajuste.map((c) => ({ ...c, ajustes: [{ listaId: tarjeta, coeficiente: "2" }] }))

  it("con una tienda en cálculo, ajustes y coeficientes funcionan como hoy", async () => {
    await modo(M, "alegra")
    const previa = await previsualizar(A, conLista())
    expect(previa.productosAfectados).toBe(1)
    const r = await aplicarCambios(A, usuario, { cambios: conLista(), baseVersion: previa.baseVersion, huella: previa.huella, confirmaExtra: true })
    expect(r.version).toBe(previa.baseVersion + 1)
  })

  it("con todas en Alegra: ajustes, overrides, coeficiente distinto y umbrales → 409 calculo_sin_uso", async () => {
    await modo(M, "alegra")
    await modo(P, "alegra")
    const rechazados = [
      conLista(),
      [{ op: "upsertOverride" as const, listaId: tarjeta, tipo: "marca" as const, marca: "acme", coeficiente: "1.8" }],
      [{ op: "editarLista" as const, listaId: tarjeta, coeficiente: "1.9" }],
      [{ op: "setUmbrales" as const, confirmacionPct: "40" }],
    ]
    for (const cambios of rechazados) {
      await expect(previsualizar(A, cambios)).rejects.toMatchObject({ status: 409, code: "calculo_sin_uso", message: MSG_CALCULO_SIN_USO })
      await expect(aplicarCambios(A, usuario, { cambios, baseVersion: 0, huella: "0".repeat(64) })).rejects.toMatchObject({ code: "calculo_sin_uso" })
    }
    const res = await rutaPrevia.POST(req("POST", "precios-online/previsualizar", { cambios: conLista() }))
    expect(res.status).toBe(409)
    expect((await json(res)).error).toBe(MSG_CALCULO_SIN_USO)
  })

  it("con todas en Alegra, la estructura de las listas sigue editable (mismo coeficiente, nombre, alta)", async () => {
    await modo(M, "alegra")
    await modo(P, "alegra")
    await expect(previsualizar(A, [{ op: "editarLista", listaId: tarjeta, nombre: "Tarjeta web", coeficiente: "1.6" }])).resolves.toBeTruthy()
    await expect(previsualizar(A, [{ op: "crearLista", nombre: "Mayorista", coeficiente: "1.2" }])).resolves.toBeTruthy()
  })

  it("aprobar costos retenidos se bloquea con todas en Alegra; rechazar no", async () => {
    await db().execute(sql`
      INSERT INTO precios_online_retenciones (tenant_id, alegra_id, costo_vigente, costo_propuesto, variacion_pct, estado)
      VALUES (${A}, 'A1', 100, 150, 50, 'pendiente')`)
    const [{ id }] = (await filas(sql`SELECT id::text AS id FROM precios_online_retenciones WHERE tenant_id = ${A}`)) as { id: string }[]
    await modo(M, "alegra")
    await modo(P, "alegra")
    await expect(aprobarRetenidos(A, usuario, [id])).rejects.toMatchObject({ code: "calculo_sin_uso" })
    await expect(rechazarRetenidos(A, usuario, [id])).resolves.toMatchObject({ resueltos: 1 })
  })
})

describe("precio por tienda en la grilla y en la previa", () => {
  it("todas en cálculo: sin columnas por tienda", async () => {
    const g = await listarGrilla(A, {}, { start: 0, limit: 10, orden: "nombre" })
    expect(g.fuente.avisos).toEqual([])
    expect(g.items.every((f) => f.porTienda.length === 0)).toBe(true)
  })

  it("Luz en Alegra: la grilla trae su precio de Alegra MDP; fuera de la cuenta, sin stock", async () => {
    await modo(M, "alegra")
    const g = await listarGrilla(A, {}, { start: 0, limit: 10, orden: "nombre" })
    const a1 = g.items.find((f) => f.alegraId === "A1")!
    const a2 = g.items.find((f) => f.alegraId === "A2")!
    expect(a1.precios.find((p) => p.listaId === tarjeta)?.precio).toBe("160.00")
    expect(a1.porTienda).toEqual([{ cuentaId: M, enCuenta: true, motivo: "ok", precios: { [tarjeta]: 2000 } }])
    expect(a2.porTienda[0]).toMatchObject({ cuentaId: M, enCuenta: false })
  })

  it("la previa dice qué tiendas no cambian y su precio actual", async () => {
    await modo(M, "alegra")
    const res = await rutaPrevia.POST(
      req("POST", "precios-online/previsualizar", { cambios: [{ op: "ajusteProductos", alegraIds: ["A1"], ajustes: [{ listaId: tarjeta, coeficiente: "2" }] }] }),
    )
    expect(res.status).toBe(200)
    const r = await json(res)
    expect(r.fuente.resumen.avisos).toEqual(["Los precios de Luz Atlántica salen de Alegra Mar del Plata."])
    expect(r.fuente.precios.A1).toEqual([{ cuentaId: M, enCuenta: true, motivo: "ok", precios: { [tarjeta]: 2000 } }])
  })
})

describe("carritos: precio de la tienda del cliente", () => {
  const hace = (min: number) => new Date(Date.now() - min * 60_000)
  async function carrito(clerkUserId: string, sitioOrigen: string | null, items: { id: string; qty: number }[]) {
    await seedShopCliente(A, { clerkUserId, nombre: `Nombre ${clerkUserId}`, email: `${clerkUserId}@cliente.example`, sitioOrigen })
    await seedShopCart(A, clerkUserId, items, { updatedAt: hace(120), conItemsDesde: hace(125) })
  }
  const porCliente = async () => {
    const r = await listarCarritosAbandonados(A)
    return { ...r, c: Object.fromEntries(r.items.map((i) => [i.clerkUserId, i])) }
  }

  beforeEach(async () => {
    await carrito("user_central", "https://central.cliente.example", [{ id: "A1", qty: 1 }])
    await carrito("user_luz", "https://luz.cliente.example", [{ id: "A1", qty: 2 }])
    await carrito("user_sin_sitio", null, [{ id: "A1", qty: 1 }])
    await carrito("user_otro", "https://otro.cliente.example", [{ id: "A1", qty: 1 }])
    await carrito("user_luz_fuera", "https://luz.cliente.example", [{ id: "A1", qty: 1 }, { id: "A2", qty: 1 }])
  })

  it("todas en cálculo: mismo precio que hoy; un sitio desconocido muestra la tienda sin determinar pero el monto (es igual en todas)", async () => {
    const { c, variasTiendas, montoTotalReferencial } = await porCliente()
    expect(variasTiendas).toBe(true)
    expect(c.user_central).toMatchObject({ tienda: "Central Led", montoReferencial: 160, precioSinDeterminar: false })
    expect(c.user_luz).toMatchObject({ tienda: "Luz Atlántica", montoReferencial: 320 })
    expect(c.user_sin_sitio).toMatchObject({ tienda: "Central Led", montoReferencial: 160 })
    expect(c.user_otro).toMatchObject({ tienda: null, montoReferencial: 160, precioSinDeterminar: false })
    expect(c.user_luz_fuera).toMatchObject({ montoReferencial: 320, faltantes: 0 })
    expect(montoTotalReferencial).toBe(160 + 320 + 160 + 160 + 320)
  })

  it("Luz en Alegra: el cliente de Luz ve Alegra MDP; fuera de la cuenta es faltante; sin coincidencia, sin determinar", async () => {
    await modo(M, "alegra")
    const { c, montoTotalReferencial } = await porCliente()
    expect(c.user_central).toMatchObject({ montoReferencial: 160, precioSinDeterminar: false })
    expect(c.user_sin_sitio).toMatchObject({ montoReferencial: 160 })
    expect(c.user_luz).toMatchObject({ tienda: "Luz Atlántica", montoReferencial: 4000, faltantes: 0 })
    expect(c.user_luz_fuera).toMatchObject({ montoReferencial: 2000, faltantes: 1 })
    expect(c.user_otro).toMatchObject({ tienda: null, montoReferencial: 0, faltantes: 0, precioSinDeterminar: true })
    // El total no suma los carritos sin determinar.
    expect(montoTotalReferencial).toBe(160 + 160 + 4000 + 2000)
  })

  it("el sitio de cada tienda se deduce de las tiendas del tenant: con dos extras sin declarar no hay; declarando la cuenta, sí", async () => {
    await modo(M, "alegra")
    const extras = (luz: Record<string, unknown>) =>
      db().execute(sql`UPDATE tenants SET shop_destinos_extra = ${JSON.stringify([{ etiqueta: "otro", url: "https://otro.cliente.example" }, luz])}::jsonb WHERE id = ${A}`)
    await extras({ etiqueta: "luz", url: "https://luz.cliente.example", marca: { nombre: "Luz Atlántica" } })
    let { c } = await porCliente()
    expect(c.user_luz).toMatchObject({ tienda: null, precioSinDeterminar: true })
    await extras({ etiqueta: "luz", url: "https://luz.cliente.example", marca: { nombre: "Luz Atlántica" }, cuenta: "mdp" })
    ;({ c } = await porCliente())
    expect(c.user_luz).toMatchObject({ tienda: "Luz Atlántica", montoReferencial: 4000 })
    expect(c.user_otro).toMatchObject({ tienda: null, precioSinDeterminar: true })
  })

  it("la principal en Alegra: sus clientes ven Alegra IGZ", async () => {
    await modo(P, "alegra")
    const { c } = await porCliente()
    expect(c.user_central).toMatchObject({ montoReferencial: 170 })
    expect(c.user_sin_sitio).toMatchObject({ montoReferencial: 170 })
    expect(c.user_luz).toMatchObject({ montoReferencial: 320 })
  })
})

describe("campañas por tienda (0119)", () => {
  const actor = { id: "u1", name: "Ana Admin", email: "ana.admin@cliente.example" }
  async function ahoraDb(): Promise<Date> {
    const [r] = (await filas(sql`SELECT now() AS n`)) as { n: Date | string }[]
    return new Date(r.n as string)
  }
  const horas = (base: Date, h: number) => new Date(base.getTime() + h * 3_600_000).toISOString()
  const entrada = (ahora: Date, tienda: string | null, nombre = "Estacas") => ({
    nombre,
    inicio: horas(ahora, -1),
    fin: horas(ahora, 24),
    tienda,
    reglas: [{ alcance: { tipo: "producto" as const, alegraId: "A1" }, pct: 50 }],
  })

  it("se guarda, la lee el admin y campanias_shop la expone; null = todas", async () => {
    const ahora = await ahoraDb()
    const { id } = await guardarCampania(A, entrada(ahora, "mdp"), actor)
    const { id: todas } = await guardarCampania(A, entrada(ahora, null, "Todas"), actor)
    expect((await leerCampania(A, id))?.tienda).toBe("mdp")
    expect((await listarCampanias(A)).find((c) => c.id === todas)?.tienda).toBeNull()
    const vista = await filas(sql`SELECT id::text AS id, tienda FROM campanias_shop WHERE tenant_id = ${A} ORDER BY nombre`)
    expect(vista).toEqual([
      { id, tienda: "mdp" },
      { id: todas, tienda: null },
    ])
  })

  it("una tienda que no es del tenant se rechaza (al guardar y en la vista previa)", async () => {
    const ahora = await ahoraDb()
    for (const f of [() => guardarCampania(A, entrada(ahora, "otra"), actor), () => previsualizarCampania(A, entrada(ahora, "otra"))]) {
      const e = await (f() as Promise<unknown>).then(
        () => null,
        (err: unknown) => err,
      )
      expect(e).toBeInstanceOf(PreciosOnlineError)
      expect((e as InstanceType<typeof PreciosOnlineError>).status).toBe(422)
    }
    // La principal se identifica como 'principal' (como las vistas por cuenta), no por su slug.
    await expect(guardarCampania(A, entrada(ahora, "principal"), actor)).resolves.toMatchObject({ id: expect.any(String) })
  })

  it("el choque de fechas sólo avisa entre campañas que pueden convivir en una misma tienda", async () => {
    const ahora = await ahoraDb()
    const { id } = await guardarCampania(A, entrada(ahora, "mdp"), actor)
    expect((await previsualizarCampania(A, entrada(ahora, "principal", "Otra"))).choque).toBeNull()
    expect((await previsualizarCampania(A, entrada(ahora, "mdp", "Otra"))).choque).toEqual({ id, nombre: "Estacas" })
    expect((await previsualizarCampania(A, entrada(ahora, null, "Otra"))).choque).toEqual({ id, nombre: "Estacas" })
  })

  it("carritos: la campaña de una tienda sólo rebaja el carrito de los clientes de esa tienda", async () => {
    const hace = (min: number) => new Date(Date.now() - min * 60_000)
    for (const [u, sitio] of [
      ["user_central", "https://central.cliente.example"],
      ["user_luz", "https://luz.cliente.example"],
    ] as const) {
      await seedShopCliente(A, { clerkUserId: u, nombre: `Nombre ${u}`, email: `${u}@cliente.example`, sitioOrigen: sitio })
      await seedShopCart(A, u, [{ id: "A1", qty: 1 }], { updatedAt: hace(120), conItemsDesde: hace(125) })
    }
    await guardarCampania(A, entrada(await ahoraDb(), "mdp"), actor)
    const c = Object.fromEntries((await listarCarritosAbandonados(A)).items.map((i) => [i.clerkUserId, i]))
    expect(c.user_central).toMatchObject({ montoReferencial: 160 })
    expect(c.user_luz).toMatchObject({ montoReferencial: 80 })
  })
})
