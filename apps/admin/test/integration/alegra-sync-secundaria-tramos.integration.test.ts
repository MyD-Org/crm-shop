import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { sql } from "drizzle-orm"
import { getDb } from "@/db"
import type { AlegraCategory, AlegraProduct } from "@/lib/alegra"
import { crearSucursal } from "@/lib/sucursales-repo"
import { seedTenant, truncateAll } from "./helpers"

// Sync de una cuenta SECUNDARIA reanudable por tramos (fix: mdp tarda ~10 min y la función de
// 300 s la cortaba). Contra Postgres real (crm_test) con Alegra mockeado; cada cuenta se distingue
// por su token. Datos inventados: tenant-a, cuentas `principal` (igz) y `mdp`.

const items: Record<string, AlegraProduct[]> = { "tok-igz": [], "tok-mdp": [] }
let tamLote = 3
const lotesLeidos: { token: string; start: number }[] = []
const relecturas: string[] = []

vi.mock("@/lib/alegra", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/alegra")>()),
  listAllCategories: async () => [] as AlegraCategory[],
  listAllItems: async (cfg: { alegraToken: string }) => items[cfg.alegraToken] ?? [],
  listItemsLote: async (cfg: { alegraToken: string }, start: number) => {
    lotesLeidos.push({ token: cfg.alegraToken, start })
    const todos = items[cfg.alegraToken] ?? []
    return { items: todos.slice(start, start + tamLote), siguiente: start + tamLote, fin: start + tamLote >= todos.length }
  },
  getItemParaEspejo: async (cfg: { alegraToken: string }, id: string) => {
    relecturas.push(id)
    return (items[cfg.alegraToken] ?? []).find((x) => x.alegraId === id) ?? null
  },
}))

const { avisarShopMock } = vi.hoisted(() => ({ avisarShopMock: vi.fn() }))
vi.mock("@/lib/aviso-shop", () => ({ avisarShop: avisarShopMock, desactivarAvisoShop: vi.fn() }))

const { syncTenant } = await import("@/lib/alegra-sync-tenant")
const { MSG_CORRIDA_INTERRUMPIDA } = await import("@/lib/alegra-sync-guarda")
const { correrSync } = await import("@/lib/alegra-sync-runner")
const { traerPreciosTramo } = await import("@/lib/precios-fuente-traer")

const A = "tenant-a"
const cfg = { id: A, alegraEmail: "igz@cliente.example", alegraToken: "tok-igz", alegraMock: false } as Parameters<typeof syncTenant>[0]

function it_(alegraId: string, code: string | null, stock: number | null, over: Partial<AlegraProduct> = {}, lista = { id: "1", name: "General" }): AlegraProduct {
  const prices = [{ idPriceList: lista.id, name: lista.name, price: 1000 }]
  return {
    alegraId,
    code,
    name: `Producto ${code ?? alegraId}`,
    description: null,
    categoryAlegraId: null,
    prices,
    stock,
    status: "active",
    images: [],
    brand: null,
    ivaPorcentaje: 21,
    raw: { id: alegraId, price: prices },
    ...over,
  }
}
const mdp = (alegraId: string, code: string | null, stock: number | null, over: Partial<AlegraProduct> = {}) =>
  it_(alegraId, code, stock, over, { id: "9", name: "general" })

const db = () => getDb()
type Fila = Record<string, unknown>
const filas = async (consulta: ReturnType<typeof sql>): Promise<Fila[]> => [...(await db().execute(consulta))] as Fila[]
const logMdp = async () =>
  (
    await filas(sql`
      SELECT l.* FROM catalog_sync_log l JOIN alegra_cuentas c ON c.id = l.cuenta_id
      WHERE l.tenant_id = ${A} AND c.slug = 'mdp' ORDER BY l.started_at DESC LIMIT 1`)
  )[0]
const logsMdp = async () =>
  filas(sql`
    SELECT l.status, l.error FROM catalog_sync_log l JOIN alegra_cuentas c ON c.id = l.cuenta_id
    WHERE l.tenant_id = ${A} AND c.slug = 'mdp' ORDER BY l.started_at`)
