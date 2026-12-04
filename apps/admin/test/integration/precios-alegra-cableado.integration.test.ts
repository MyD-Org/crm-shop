import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { sql } from "drizzle-orm"
import { getDb } from "@/db"
import type { AlegraProduct, AlegraPriceList } from "@/lib/alegra"
import type { TenantConfig } from "@/lib/tenants"
import { crearSucursal } from "@/lib/sucursales-repo"
import { seedTenant, truncateAll } from "./helpers"
import { seedLista } from "./precios-online-helpers"

// Cableado de la sombra de precios desde Alegra (0112, change `precios-desde-listas-alegra`, E2):
//  - la sync de una cuenta secundaria y el webhook de un ítem re-materializan la sombra de ESA cuenta;
//  - un cambio de vínculos SÓLO marca la sombra de la cuenta pendiente (0114): la recalcula por
//    tramos `avanzarSombra`; el aviso al Shop, al completarse, sólo si la cuenta está en `alegra`.
// Alegra mockeado; DB real (crm_test). Datos inventados.

const items: Record<string, AlegraProduct[]> = { "tok-igz": [], "tok-mdp": [] }

vi.mock("@/lib/alegra", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/alegra")>()),
  listAllCategories: async () => [],
  listAllItems: async (cfg: { alegraToken: string }) => items[cfg.alegraToken] ?? [],
}))
const { avisarShopMock } = vi.hoisted(() => ({ avisarShopMock: vi.fn() }))
vi.mock("@/lib/aviso-shop", () => ({ avisarShop: avisarShopMock }))

const { syncCuentaSecundaria } = await import("@/lib/alegra-sync-cuenta")
const { refrescarItemDeCuenta } = await import("@/lib/alegra-stock-cuenta")
const { guardarVinculo } = await import("@/lib/precios-fuente-repo")
const { avanzarSombra } = await import("@/lib/precios-alegra-sombra")

const A = "tenant-cableado"
const base = { id: A, alegraEmail: "igz@cliente.example", alegraToken: "tok-igz", alegraMock: false } as TenantConfig
const usuario = { id: "u1", name: "Ana", email: "ana@cliente.example" }

const db = () => getDb()
type Fila = Record<string, unknown>
const filas = async (q: ReturnType<typeof sql>): Promise<Fila[]> => [...(await db().execute(q))] as Fila[]

let P: string
let M: string
let tarjeta: string

function mdp(alegraId: string, code: string, precio: number): AlegraProduct {
  const prices = [{ idPriceList: "1", name: "Lista 1", price: precio }]
  return {
    alegraId,
    code,
    name: `Producto ${code}`,
    description: null,
    categoryAlegraId: null,
    prices,
    stock: 3,
    status: "active",
    images: [],
    brand: null,
    ivaPorcentaje: 21,
    costo: 400,
    raw: { id: alegraId, price: prices },
  }
}

const listasAlegra = (porCuenta: Record<string, AlegraPriceList[]>) => ({
  leerListas: async () => ({ porCuenta, cuentasFallidas: [] }),
  tenant: async () => base,
})
const LISTAS = {
  principal: [{ alegraId: "1", name: "Lista 1", type: null, status: "active" }] as AlegraPriceList[],
  mdp: [{ alegraId: "1", name: "Lista 1", type: null, status: "active" }] as AlegraPriceList[],
}

async function sombra(cuenta: string, alegraId: string) {
  const [f] = await filas(sql`SELECT * FROM catalog_precios_web_alegra WHERE tenant_id = ${A} AND cuenta_id = ${cuenta}::uuid AND alegra_id = ${alegraId}`)
  return f as { en_cuenta: boolean; precios_online: { price: number }[] } | undefined
}

async function pendiente(cuenta: string) {
  const [f] = await filas(sql`SELECT sombra_pendiente, alerta FROM precios_fuente_cuenta WHERE tenant_id = ${A} AND cuenta_id = ${cuenta}::uuid`)
  return f as { sombra_pendiente: boolean; alerta: string | null }
}

async function cuentaMdp() {
  return { id: M, slug: "mdp", nombre: "Mar del Plata", principal: false, alegraEmail: "mdp@cliente.example", alegraToken: "tok-mdp", alegraMock: false }
}

beforeEach(async () => {
  await truncateAll()
  await db().execute(sql`truncate table catalog_products, catalog_categories, catalog_sync_log, catalog_overlay, catalog_stock_sucursal, alegra_cuentas restart identity cascade`)
  await seedTenant(A)
  ;[{ id: P }] = (await filas(sql`INSERT INTO alegra_cuentas (tenant_id, slug, nombre, principal) VALUES (${A}, 'principal', 'Iguazú', true) RETURNING id`)) as { id: string }[]
  ;[{ id: M }] = (await filas(
    sql`INSERT INTO alegra_cuentas (tenant_id, slug, nombre, alegra_email, alegra_token) VALUES (${A}, 'mdp', 'Mar del Plata', 'mdp@cliente.example', 'tok-mdp') RETURNING id`,
  )) as { id: string }[]
  await crearSucursal(A, { slug: "igz", nombre: "Iguazú" })
  await crearSucursal(A, { slug: "mdp", nombre: "Mar del Plata" })
  await db().execute(sql`UPDATE sucursales SET cuenta_alegra_id = ${P}::uuid WHERE tenant_id = ${A} AND slug = 'igz'`)
  await db().execute(sql`UPDATE sucursales SET cuenta_alegra_id = ${M}::uuid WHERE tenant_id = ${A} AND slug = 'mdp'`)
  await db().execute(sql`
    INSERT INTO catalog_products (tenant_id, alegra_id, code, name, status, stock, raw)
    VALUES (${A}, '1', 'AAA', 'Producto AAA', 'active', 5, '{"price":[{"idPriceList":"1","price":1000}]}'::jsonb)`)
  tarjeta = await seedLista(A, "Tarjeta", "1.6", { esReferencia: true })
  items["tok-mdp"] = []
  avisarShopMock.mockReset()
  avisarShopMock.mockResolvedValue({ propagado: true })
  vi.spyOn(console, "warn").mockImplementation(() => {})
  vi.spyOn(console, "info").mockImplementation(() => {})
})

