import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { sql } from "drizzle-orm"
import postgres from "postgres"
import { getDb } from "@/db"
import type { AlegraPriceList } from "@/lib/alegra"
import type { TenantConfig } from "@/lib/tenants"
import { recalcularGrupos } from "@/lib/catalogo-variantes-repo"
import { crearSucursal } from "@/lib/sucursales-repo"
import { TEST_DATABASE_URL, assertLocalTestDb } from "./db-url"
import { seedTenant, truncateAll } from "./helpers"
import { aplicar, seedCampania, seedLista, seedProducto, seedRegla } from "./precios-online-helpers"

// Sombra de precios desde Alegra por tramos (0114, fix `sombra-precios-por-lotes`) contra Postgres
// real (crm_test). Datos inventados.
//  - guardar un vínculo sólo marca la sombra pendiente (no la materializa);
//  - recorrer la cuenta en lotes chicos da EXACTAMENTE la misma sombra que una corrida entera;
//  - entre lotes el lock `precios_online:<tenant>` se suelta: un recálculo de costo espera a lo
//    sumo un lote, no la cuenta entera;
//  - los timeouts (sentencia y lock) cortan y el tramo termina sin error.

const { avisarShopMock } = vi.hoisted(() => ({ avisarShopMock: vi.fn(async () => ({ propagado: true })) }))
vi.mock("@/lib/aviso-shop", () => ({ avisarShop: avisarShopMock }))

const { avanzarLote, avanzarSombra, conTimeouts, esTimeout, estadoSombra } = await import("@/lib/precios-alegra-sombra")
const { guardarVinculo } = await import("@/lib/precios-fuente-repo")

const T = "tenant-sombra-lotes"
const N = 41 // productos de la principal (más una fila sólo-MDP)

const db = () => getDb()
type Fila = Record<string, unknown>
const filas = async (q: ReturnType<typeof sql>): Promise<Fila[]> => [...(await db().execute(q))] as Fila[]
const id = (i: number) => `P${String(i).padStart(3, "0")}`

let P: string
let M: string
let tarjeta: string
let transf: string
let privada: string

async function vincular(cuenta: string, lista: string, idAlegra: string) {
  await db().execute(sql`
    INSERT INTO lista_precio_fuente_alegra (tenant_id, lista_id, cuenta_id, alegra_price_list_id, alegra_price_list_nombre, updated_por)
    VALUES (${T}, ${lista}::uuid, ${cuenta}::uuid, ${idAlegra}, ${"Lista " + idAlegra}, 'ana@cliente.example')
    ON CONFLICT (tenant_id, lista_id, cuenta_id) DO UPDATE SET alegra_price_list_id = excluded.alegra_price_list_id`)
}

/** La sombra entera del tenant, ordenada: lo que se compara entre corridas. */
const foto = () =>
  filas(sql`
    SELECT cuenta_id, alegra_id, en_cuenta, motivo, item_id_cuenta, precios_online, precios_online_privados,
           precio_online_ref, campanias_online, es_representante
    FROM catalog_precios_web_alegra WHERE tenant_id = ${T} ORDER BY cuenta_id, alegra_id`)

const estado = async (cuenta: string) =>
  (await filas(sql`SELECT sombra_pendiente, sombra_cursor, alerta FROM precios_fuente_cuenta WHERE tenant_id = ${T} AND cuenta_id = ${cuenta}::uuid`))[0] as {
    sombra_pendiente: boolean
    sombra_cursor: string | null
    alerta: string | null
  }

/** Recorre una cuenta de a `lote` productos, cada lote en su transacción corta. Devuelve cuántos lotes. */
async function porTramos(cuenta: string, lote: number): Promise<number> {
  for (let n = 1; n <= 500; n++) {
    const r = await avanzarLote(T, cuenta, lote)
    if (!r.pendiente) return n
  }
  throw new Error("porTramos: no terminó")
}