const cursor = async () => (await filas(sql`SELECT * FROM catalog_sync_cursor WHERE tenant_id = ${A}`))[0]

/** Saca marcas de tiempo e ids generados: lo que queda tiene que ser igual en uno o varios tramos. */
const sinTiempos = (xs: Fila[]) =>
  xs.map((x) => Object.fromEntries(Object.entries(x).filter(([k]) => !k.endsWith("_at") && k !== "id" && k !== "cuenta_id")))

async function foto() {
  const stock = await filas(sql`SELECT * FROM catalog_stock_sucursal WHERE tenant_id = ${A} ORDER BY sucursal, alegra_id`)
  const productos = await filas(sql`SELECT * FROM catalog_products WHERE tenant_id = ${A} ORDER BY alegra_id`)
  const espejo = await filas(sql`SELECT item_id, tipo, estado, precios, iva_porcentaje, unidad, codigo_barras FROM catalog_alegra_precios_cuenta WHERE tenant_id = ${A} ORDER BY item_id`)
  const log = await logMdp()
  return {
    stock: sinTiempos(stock),
    productos: sinTiempos(productos),
    espejo,
    log: { status: log.status, items: log.items_synced, error: log.error, resumen: log.resumen },
  }
}

async function preparar() {
  await truncateAll()
  await db().execute(sql`
    truncate table catalog_products, catalog_categories, catalog_sync_log, catalog_sync_cursor, catalog_overlay,
      catalog_stock_sucursal, catalog_alegra_precios_cuenta, alegra_cuentas restart identity cascade`)
  await seedTenant(A)
  await db().execute(sql`INSERT INTO alegra_cuentas (tenant_id, slug, nombre, principal) VALUES (${A}, 'principal', 'Iguazú', true)`)
  await db().execute(sql`
    INSERT INTO alegra_cuentas (tenant_id, slug, nombre, alegra_email, alegra_token) VALUES (${A}, 'mdp', 'Mar del Plata', 'mdp@cliente.example', 'tok-mdp')`)
  await crearSucursal(A, { slug: "igz", nombre: "Iguazú" })
  await crearSucursal(A, { slug: "mdp", nombre: "Mar del Plata" })
  await db().execute(sql`UPDATE sucursales SET cuenta_alegra_id = (SELECT id FROM alegra_cuentas WHERE tenant_id = ${A} AND principal) WHERE tenant_id = ${A} AND slug = 'igz'`)
  await db().execute(sql`UPDATE sucursales SET cuenta_alegra_id = (SELECT id FROM alegra_cuentas WHERE tenant_id = ${A} AND slug = 'mdp') WHERE tenant_id = ${A} AND slug = 'mdp'`)
  tamLote = 3
  lotesLeidos.length = 0
  relecturas.length = 0
  avisarShopMock.mockReset()
  avisarShopMock.mockResolvedValue({ propagado: true })
}

const PRINCIPAL = (): AlegraProduct[] => [
  it_("1", "A1", 5),
  it_("2", "A2", 5),
  it_("3", "A3", 5),
  it_("4", "A4", 5),
  it_("5", "A5", 5),
  it_("6", "A6", 5),
  it_("50", "V", null, { tipo: "padre" }),
  it_("51", "V", 2, { tipo: "variante", padreAlegraId: "50", varianteClave: "rojo" }),
]

/** Corrida anterior: deja filas que la corrida medida ya no ve (para probar las bajas). */
const MDP_ANTES = (): AlegraProduct[] => [...MDP(), mdp("98", "A5", 7), mdp("99", "S9", 3)]

const MDP = (): AlegraProduct[] => [
  mdp("10", "A1", 4),
  mdp("11", "A2", 0),
  mdp("12", "A3", 9),
  mdp("13", "S1", 2, { unidad: "meter", codigoBarras: "2000000000015" }),
  mdp("14", "S2", 0),
  mdp("15", "S3", 6),
  mdp("16", "D1", 1),
  mdp("17", "D1", 1),
  mdp("18", null, 1),
  mdp("20", "V", null, { tipo: "padre" }),
  mdp("21", "V", 3, { tipo: "variante", padreAlegraId: "20", varianteClave: "rojo" }),
  mdp("22", "V", 5, { tipo: "variante", padreAlegraId: "20", varianteClave: "azul" }),
  mdp("30", "W", null, { tipo: "padre" }),
  mdp("31", "W", 8, { tipo: "variante", padreAlegraId: "30", varianteClave: "chico" }),
  mdp("40", "A4", 1),
  mdp("41", "S4", 1),
  mdp("42", "A6", 2),
  mdp("43", "S5", 0),
]

