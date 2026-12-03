import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { sql } from "drizzle-orm"
import { NextRequest } from "next/server"
import { getDb } from "@/db"
import type { AlegraPriceList } from "@/lib/alegra"
import { crearSucursal } from "@/lib/sucursales-repo"
import { seedOperator, seedShopOrder, seedShopOrderItem, seedTenant, truncateAll } from "./helpers"
import { aplicar, seedCampania, seedLista, seedProducto, seedRegla } from "./precios-online-helpers"

// Informe de comparación, aprobación, cambio de modo y "Traer precios de Alegra ahora" (change
// `precios-desde-listas-alegra`, E3) contra Postgres real (crm_test), con el guard real. Las listas
// de Alegra y el aviso al Shop, mockeados: nada sale de la máquina. Datos inventados.
//
// Fixture: tenant-a con la principal (slug `igz`) y `mdp`; listas Tarjeta (referencia),
// Transferencia e Instaladores (privada), vinculadas en las dos cuentas a los MISMOS ids de lista
// de Alegra con precios distintos por cuenta. El cálculo da 160 / 130 / 120 (costo 100).

let session: Record<string, unknown>
vi.mock("next/headers", () => ({
  cookies: async () => ({}),
  headers: async () => new Headers({ "x-tenant-id": "tenant-a" }),
}))
vi.mock("iron-session", () => ({ getIronSession: async () => session }))
const { avisarShopMock, listasMock } = vi.hoisted(() => ({
  avisarShopMock: vi.fn(async (tenantId: string) => ({ propagado: tenantId.length > 0 })),
  listasMock: { porCuenta: {} as Record<string, AlegraPriceList[]>, cuentasFallidas: [] as string[] },
}))
vi.mock("@/lib/aviso-shop", () => ({ avisarShop: avisarShopMock }))
vi.mock("@/lib/listas-alegra-selector", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/listas-alegra-selector")>()),
  leerListasDeAlegra: async () => listasMock,
}))

const rutaInforme = await import("@/app/api/admin/precios-fuente/informe/route")
const rutaAprobar = await import("@/app/api/admin/precios-fuente/informe/aprobar/route")
const rutaModo = await import("@/app/api/admin/precios-fuente/modo/route")
const rutaTraer = await import("@/app/api/admin/precios-fuente/traer/route")
const { cambiarModo } = await import("@/lib/precios-fuente-modo")
const { FALTA, MSG_RESULTADO_CAMBIO } = await import("@/lib/precios-fuente-modo")
const { MSG_HUELLA_DISTINTA, MSG_SOMBRA_PENDIENTE } = await import("@/lib/precios-fuente-informe")
const { avanzarLote } = await import("@/lib/precios-alegra-sombra")
const { MSG_LECTURA_EN_CURSO } = await import("@/lib/precios-fuente-traer")

const A = "tenant-a"
const B = "tenant-b"
const NOT_FOUND = { error: "No encontrado", code: "not_found" }
const db = () => getDb()
type Fila = Record<string, unknown>
const filas = async (q: ReturnType<typeof sql>): Promise<Fila[]> => [...(await db().execute(q))] as Fila[]
const json = async (res: Response) => (await res.json()) as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
const lista = (alegraId: string, name: string): AlegraPriceList => ({ alegraId, name, type: null, status: "active" })

let admin: string
let operador: string
let P: string
let M: string
let MB: string
let tarjeta: string
let transf: string
let privada: string
const usuario = { id: "u1", name: "Ana Admin", email: "ana.admin@cliente.example" }

function login(userId: string, tenantId = A) {
  session = { mfa: "ok", userId, role: "admin", tenantId, name: "Ana Admin", email: "ana.admin@cliente.example", save: async () => {} }
}
const req = (method: string, path: string, body?: unknown) =>
  new NextRequest(`http://${A}.localhost/api/admin/precios-fuente/${path}`, {
    method,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    headers: { host: `${A}.localhost` },
  })