beforeEach(async () => {
  await truncateAll()
  await db().execute(sql`truncate table catalog_products, catalog_sync_log, catalog_overlay, catalog_stock_sucursal, alegra_cuentas, campanias restart identity cascade`)
  avisarShopMock.mockClear()
  await seedTenant(T)
  ;[{ id: P }] = (await filas(sql`INSERT INTO alegra_cuentas (tenant_id, slug, nombre, principal) VALUES (${T}, 'principal', 'Iguazú', true) RETURNING id`)) as { id: string }[]
  ;[{ id: M }] = (await filas(sql`INSERT INTO alegra_cuentas (tenant_id, slug, nombre) VALUES (${T}, 'mdp', 'Mar del Plata') RETURNING id`)) as { id: string }[]
  await crearSucursal(T, { slug: "igz", nombre: "Iguazú" })
  await crearSucursal(T, { slug: "mdp", nombre: "Mar del Plata" })
  await db().execute(sql`UPDATE sucursales SET cuenta_alegra_id = ${P}::uuid WHERE tenant_id = ${T} AND slug = 'igz'`)
  await db().execute(sql`UPDATE sucursales SET cuenta_alegra_id = ${M}::uuid WHERE tenant_id = ${T} AND slug = 'mdp'`)

  tarjeta = await seedLista(T, "Tarjeta", "1.6", { esReferencia: true, orden: 0 })
  transf = await seedLista(T, "Transferencia", "1.3", { orden: 1 })
  privada = await seedLista(T, "Instaladores", "1.2", { orden: 2, privada: true })
  for (const c of [P, M]) {
    await db().execute(sql`INSERT INTO precios_fuente_cuenta (tenant_id, cuenta_id) VALUES (${T}, ${c}::uuid)`)
    await vincular(c, tarjeta, "1")
    await vincular(c, transf, "2")
    await vincular(c, privada, "5")
  }
  const corrida = new Date(Date.now() - 3_600_000)
  await db().execute(sql`
    INSERT INTO catalog_sync_log (tenant_id, cuenta_id, trigger, status, started_at, finished_at)
    VALUES (${T}, ${M}::uuid, 'cron', 'ok', ${corrida.toISOString()}::timestamptz, now())`)

  for (let i = 1; i <= N; i++) {
    const p = 1000 + i * 10
    await seedProducto(T, {
      alegraId: id(i),
      costo: "100",
      brand: i % 3 === 0 ? "acme" : "otra",
      rawPrice: [
        { idPriceList: "1", price: p },
        { idPriceList: "2", price: p - 100 },
        { idPriceList: "5", price: p - 200 },
      ],
    })
    // Pares de mdp en los impares, con su espejo (otros precios).
    if (i % 2 === 1) {
      await db().execute(sql`
        INSERT INTO catalog_stock_sucursal (tenant_id, sucursal, alegra_id, item_id_cuenta, stock, origen)
        VALUES (${T}, 'mdp', ${id(i)}, ${"m" + i}, ${i % 4}, 'sync')`)
      await db().execute(sql`
        INSERT INTO catalog_alegra_precios_cuenta (tenant_id, cuenta_id, item_id, tipo, estado, precios, leido_at)
        VALUES (${T}, ${M}::uuid, ${"m" + i}, 'simple', 'active',
                ${JSON.stringify([{ idPriceList: "1", price: 3000 - i }, { idPriceList: "2", price: 2500 - i }, { idPriceList: "5", price: 2000 - i }])}::jsonb, now())`)
    }
  }
  // Fila sólo-MDP.
  await seedProducto(T, { alegraId: "mdp:77", costo: "100", rawPrice: [{ idPriceList: "1", price: 5555 }] })
  await db().execute(sql`UPDATE catalog_products SET cuenta_id = ${M}::uuid, alegra_id_cuenta = '77' WHERE tenant_id = ${T} AND alegra_id = 'mdp:77'`)
  await db().execute(sql`
    INSERT INTO catalog_alegra_precios_cuenta (tenant_id, cuenta_id, item_id, tipo, estado, precios, leido_at)
    VALUES (${T}, ${M}::uuid, '77', 'simple', 'active', '[{"idPriceList":"1","price":3333}]'::jsonb, now())`)

  // Un modelo cuyas variantes caen en lotes distintos (P009 padre; P010..P016 variantes): el
  // representante se decide mirando el grupo entero aunque el lote traiga sólo una parte.
  await db().execute(sql`UPDATE catalog_products SET tipo = 'padre' WHERE tenant_id = ${T} AND alegra_id = 'P009'`)
  await db().execute(sql`
    UPDATE catalog_products SET tipo = 'variante', padre_alegra_id = 'P009'
    WHERE tenant_id = ${T} AND alegra_id IN ('P010','P011','P012','P013','P014','P015','P016')`)
  await recalcularGrupos(T)

  // Campaña vigente por marca.
  const c = await seedCampania(T, { inicio: new Date(Date.now() - 3_600_000), fin: new Date(Date.now() + 86_400_000) })
  await seedRegla(T, c, { tipo: "marca", marca: "acme", pct: 10 })

  await aplicar(T, null, "config")
})

// n-ésimo alegra_id del tenant en el orden de la base: el mismo que recorre el cursor.
async function enesimoId(n: number): Promise<string> {
  const [f] = await filas(sql`SELECT alegra_id FROM catalog_products WHERE tenant_id = ${T} ORDER BY alegra_id OFFSET ${n - 1} LIMIT 1`)
  return f.alegra_id as string
}