afterAll(async () => {
  vi.restoreAllMocks()
  await truncateAll()
})

describe("cambio de vínculos", () => {
  it("sólo guarda el vínculo y marca la sombra pendiente; los tramos la completan; en `calculo` no avisa al Shop", async () => {
    await guardarVinculo(A, usuario, { listaId: tarjeta, cuentaId: P, alegraPriceListId: "1" }, listasAlegra(LISTAS))
    expect(await sombra(P, "1")).toBeUndefined()
    expect((await pendiente(P)).sombra_pendiente).toBe(true)
    const r = await avanzarSombra(A)
    expect(r.continuar).toBe(false)
    expect((await pendiente(P)).sombra_pendiente).toBe(false)
    expect(Number((await sombra(P, "1"))!.precios_online[0].price)).toBe(1000)
    expect(avisarShopMock).not.toHaveBeenCalled()
  })

  it("con la cuenta en `alegra`: quitar el vínculo deja la alerta y no pisa los precios; al completarse avisa al Shop", async () => {
    await guardarVinculo(A, usuario, { listaId: tarjeta, cuentaId: P, alegraPriceListId: "1" }, listasAlegra(LISTAS))
    await avanzarSombra(A)
    await db().execute(sql`UPDATE precios_fuente_cuenta SET modo = 'alegra' WHERE tenant_id = ${A} AND cuenta_id = ${P}::uuid`)
    await db().execute(sql`UPDATE catalog_products SET raw = '{"price":[{"idPriceList":"1","price":1100}]}'::jsonb WHERE tenant_id = ${A}`)
    await guardarVinculo(A, usuario, { listaId: tarjeta, cuentaId: P, alegraPriceListId: null }, listasAlegra(LISTAS))
    // Trabada por configuración: no avanza, no pisa y no avisa.
    const r = await avanzarSombra(A)
    expect(r.continuar).toBe(false)
    expect(avisarShopMock).not.toHaveBeenCalled()
    expect(Number((await sombra(P, "1"))!.precios_online[0].price)).toBe(1000)
    const f = await pendiente(P)
    expect(f.sombra_pendiente).toBe(true)
    expect(f.alerta).toMatch(/^Falta indicar la lista de Alegra de Iguazú para: Tarjeta\./)
    // Vuelve el vínculo: se completa, toma el precio nuevo y avisa una vez.
    await guardarVinculo(A, usuario, { listaId: tarjeta, cuentaId: P, alegraPriceListId: "1" }, listasAlegra(LISTAS))
    await avanzarSombra(A)
    expect(avisarShopMock).toHaveBeenCalledTimes(1)
    expect(Number((await sombra(P, "1"))!.precios_online[0].price)).toBe(1100)
    expect(await pendiente(P)).toMatchObject({ sombra_pendiente: false, alerta: null })
  })
})

describe("sync de la cuenta secundaria y webhook", () => {
  beforeEach(async () => {
    await guardarVinculo(A, usuario, { listaId: tarjeta, cuentaId: M, alegraPriceListId: "1" }, listasAlegra(LISTAS))
  })

  it("la sync completa de mdp deja la sombra de mdp con el precio de SU espejo", async () => {
    expect((await sombra(M, "1"))?.en_cuenta ?? false).toBe(false)
    items["tok-mdp"] = [mdp("900", "AAA", 2000)]
    const r = await syncCuentaSecundaria(base, await cuentaMdp(), "manual")
    expect(r.ok).toBe(true)
    const s = await sombra(M, "1")
    expect(s!.en_cuenta).toBe(true)
    expect(Number(s!.precios_online[0].price)).toBe(2000)
    // El cierre de la sync de la cuenta completa la sombra (por tramos).
    expect((await pendiente(M)).sombra_pendiente).toBe(false)
  })

  it("el webhook de un ítem pareado re-materializa ese producto en mdp", async () => {
    items["tok-mdp"] = [mdp("900", "AAA", 2000)]
    await syncCuentaSecundaria(base, await cuentaMdp(), "manual")
    await refrescarItemDeCuenta(base, "mdp:900", new Date(), {}, { getItem: async () => mdp("900", "AAA", 2345.67) })
    expect(Number((await sombra(M, "1"))!.precios_online[0].price)).toBe(2345.67)
    // 404: el ítem queda inactivo => fuera de cuenta.
    await refrescarItemDeCuenta(base, "mdp:900", new Date(), {}, { getItem: async () => null })
    expect(await sombra(M, "1")).toMatchObject({ en_cuenta: false, precios_online: [] })
  })
})