async function vincular(cuenta: string, listaId: string, idAlegra: string) {
  await db().execute(sql`
    INSERT INTO lista_precio_fuente_alegra (tenant_id, lista_id, cuenta_id, alegra_price_list_id, alegra_price_list_nombre, updated_por)
    VALUES (${A}, ${listaId}::uuid, ${cuenta}::uuid, ${idAlegra}, ${"Lista " + idAlegra}, 'ana@cliente.example')
    ON CONFLICT (tenant_id, lista_id, cuenta_id) DO UPDATE SET alegra_price_list_id = excluded.alegra_price_list_id`)
}
async function par(sucursal: string, alegraId: string, item: string) {
  await db().execute(sql`
    INSERT INTO catalog_stock_sucursal (tenant_id, sucursal, alegra_id, item_id_cuenta, stock, origen)
    VALUES (${A}, ${sucursal}, ${alegraId}, ${item}, 3, 'sync')`)
}
async function espejo(item: string, precios: { idPriceList: string; price: number }[]) {
  await db().execute(sql`
    INSERT INTO catalog_alegra_precios_cuenta (tenant_id, cuenta_id, item_id, tipo, estado, precios, leido_at)
    VALUES (${A}, ${M}::uuid, ${item}, 'simple', 'active', ${JSON.stringify(precios)}::jsonb, now())
    ON CONFLICT (tenant_id, cuenta_id, item_id) DO UPDATE SET precios = excluded.precios, leido_at = excluded.leido_at`)
}
const sombra = (cuenta: string | null = null) =>
  filas(sql`SELECT aplicar_precios_alegra(${A}, NULL::text[], ${cuenta ? sql`${cuenta}::uuid` : sql`NULL::uuid`})`)
const modoDe = async (cuenta: string) => (await filas(sql`SELECT modo FROM precios_fuente_cuenta WHERE tenant_id = ${A} AND cuenta_id = ${cuenta}::uuid`))[0]?.modo
const historial = (tipo: string) => filas(sql`SELECT * FROM precios_online_cambios WHERE tenant_id = ${A} AND tipo = ${tipo} ORDER BY creado_at`)

async function informe(cuenta: string) {
  const res = await rutaInforme.GET(req("GET", `informe?cuentaId=${cuenta}`))
  expect(res.status).toBe(200)
  return json(res)
}
async function aprobar(cuenta: string) {
  const { informe: i } = await informe(cuenta)
  const res = await rutaAprobar.POST(req("POST", "informe/aprobar", { cuentaId: cuenta, huella: i.huella }))
  expect(res.status).toBe(200)
  return i.huella as string
}