/** Escenario con historia: una corrida completa anterior con dos ítems de más en MDP. */
async function escenario() {
  await preparar()
  items["tok-igz"] = PRINCIPAL()
  items["tok-mdp"] = MDP_ANTES()
  const r0 = await syncTenant(cfg, "cron")
  expect(r0.ok).toBe(true)
  items["tok-mdp"] = MDP()
  lotesLeidos.length = 0
  avisarShopMock.mockClear()
}

async function porTramos(presupuestoMs = 0): Promise<{ tramos: number; ultimo: Awaited<ReturnType<typeof syncTenant>> }> {
  let r = await syncTenant(cfg, "manual", { presupuestoMs })
  let tramos = 1
  while (r.continuar) {
    r = await syncTenant(cfg, "manual", { presupuestoMs })
    tramos++
    if (tramos > 50) throw new Error("no termina")
  }
  return { tramos, ultimo: r }
}

/** Deja MDP a mitad de su lectura (un lote leído, corrida abierta). */
async function mdpAMedias() {
  await escenario()
  let r = await syncTenant(cfg, "manual", { presupuestoMs: 0 })
  while (r.continuar && (r.progreso?.cuenta === "principal" || (r.progreso?.leidos ?? 0) < 3)) {
    r = await syncTenant(cfg, "manual", { presupuestoMs: 0 })
  }
  expect((await logMdp()).status).toBe("running")
}

beforeEach(async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {})
  vi.spyOn(console, "info").mockImplementation(() => {})
})

afterAll(async () => {
  vi.restoreAllMocks()
  await truncateAll()
})