afterAll(async () => {
  await truncateAll()
})

describe("guardar un vínculo", () => {
  it("responde rápido: guarda el vínculo y su historial, marca la sombra pendiente y no la materializa", async () => {
    // Volumen mayor para que una materialización completa se note.
    await db().execute(sql`
      INSERT INTO catalog_products (tenant_id, alegra_id, code, name, status, costo, costo_aplicado, raw)
      SELECT ${T}, 'X' || g, 'X' || g, 'Producto X' || g, 'active', 100, 100, '{"price":[{"idPriceList":"1","price":1000}]}'::jsonb
      FROM generate_series(1, 3000) g`)
    await db().execute(sql`SELECT aplicar_precios_alegra(${T})`)
    const antes = await foto()
    const listas = [{ alegraId: "1", name: "Lista 1", type: null, status: "active" }, { alegraId: "7", name: "Lista 7", type: null, status: "active" }] as AlegraPriceList[]
    const deps = {
      leerListas: async () => ({ porCuenta: { principal: listas, mdp: listas }, cuentasFallidas: [] }),
      tenant: async () => ({ id: T, alegraEmail: "igz@cliente.example", alegraToken: "tok", alegraMock: false }) as TenantConfig,
    }
    const t0 = performance.now()
    await guardarVinculo(T, { id: "u1", name: "Ana", email: "ana@cliente.example" }, { listaId: transf, cuentaId: P, alegraPriceListId: "7" }, deps)
    const ms = performance.now() - t0
    expect(ms).toBeLessThan(1500)
    // El vínculo y su historial, sí; la sombra, intacta y pendiente.
    const [v] = await filas(sql`SELECT alegra_price_list_id FROM lista_precio_fuente_alegra WHERE tenant_id = ${T} AND cuenta_id = ${P}::uuid AND lista_id = ${transf}::uuid`)
    expect(v.alegra_price_list_id).toBe("7")
    expect(await foto()).toEqual(antes)
    expect(await estado(P)).toMatchObject({ sombra_pendiente: true, sombra_cursor: null })
    expect((await estado(M)).sombra_pendiente).toBe(false)
    expect(avisarShopMock).not.toHaveBeenCalled()
    const [e] = await estadoSombra(T, P)
    expect(e).toMatchObject({ pendiente: true, procesados: 0, total: N + 3001 })
  }, 30_000)
})

describe("recálculo por tramos", () => {
  it("de a pocos productos da la misma sombra que una corrida entera (campañas, representantes, fuera de cuenta)", async () => {
    await db().execute(sql`SELECT aplicar_precios_alegra(${T})`)
    const entera = await foto()
    expect(entera.length).toBe(2 * (N + 1))
    expect(entera.some((f) => f.campanias_online !== null)).toBe(true)
    expect(entera.some((f) => f.en_cuenta === false)).toBe(true)

    await db().execute(sql`DELETE FROM catalog_precios_web_alegra WHERE tenant_id = ${T}`)
    await db().execute(sql`SELECT marcar_sombra_pendiente(${T})`)
    const lotesP = await porTramos(P, 4)
    const lotesM = await porTramos(M, 7)
    expect(lotesP).toBeGreaterThan(5)
    expect(lotesM).toBeGreaterThan(3)
    expect(await foto()).toEqual(entera)
    expect(await estado(P)).toMatchObject({ sombra_pendiente: false, sombra_cursor: null })
    expect(await estado(M)).toMatchObject({ sombra_pendiente: false, sombra_cursor: null })
  })

  it("con la sombra ya escrita y precios nuevos, por tramos también converge a la corrida entera; borra huérfanos", async () => {
    await db().execute(sql`SELECT aplicar_precios_alegra(${T})`)
    await db().execute(sql`UPDATE catalog_products SET raw = '{"price":[{"idPriceList":"1","price":4321}]}'::jsonb WHERE tenant_id = ${T} AND alegra_id IN ('P002','P013')`)
    await db().execute(sql`DELETE FROM catalog_products WHERE tenant_id = ${T} AND alegra_id = 'P041'`)
    await db().execute(sql`SELECT marcar_sombra_pendiente(${T})`)
    await porTramos(P, 5)
    await porTramos(M, 5)
    const tramos = await foto()
    expect(tramos.some((f) => f.alegra_id === "P041")).toBe(false)
    await db().execute(sql`SELECT aplicar_precios_alegra(${T})`)
    expect(tramos).toEqual(await foto())
  })

  it("avanzarSombra con presupuesto chico avanza y deja el cursor; el siguiente tramo retoma y completa", async () => {
    await db().execute(sql`SELECT marcar_sombra_pendiente(${T})`)
    const r1 = await avanzarLote(T, P, 10)
    expect(r1).toMatchObject({ pendiente: true, procesados: 10, total: N + 1 })
    // El cursor es el 10.º alegra_id en el orden de la collation de la base (varía entre bases).
    expect((await estado(P)).sombra_cursor).toBe(await enesimoId(10))
    const [e] = await estadoSombra(T, P)
    expect(e).toMatchObject({ pendiente: true, procesados: 10 })
    const r = await avanzarSombra(T, { lote: 10, presupuestoMs: 60_000 })
    expect(r.continuar).toBe(false)
    expect(r.cuentas.every((c) => !c.pendiente)).toBe(true)
  })

  it("un recálculo completo de la configuración deja la sombra pendiente sin recorrerla", async () => {
    await db().execute(sql`SELECT aplicar_precios_alegra(${T})`)
    const antes = await foto()
    await aplicar(T, null, "config")
    expect(await foto()).toEqual(antes)
    expect((await estado(P)).sombra_pendiente).toBe(true)
    expect((await estado(M)).sombra_pendiente).toBe(true)
  })
})