beforeEach(async () => {
  await truncateAll()
  await db().execute(
    sql`truncate table catalog_products, catalog_sync_log, catalog_sync_cursor, catalog_overlay, catalog_stock_sucursal, alegra_cuentas, campanias restart identity cascade`,
  )
  avisarShopMock.mockClear()
  await seedTenant(A)
  await seedTenant(B)
  admin = await seedOperator(A, { role: "admin", email: "ana.admin@cliente.example" })
  operador = await seedOperator(A, { role: "operator", email: "op@cliente.example" })
  ;[{ id: P }] = (await filas(sql`INSERT INTO alegra_cuentas (tenant_id, slug, nombre, principal) VALUES (${A}, 'igz', 'Iguazú', true) RETURNING id`)) as { id: string }[]
  ;[{ id: M }] = (await filas(sql`INSERT INTO alegra_cuentas (tenant_id, slug, nombre) VALUES (${A}, 'mdp', 'Mar del Plata') RETURNING id`)) as { id: string }[]
  ;[{ id: MB }] = (await filas(sql`INSERT INTO alegra_cuentas (tenant_id, slug, nombre) VALUES (${B}, 'mdp', 'Mar del Plata B') RETURNING id`)) as { id: string }[]
  await crearSucursal(A, { slug: "igz", nombre: "Iguazú" })
  await crearSucursal(A, { slug: "mdp", nombre: "Mar del Plata" })
  await crearSucursal(A, { slug: "mdp2", nombre: "Mar del Plata Centro" })
  await db().execute(sql`UPDATE sucursales SET cuenta_alegra_id = ${P}::uuid WHERE tenant_id = ${A} AND slug = 'igz'`)
  await db().execute(sql`UPDATE sucursales SET cuenta_alegra_id = ${M}::uuid WHERE tenant_id = ${A} AND slug IN ('mdp', 'mdp2')`)

  tarjeta = await seedLista(A, "Tarjeta", "1.6", { esReferencia: true, orden: 0 })
  transf = await seedLista(A, "Transferencia", "1.3", { orden: 1 })
  privada = await seedLista(A, "Instaladores", "1.2", { orden: 2, privada: true })
  for (const c of [P, M]) {
    await db().execute(sql`INSERT INTO precios_fuente_cuenta (tenant_id, cuenta_id) VALUES (${A}, ${c}::uuid)`)
    await vincular(c, tarjeta, "1")
    await vincular(c, transf, "2")
    await vincular(c, privada, "5")
  }
  listasMock.porCuenta = {
    principal: [lista("1", "Lista 1"), lista("2", "Lista 2"), lista("5", "Lista 5")],
    mdp: [lista("1", "Lista 1 MDP"), lista("2", "Lista 2 MDP"), lista("5", "Lista 5 MDP")],
  }
  listasMock.cuentasFallidas = []

  // Corrida completa OK de mdp (antes de escribir el espejo).
  await db().execute(sql`
    INSERT INTO catalog_sync_log (tenant_id, cuenta_id, trigger, status, started_at, finished_at)
    VALUES (${A}, ${M}::uuid, 'cron', 'ok', now() - interval '1 hour', now() - interval '50 minutes')`)

  const igz = [
    { idPriceList: "1", name: "Lista 1", price: 160 },
    { idPriceList: "2", name: "Lista 2", price: 130 },
    { idPriceList: "5", name: "Lista 5", price: 120 },
  ]
  for (const id of ["A1", "A2", "A8", "A9"]) await seedProducto(A, { alegraId: id, costo: "100", rawPrice: igz })
  await db().execute(sql`UPDATE catalog_products SET stock = 4 WHERE tenant_id = ${A} AND alegra_id = 'A2'`)
  // A1: mdp 2000 (vs 160, +1150 %); A8: mdp 1600 (×10); A9: mdp sin la lista de referencia; A2: fuera de mdp.
  await par("mdp", "A1", "m1")
  await espejo("m1", [{ idPriceList: "1", price: 2000 }, { idPriceList: "2", price: 130 }, { idPriceList: "5", price: 120 }])
  await par("mdp", "A8", "m8")
  await espejo("m8", [{ idPriceList: "1", price: 1600 }, { idPriceList: "2", price: 130 }, { idPriceList: "5", price: 120 }])
  await par("mdp", "A9", "m9")
  await espejo("m9", [{ idPriceList: "2", price: 130 }])
  // A2 se vendió en Luz hace 10 días: aparece fuera de cuenta con ventas.
  const o = await seedShopOrder(A, { clienteCuenta: "mdp", estado: "pendiente" })
  await seedShopOrderItem(o.id, { alegraItemId: "A2", qty: "3.000" })

  // Un recálculo completo deja la sombra pendiente; se completa aparte (acá, de una).
  await aplicar(A, null, "config")
  await sombra()
  login(admin)
})

afterAll(async () => {
  await truncateAll()
})

describe("permisos", () => {
  it("sin sesión 401; sin la sección (operator) 404 en informe, aprobar, modo y traer", async () => {
    const llamadas = () => [
      rutaInforme.GET(req("GET", `informe?cuentaId=${M}`)),
      rutaAprobar.POST(req("POST", "informe/aprobar", { cuentaId: M, huella: `x.${"a".repeat(64)}` })),
      rutaModo.GET(req("GET", "modo")),
      rutaModo.POST(req("POST", "modo", { cuentaId: M, modo: "alegra", confirmar: true })),
      rutaTraer.POST(req("POST", "traer")),
      rutaTraer.GET(req("GET", "traer")),
    ]
    session = {}
    for (const res of await Promise.all(llamadas())) expect(res.status).toBe(401)
    login(operador)
    for (const res of await Promise.all(llamadas())) {
      expect(res.status).toBe(404)
      expect(await res.json()).toEqual(NOT_FOUND)
    }
    expect(await modoDe(M)).toBe("calculo")
    expect(await historial("fuente_informe_aprobado")).toHaveLength(0)
  })

  it("una cuenta de otro tenant no existe para esta sesión", async () => {
    const res = await rutaInforme.GET(req("GET", `informe?cuentaId=${MB}`))
    expect(res.status).toBe(404)
    const res2 = await rutaModo.POST(req("POST", "modo", { cuentaId: MB, modo: "alegra", confirmar: true }))
    expect(res2.status).toBe(404)
  })
})