describe("secundaria por tramos", () => {
  it("en varios tramos termina igual que en uno: mismo stock, mismo espejo, mismas bajas, mismo resumen", async () => {
    await escenario()
    const r1 = await syncTenant(cfg, "manual")
    expect(r1.ok).toBe(true)
    expect(r1.continuar).toBeUndefined()
    const deUna = await foto()
    expect(deUna.espejo.find((f) => f.item_id === "13")).toMatchObject({ iva_porcentaje: "21.00", unidad: "meter", codigo_barras: "2000000000015" })
    // Sanidad del escenario: hubo bajas y solo-secundaria.
    expect(deUna.log.status).toBe("ok")
    expect(deUna.productos.find((p) => p.alegra_id === "mdp:99")?.status).toBe("inactive")
    expect(deUna.stock.find((s) => s.sucursal === "mdp" && s.alegra_id === "5")?.stock).toBe("0")
    expect(deUna.espejo.find((e) => e.item_id === "99")?.estado).toBe("inactive")

    await escenario()
    const { tramos, ultimo } = await porTramos(0)
    expect(ultimo.ok).toBe(true)
    expect(ultimo.cuentas?.[0]).toMatchObject({ ok: true, cuenta: "mdp", itemsSynced: MDP().length })
    // La principal (8 ítems, lotes de 3) + MDP (18 ítems: 6 lotes) + el cierre de MDP.
    const lotesMdp = lotesLeidos.filter((l) => l.token === "tok-mdp").map((l) => l.start)
    expect(lotesMdp).toEqual([0, 3, 6, 9, 12, 15])
    expect(tramos).toBeGreaterThanOrEqual(3 + 6)
    expect(await foto()).toEqual(deUna)
    expect(await cursor()).toBeUndefined()
  })

  it("un tramo intermedio no da bajas, no marca ok, no aplica precios ni avisa al Shop", async () => {
    await escenario()
    let r = await syncTenant(cfg, "manual", { presupuestoMs: 0 })
    while (r.continuar && r.progreso?.cuenta === "principal") r = await syncTenant(cfg, "manual", { presupuestoMs: 0 })
    // Primer tramo de MDP (todavía sin leer: la principal cerró sin margen) y el siguiente, que lee un lote.
    if (r.progreso?.leidos === 0) r = await syncTenant(cfg, "manual", { presupuestoMs: 0 })
    const avisosAntes = avisarShopMock.mock.calls.length

    expect(r.continuar).toBe(true)
    expect(r.progreso).toMatchObject({ cuenta: "mdp", nombre: "Mar del Plata", leidos: 3, estimado: MDP_ANTES().length })
    const log = await logMdp()
    expect(log.status).toBe("running")
    expect(log.items_synced).toBe(3)
    // Nada de lo que pide la lectura completa.
    const viejo = (await filas(sql`SELECT status FROM catalog_products WHERE tenant_id = ${A} AND alegra_id = 'mdp:99'`))[0]
    expect(viejo.status).toBe("active")
    const stockViejo = (await filas(sql`SELECT stock FROM catalog_stock_sucursal WHERE tenant_id = ${A} AND sucursal = 'mdp' AND alegra_id = '5'`))[0]
    expect(stockViejo.stock).toBe("7")
    const espejoViejo = (await filas(sql`SELECT estado FROM catalog_alegra_precios_cuenta WHERE tenant_id = ${A} AND item_id = '99'`))[0]
    expect(espejoViejo.estado).toBe("active")
    // El espejo de lo leído sí se escribe por lote.
    const c = await cursor()
    expect((c.cursor as { cuenta: { leidos: number; bloques: string[] } }).cuenta).toMatchObject({ leidos: 3 })

    const { ultimo } = await porTramos(0)
    expect(ultimo.ok).toBe(true)
    expect(avisarShopMock.mock.calls.length).toBeGreaterThan(avisosAntes)
    expect((await logMdp()).status).toBe("ok")
  })

  it("un solo-secundaria que se guardó liviano (la principal cambió entre tramos) se relee entero al cerrar", async () => {
    await escenario()
    let r = await syncTenant(cfg, "manual", { presupuestoMs: 0 })
    while (r.continuar && (r.progreso?.cuenta === "principal" || (r.progreso?.leidos ?? 0) < 3)) {
      r = await syncTenant(cfg, "manual", { presupuestoMs: 0 })
    }
    // A1 se leyó como par (liviano). La principal lo da de baja antes del cierre: pasa a solo-secundaria.
    await db().execute(sql`UPDATE catalog_products SET status = 'inactive' WHERE tenant_id = ${A} AND alegra_id = '1'`)
    const { ultimo } = await porTramos(0)

    expect(ultimo.ok).toBe(true)
    expect(relecturas).toEqual(["10"])
    const adoptado = (await filas(sql`SELECT name, prices, raw FROM catalog_products WHERE tenant_id = ${A} AND alegra_id = 'mdp:10'`))[0]
    expect(adoptado.name).toBe("Producto A1")
    expect(adoptado.prices).toEqual([{ idPriceList: "1", name: "General", price: 1000 }])
  })
})