describe("lock y timeouts", () => {
  it("entre lotes el lock se suelta: un recálculo de costo espera a lo sumo un lote", async () => {
    assertLocalTestDb(TEST_DATABASE_URL)
    await db().execute(sql`SELECT marcar_sombra_pendiente(${T})`)
    const a = postgres(TEST_DATABASE_URL, { max: 1, onnotice: () => {} })
    const b = postgres(TEST_DATABASE_URL, { max: 1, onnotice: () => {} })
    const LOTE_MS = 700
    try {
      let enLote: () => void = () => {}
      const enLoteP = new Promise<void>((r) => (enLote = r))
      // Un lote "lento": tiene el lock y tarda LOTE_MS en confirmar.
      const lote = a.begin(async (tx) => {
        await tx`SELECT * FROM avanzar_sombra_precios_alegra(${T}, ${P}::uuid, 5)`
        enLote()
        await tx`SELECT pg_sleep(${LOTE_MS / 1000})`
      })
      await enLoteP
      const t0 = performance.now()
      await b.begin(async (tx) => {
        await tx`SET LOCAL lock_timeout = '5s'`
        await tx`SELECT * FROM aplicar_precios_online(${T}, ARRAY['P001']::text[], 'costo')`
      })
      const espera = performance.now() - t0
      await lote
      // Esperó al lote en curso (no corrió en paralelo) y nada más: no a la cuenta entera.
      expect(espera).toBeGreaterThan(LOTE_MS * 0.5)
      expect(espera).toBeLessThan(LOTE_MS + 1500)
      expect(await estado(P)).toMatchObject({ sombra_pendiente: true, sombra_cursor: await enesimoId(5) })
    } finally {
      await a.end()
      await b.end()
    }
  })

  it("statement_timeout corta la sentencia (esTimeout) y no queda puesto en la conexión", async () => {
    const err = await conTimeouts(db(), (tx) => tx.execute(sql`SELECT pg_sleep(2)`), { statementMs: 100, lockMs: 1000 }).then(
      () => null,
      (e: unknown) => e,
    )
    expect(err).not.toBeNull()
    expect(esTimeout(err)).toBe(true)
    const [s] = await filas(sql`SELECT current_setting('statement_timeout') AS v`)
    expect(s.v).toBe("0")
  })

  it("con el lock tomado por otro, el tramo corta por lock_timeout sin error y la sombra sigue pendiente", async () => {
    assertLocalTestDb(TEST_DATABASE_URL)
    await db().execute(sql`SELECT marcar_sombra_pendiente(${T})`)
    const a = postgres(TEST_DATABASE_URL, { max: 1, onnotice: () => {} })
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    try {
      let liberar: () => void = () => {}
      const liberarP = new Promise<void>((r) => (liberar = r))
      let tomado: () => void = () => {}
      const tomadoP = new Promise<void>((r) => (tomado = r))
      const tenedor = a.begin(async (tx) => {
        await tx`SELECT pg_advisory_xact_lock(hashtext(${"precios_online:" + T}))`
        tomado()
        await liberarP
      })
      await tomadoP
      const t0 = performance.now()
      const r = await avanzarSombra(T, { timeouts: { statementMs: 5_000, lockMs: 150 }, presupuestoMs: 10_000 })
      expect(performance.now() - t0).toBeLessThan(2_000)
      expect(r.continuar).toBe(true)
      expect((await estado(P)).sombra_pendiente).toBe(true)
      liberar()
      await tenedor
    } finally {
      warn.mockRestore()
      await a.end()
    }
  })
})