describe("informe", () => {
  it("mdp: diferencias, salto de escala, sin referencia y fuera de cuenta con stock y ventas", async () => {
    const { informe: i, aprobacion } = await informe(M)
    expect(i.cuenta).toMatchObject({ id: M, slug: "mdp", modo: "calculo" })
    expect(aprobacion).toMatchObject({ huella: null, vigente: false })
    expect(i.vinculosFaltantes).toEqual([])
    const dif = (id: string, l: string) => i.diferencias.find((d: Fila) => d.alegraId === id && d.listaId === l)
    expect(dif("A8", tarjeta)).toMatchObject({ mostrado: 160, alegra: 1600, salto: "×10", diferenciaPct: 900 })
    expect(dif("A1", tarjeta)).toMatchObject({ mostrado: 160, alegra: 2000, salto: null })
    // Iguales (130 = 130): no son diferencia.
    expect(dif("A1", transf)).toBeUndefined()
    // Los saltos van primero.
    expect(i.diferencias[0].salto).toBe("×10")
    expect(i.sinReferencia.map((p: Fila) => p.alegraId)).toEqual(["A9"])
    expect(i.fueraDeCuenta).toEqual([{ alegraId: "A2", codigo: "REF-A2", nombre: "Producto A2", motivo: "fuera_de_cuenta", stock: 4, ventas90: 3 }])
    expect(i.resumen).toMatchObject({ productos: 4, enCuenta: 3, fueraDeCuenta: 1, sinReferencia: 1, saltos: 1 })
    expect(i.huella).toMatch(/^[0-9a-f-]{36}\.[0-9a-f]{64}$/)
    // Nunca el costo.
    expect(JSON.stringify(i)).not.toMatch(/costo/i)
  })

  it("principal: sin corrida usa la marca fija; vínculo faltante listado", async () => {
    await db().execute(sql`DELETE FROM lista_precio_fuente_alegra WHERE tenant_id = ${A} AND cuenta_id = ${P}::uuid AND lista_id = ${privada}::uuid`)
    const { informe: i } = await informe(P)
    expect(i.huella.startsWith("sin-corrida.")).toBe(true)
    expect(i.vinculosFaltantes).toEqual([{ listaId: privada, nombre: "Instaladores", privada: true, esReferencia: false }])
  })

  it("campañas vigentes sobre el precio nuevo; par ambiguo; IVA distinto del resumen de la corrida", async () => {
    const c = await seedCampania(A, { nombre: "Semana LED", inicio: new Date(Date.now() - 86_400_000), fin: new Date(Date.now() + 86_400_000) })
    await seedRegla(A, c, { tipo: "producto", alegraId: "A1", pct: 10 })
    await par("mdp2", "A8", "m8b")
    await db().execute(sql`
      UPDATE catalog_sync_log SET resumen = ${JSON.stringify({ ivaDistinto: { total: 1, items: [{ alegraId: "A1", itemIdCuenta: "m1", codigo: "REF-A1", nombre: "Producto A1", ivaPrincipal: 21, ivaCuenta: 10.5 }] } })}::jsonb
      WHERE tenant_id = ${A} AND cuenta_id = ${M}::uuid`)
    await aplicar(A, null, "config")
    await sombra()
    const { informe: i } = await informe(M)
    expect(i.campanias).toEqual([
      expect.objectContaining({ alegraId: "A1", campania: "Semana LED", pct: 10, precioAlegra: 2000, precioCampania: 1800 }),
    ])
    expect(i.paresAmbiguos).toEqual([{ alegraId: "A8", codigo: "REF-A8", nombre: "Producto A8", items: ["m8", "m8b"] }])
    expect(i.ivaDistinto).toEqual([expect.objectContaining({ alegraId: "A1", ivaPrincipal: 21, ivaCuenta: 10.5 })])
  })

  it("CSV descargable con la huella y sin costo", async () => {
    const res = await rutaInforme.GET(req("GET", `informe?cuentaId=${M}&formato=csv`))
    expect(res.status).toBe(200)
    expect(res.headers.get("Content-Type")).toBe("text/csv; charset=utf-8")
    expect(res.headers.get("Content-Disposition")).toBe('attachment; filename="informe-precios-mdp.csv"')
    const csv = await res.text()
    expect(csv).toContain("diferencia,Tarjeta,A8,REF-A8,Producto A8,160,1600,900,×10")
    expect(csv).toContain("fuera_de_cuenta,,A2,REF-A2,Producto A2,,,,,fuera_de_cuenta,4,3,")
    expect(csv).toMatch(/huella,.*\.[0-9a-f]{64}/)
    expect(csv).not.toMatch(/costo/i)
  })
})