describe("corridas abandonadas", () => {
  it("cursor sin actividad hace más de 15 min: la corrida de MDP se cierra como interrumpida y la próxima empieza de cero", async () => {
    await mdpAMedias()
    await db().execute(sql`UPDATE catalog_sync_cursor SET actividad_at = now() - interval '20 minutes', lock_hasta = NULL WHERE tenant_id = ${A}`)

    const r = await syncTenant(cfg, "manual", { presupuestoMs: 0 })
    // Al tomar el cursor abandonado ya se cerró la de MDP (no queda 'running').
    expect(r.continuar).toBe(true)
    expect(r.progreso?.cuenta).toBe("principal")
    expect((await logsMdp()).map((l) => l.status)).toEqual(["ok", "error"])
    expect((await logsMdp())[1].error).toBe(MSG_CORRIDA_INTERRUMPIDA)

    const { ultimo } = await porTramos(0)
    expect(ultimo.ok).toBe(true)
    expect((await logsMdp()).map((l) => l.status)).toEqual(["ok", "error", "ok"])
  })

  it("el tramo de una función que murió (lock vencido) se retoma desde el cursor", async () => {
    await mdpAMedias()
    await db().execute(sql`UPDATE catalog_sync_cursor SET lock_hasta = now() - interval '1 minute' WHERE tenant_id = ${A}`)
    lotesLeidos.length = 0

    const { ultimo } = await porTramos(0)

    expect(ultimo.ok).toBe(true)
    expect(lotesLeidos.filter((l) => l.token === "tok-mdp")[0].start).toBe(3)
    expect((await logsMdp()).map((l) => l.status)).toEqual(["ok", "ok"])
  })

  it("si otra corrida cerró la de MDP mientras tanto, la cuenta empieza otra lectura de cero", async () => {
    await mdpAMedias()
    await db().execute(sql`
      UPDATE catalog_sync_log SET status = 'error', error = ${MSG_CORRIDA_INTERRUMPIDA}
      WHERE tenant_id = ${A} AND status = 'running'`)
    lotesLeidos.length = 0

    const { ultimo } = await porTramos(0)

    expect(ultimo.ok).toBe(true)
    expect(lotesLeidos.filter((l) => l.token === "tok-mdp")[0].start).toBe(0)
    expect((await logsMdp()).map((l) => l.status)).toEqual(["ok", "error", "ok"])
  })
})

describe("revisión diaria (runner sin presupuesto)", () => {
  it("lee la secundaria de una y termina", async () => {
    await escenario()
    const { resumenes, exitCode } = await correrSync([cfg], { log: () => {} })
    expect(exitCode).toBe(0)
    expect(resumenes[0].cuentas?.[0]).toMatchObject({ cuenta: "mdp", ok: true, itemsSynced: MDP().length })
    // Sin presupuesto no hay tramos: MDP se lee con listAllItems.
    expect(lotesLeidos.filter((l) => l.token === "tok-mdp")).toHaveLength(0)
    expect((await logMdp()).status).toBe("ok")
  })

  it("retoma un cursor que dejó el botón a mitad de MDP y lo termina", async () => {
    await mdpAMedias()
    await db().execute(sql`UPDATE catalog_sync_cursor SET lock_hasta = NULL WHERE tenant_id = ${A}`)
    const { resumenes, exitCode } = await correrSync([cfg], { log: () => {} })
    expect(exitCode).toBe(0)
    expect(resumenes[0].cuentas?.[0]).toMatchObject({ cuenta: "mdp", ok: true, itemsSynced: MDP().length })
    expect((await logsMdp()).map((l) => l.status)).toEqual(["ok", "ok"])
    expect(await cursor()).toBeUndefined()
  })
})

describe("Traer precios de Alegra ahora", () => {
  it("devuelve continuar (con la cuenta en curso) hasta el final y después la última lectura completa por cuenta", async () => {
    await escenario()
    const sync = (c: typeof cfg) => syncTenant(c, "manual", { presupuestoMs: 0 })
    let r = await traerPreciosTramo(cfg, { sync })
    const cuentasVistas = new Set<string>()
    let vueltas = 0
    const mdpAntes = (await logMdp()).finished_at as Date
    while (r.status === 200 && r.cuerpo.ok && r.cuerpo.continuar) {
      if (r.cuerpo.progreso) cuentasVistas.add(r.cuerpo.progreso.cuenta)
      r = await traerPreciosTramo(cfg, { sync })
      if (++vueltas > 50) throw new Error("no termina")
    }
    expect([...cuentasVistas].sort()).toEqual(["mdp", "principal"])
    expect(r.status).toBe(200)
    if (!(r.cuerpo.ok && !r.cuerpo.continuar)) throw new Error("esperaba el final")
    const lecturaMdp = r.cuerpo.cuentas.find((c) => c.slug === "mdp")
    expect(lecturaMdp?.ultimaLecturaCompleta).toBeTruthy()
    expect(new Date(lecturaMdp?.ultimaLecturaCompleta as string).getTime()).toBeGreaterThan(new Date(mdpAntes).getTime())
    expect(r.cuerpo.cuentas.find((c) => c.principal)?.ultimaLecturaCompleta).toBeTruthy()
  })
})