describe("aprobación y huella", () => {
  it("guarda usuario, fecha y huella + historial; 409 si el informe cambió", async () => {
    const huella = await aprobar(M)
    const [f] = await filas(sql`SELECT informe_aprobado_at, informe_aprobado_por, informe_huella FROM precios_fuente_cuenta WHERE tenant_id = ${A} AND cuenta_id = ${M}::uuid`)
    expect(f).toMatchObject({ informe_aprobado_por: "ana.admin@cliente.example", informe_huella: huella })
    expect(f.informe_aprobado_at).not.toBeNull()
    const h = await historial("fuente_informe_aprobado")
    expect(h).toHaveLength(1)
    expect(h[0]).toMatchObject({ objeto: `fuente-informe:${M}`, usuario: "ana.admin@cliente.example" })
    expect(h[0].despues).toMatchObject({ cuentaId: M, cuenta: "mdp", huella })
    expect((await informe(M)).aprobacion).toMatchObject({ huella, vigente: true })

    // Otra huella (el informe que vio ya no es el actual): 409 y nada cambia.
    const res = await rutaAprobar.POST(req("POST", "informe/aprobar", { cuentaId: M, huella: `x.${"0".repeat(64)}` }))
    expect(res.status).toBe(409)
    expect(await json(res)).toMatchObject({ code: "informe_cambio", error: MSG_HUELLA_DISTINTA })
    expect(await historial("fuente_informe_aprobado")).toHaveLength(1)
  })

  it("una corrida completa nueva con el mismo resultado NO vence la aprobación; un precio distinto SÍ", async () => {
    const huella = await aprobar(M)
    await db().execute(sql`
      INSERT INTO catalog_sync_log (tenant_id, cuenta_id, trigger, status, started_at, finished_at)
      VALUES (${A}, ${M}::uuid, 'manual', 'ok', now() - interval '10 minutes', now())`)
    // El espejo se vuelve a leer en la corrida nueva (mismos precios).
    await db().execute(sql`UPDATE catalog_alegra_precios_cuenta SET leido_at = now() WHERE tenant_id = ${A}`)
    await sombra(M)
    const despues = await informe(M)
    expect(despues.informe.huella).not.toBe(huella)
    expect(despues.aprobacion.vigente).toBe(true)

    await espejo("m1", [{ idPriceList: "1", price: 2100 }, { idPriceList: "2", price: 130 }, { idPriceList: "5", price: 120 }])
    await sombra(M)
    expect((await informe(M)).aprobacion.vigente).toBe(false)
    const r = await json(await rutaModo.GET(req("GET", `modo?cuentaId=${M}`)))
    expect(r.faltantes).toEqual([FALTA.informeVencido("Mar del Plata")])
  })
})

describe("requisitos de activación (cada faltante)", () => {
  const faltantes = async (cuenta = M) => {
    const res = await rutaModo.GET(req("GET", `modo?cuentaId=${cuenta}`))
    expect(res.status).toBe(200)
    return (await json(res)).faltantes as string[]
  }

  it("completo + informe aprobado => sin faltantes", async () => {
    await aprobar(M)
    expect(await faltantes()).toEqual([])
  })

  it("sin informe aprobado", async () => {
    expect(await faltantes()).toEqual([FALTA.sinInforme("Mar del Plata")])
  })

  it("lista activa sin vínculo (privada incluida)", async () => {
    await db().execute(sql`DELETE FROM lista_precio_fuente_alegra WHERE tenant_id = ${A} AND cuenta_id = ${M}::uuid AND lista_id = ${privada}::uuid`)
    await aprobar(M)
    expect(await faltantes()).toEqual([FALTA.sinVinculo("Mar del Plata", ["Instaladores"])])
  })

  it("la referencia sin vínculo", async () => {
    await db().execute(sql`DELETE FROM lista_precio_fuente_alegra WHERE tenant_id = ${A} AND cuenta_id = ${M}::uuid AND lista_id = ${tarjeta}::uuid`)
    await aprobar(M)
    expect(await faltantes()).toEqual([FALTA.sinVinculo("Mar del Plata", ["Tarjeta"]), FALTA.referenciaSinVinculo("Mar del Plata", "Tarjeta")])
  })

  it("sin lista de referencia activa", async () => {
    await db().execute(sql`UPDATE listas_precio_online SET es_referencia = false WHERE tenant_id = ${A}`)
    await aprobar(M)
    expect(await faltantes()).toEqual([FALTA.sinReferencia])
  })

  it("vínculo a una lista que Alegra ya no tiene en ESA cuenta", async () => {
    await aprobar(M)
    listasMock.porCuenta.mdp = [lista("1", "Lista 1 MDP"), lista("2", "Lista 2 MDP")]
    expect(await faltantes()).toEqual([FALTA.vinculoInvalido("Mar del Plata", ["Instaladores"])])
  })

  it("listas de Alegra que no se pudieron leer", async () => {
    await aprobar(M)
    delete listasMock.porCuenta.mdp
    listasMock.cuentasFallidas = ["mdp"]
    expect(await faltantes()).toEqual([FALTA.listasNoLeidas("Mar del Plata")])
  })

  it("secundaria sin corrida completa OK", async () => {
    await db().execute(sql`UPDATE catalog_sync_log SET status = 'parcial' WHERE tenant_id = ${A}`)
    await sombra(M)
    await aprobar(M)
    expect(await faltantes()).toEqual([FALTA.sinCorrida("Mar del Plata")])
  })

  it("la principal no exige corrida de su sync", async () => {
    await aprobar(P)
    expect(await faltantes(P)).toEqual([])
  })

  it("POST con faltantes => 409 con la lista, sin cambiar el modo ni dejar historial", async () => {
    const res = await rutaModo.POST(req("POST", "modo", { cuentaId: M, modo: "alegra", confirmar: true }))
    expect(res.status).toBe(409)
    const r = await json(res)
    expect(r.code).toBe("configuracion_incompleta")
    expect(r.faltantes).toEqual([FALTA.sinInforme("Mar del Plata")])
    expect(await modoDe(M)).toBe("calculo")
    expect(await historial("fuente_modo")).toHaveLength(0)
    expect(avisarShopMock).not.toHaveBeenCalled()
  })

  it("sin confirmar => 422", async () => {
    await aprobar(M)
    const res = await rutaModo.POST(req("POST", "modo", { cuentaId: M, modo: "alegra" }))
    expect(res.status).toBe(422)
    expect(await modoDe(M)).toBe("calculo")
  })
})

describe("cambio de modo", () => {
  it("activar (sombra ya completa): cambia el modo, deja historial y avisa al Shop; la vista toma la sombra", async () => {
    const huella = await aprobar(M)
    const res = await rutaModo.POST(req("POST", "modo", { cuentaId: M, modo: "alegra", confirmar: true }))
    expect(res.status).toBe(200)
    expect(await json(res)).toEqual({ cuentaId: M, modo: "alegra", cambio: true, avisado: true })
    expect(await modoDe(M)).toBe("alegra")
    const [f] = await filas(sql`SELECT modo_cambiado_por, modo_cambiado_at FROM precios_fuente_cuenta WHERE tenant_id = ${A} AND cuenta_id = ${M}::uuid`)
    expect(f.modo_cambiado_por).toBe("ana.admin@cliente.example")
    const h = await historial("fuente_modo")
    expect(h).toHaveLength(1)
    expect(h[0].antes).toMatchObject({ cuentaId: M, modo: "calculo" })
    expect(h[0].despues).toMatchObject({ cuentaId: M, modo: "alegra", huella })
    expect(avisarShopMock).toHaveBeenCalledWith(A)
    const [v] = await filas(sql`SELECT precios_alegra, en_cuenta FROM catalog_products_shop_cuenta WHERE tenant_id = ${A} AND cuenta = 'mdp' AND alegra_id = 'A1'`)
    expect((v.precios_alegra as { price: number }[]).map((x) => Number(x.price))).toContain(2000)
    // La principal sigue en cálculo: Central ve lo de hoy.
    const [p] = await filas(sql`SELECT precios_alegra FROM catalog_products_shop_cuenta WHERE tenant_id = ${A} AND cuenta = 'principal' AND alegra_id = 'A1'`)
    expect((p.precios_alegra as { price: number }[]).map((x) => Number(x.price))).toContain(160)
    // Mismo modo otra vez: no hace nada.
    const otra = await rutaModo.POST(req("POST", "modo", { cuentaId: M, modo: "alegra", confirmar: true }))
    expect(await json(otra)).toMatchObject({ cambio: false })
    expect(await historial("fuente_modo")).toHaveLength(1)
  })

  it("con la sombra pendiente: el informe es provisorio, no se aprueba y la activación se rechaza", async () => {
    await aprobar(M)
    // Un cambio de configuración (recálculo completo) deja la sombra pendiente.
    await aplicar(A, null, "config")
    const { informe: i } = await informe(M)
    expect(i.sombra).toMatchObject({ pendiente: true })
    const ap = await rutaAprobar.POST(req("POST", "informe/aprobar", { cuentaId: M, huella: i.huella }))
    expect(ap.status).toBe(409)
    expect(await json(ap)).toMatchObject({ code: "sombra_pendiente", error: MSG_SOMBRA_PENDIENTE })
    const res = await rutaModo.POST(req("POST", "modo", { cuentaId: M, modo: "alegra", confirmar: true }))
    expect(res.status).toBe(409)
    const r = await json(res)
    expect(r.code).toBe("configuracion_incompleta")
    expect(r.faltantes).toContain(FALTA.sombraPendiente("Mar del Plata", 0, 4))
    expect(await modoDe(M)).toBe("calculo")
    expect(await historial("fuente_modo")).toHaveLength(0)
    expect(avisarShopMock).not.toHaveBeenCalled()

    // Por tramos (de a 1 producto) se completa y la activación pasa.
    for (let n = 0; n < 20; n++) {
      const r2 = await avanzarLote(A, M, 1)
      if (!r2.pendiente) break
    }
    const [e] = await filas(sql`SELECT sombra_pendiente FROM precios_fuente_cuenta WHERE tenant_id = ${A} AND cuenta_id = ${M}::uuid`)
    expect(e.sombra_pendiente).toBe(false)
    const ok = await rutaModo.POST(req("POST", "modo", { cuentaId: M, modo: "alegra", confirmar: true }))
    expect(ok.status).toBe(200)
    expect(await modoDe(M)).toBe("alegra")
  })

  it("si el resultado cambió desde la aprobación (webhook por ids) => 409 informe_cambio y el modo no cambia", async () => {
    await aprobar(M)
    // Un precio cambia en el espejo y el webhook recalcula ese producto en la sombra.
    await db().execute(sql`UPDATE catalog_alegra_precios_cuenta SET precios = '[{"idPriceList":"1","price":2500},{"idPriceList":"2","price":130},{"idPriceList":"5","price":120}]'::jsonb WHERE tenant_id = ${A} AND item_id = 'm1'`)
    await db().execute(sql`SELECT aplicar_precios_alegra(${A}, ARRAY['A1']::text[], ${M}::uuid)`)
    const res = await cambiarModo(A, usuario, { cuentaId: M, modo: "alegra", confirmar: true }).catch((e) => e)
    expect(res).toMatchObject({ status: 409, code: "informe_cambio", message: MSG_RESULTADO_CAMBIO })
    expect(await modoDe(M)).toBe("calculo")
    expect(await historial("fuente_modo")).toHaveLength(0)
  })

  it("volver al cálculo: sin requisitos; antes se ven los costos retenidos; historial y aviso", async () => {
    await aprobar(M)
    await cambiarModo(A, usuario, { cuentaId: M, modo: "alegra", confirmar: true })
    avisarShopMock.mockClear()
    // Configuración rota y retenidos pendientes: igual se puede volver.
    await db().execute(sql`DELETE FROM lista_precio_fuente_alegra WHERE tenant_id = ${A} AND cuenta_id = ${M}::uuid`)
    await db().execute(sql`INSERT INTO precios_online_retenciones (tenant_id, alegra_id, costo_vigente, costo_propuesto, variacion_pct) VALUES (${A}, 'A1', 100, 150, 50), (${A}, 'A2', 100, 160, 60)`)
    const req1 = await json(await rutaModo.GET(req("GET", `modo?cuentaId=${M}`)))
    expect(req1.retenidos).toBe(2)
    const res = await rutaModo.POST(req("POST", "modo", { cuentaId: M, modo: "calculo", confirmar: true }))
    expect(res.status).toBe(200)
    expect(await modoDe(M)).toBe("calculo")
    const h = await historial("fuente_modo")
    expect(h[h.length - 1].despues).toMatchObject({ modo: "calculo", retenidos: 2 })
    expect(avisarShopMock).toHaveBeenCalledWith(A)
  })

  it("el aviso al Shop que falla no deshace el cambio (avisado: false)", async () => {
    await aprobar(M)
    const r = await cambiarModo(A, usuario, { cuentaId: M, modo: "alegra", confirmar: true }, {
      avisar: async () => {
        throw new Error("shop caído")
      },
    })
    expect(r).toMatchObject({ cambio: true, avisado: false })
    expect(await modoDe(M)).toBe("alegra")
  })
})

describe("estado por cuenta y Traer precios", () => {
  it("GET modo: modo, alerta, última lectura completa y aprobación por cuenta", async () => {
    await aprobar(M)
    const r = await json(await rutaModo.GET(req("GET", "modo")))
    expect(r.cuentas.map((c: Fila) => [c.slug, c.modo, c.ultimaLecturaCompleta !== null, c.informeAprobadoPor])).toEqual([
      ["igz", "calculo", false, null],
      ["mdp", "calculo", true, "ana.admin@cliente.example"],
    ])
    expect(JSON.stringify(r)).not.toContain(MB)
  })

  it("con una lectura en curso responde 'Ya hay una lectura de Alegra en curso…' y no inicia otra", async () => {
    await db().execute(sql`
      INSERT INTO catalog_sync_cursor (tenant_id, cursor, lock_hasta, actividad_at)
      VALUES (${A}, '{"v":1,"fase":"principal","principal":null,"principalResult":null,"pendientes":[],"cuentas":[]}'::jsonb, now() + interval '5 minutes', now())`)
    const antes = await filas(sql`SELECT count(*)::int AS n FROM catalog_sync_log WHERE tenant_id = ${A}`)
    const res = await rutaTraer.POST(req("POST", "traer"))
    expect(res.status).toBe(409)
    expect(await json(res)).toEqual({ ok: false, error: MSG_LECTURA_EN_CURSO })
    expect(await filas(sql`SELECT count(*)::int AS n FROM catalog_sync_log WHERE tenant_id = ${A}`)).toEqual(antes)
  })

  it("GET traer: última lectura completa por cuenta", async () => {
    const r = await json(await rutaTraer.GET(req("GET", "traer")))
    expect(r.cuentas.map((c: Fila) => [c.slug, c.ultimaLecturaCompleta !== null])).toEqual([
      ["igz", false],
      ["mdp", true],
    ])
  })
})
