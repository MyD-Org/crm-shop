import { afterAll, beforeEach, describe, expect, it } from "vitest"
import { sql } from "drizzle-orm"
import postgres from "postgres"
import { getDb } from "@/db"
import { recalcularGrupos } from "@/lib/catalogo-variantes-repo"
import { crearSucursal } from "@/lib/sucursales-repo"
import { TEST_DATABASE_URL, assertLocalTestDb } from "./db-url"
import { seedTenant, truncateAll } from "./helpers"
import { aplicar as aplicarCalculo, seedCampania, seedLista, seedProducto, seedRegla } from "./precios-online-helpers"

// Desde 0114 un recálculo completo (ids NULL) sólo deja la sombra pendiente; acá se completa en el
// acto (la ruta completa en SQL, la misma que recorren los tramos) para probar la sombra resultante.
async function aplicar(tenantId: string, ids: string[] | null, modo: "config" | "costo") {
  const r = await aplicarCalculo(tenantId, ids, modo)
  if (ids === null) await getDb().execute(sql`SELECT aplicar_precios_alegra(${tenantId})`)
  return r
}

// Precios web desde Alegra por cuenta, en sombra (0112, change `precios-desde-listas-alegra`, E2)
// contra Postgres real: `precios_desde_alegra`, `aplicar_precios_alegra`, campañas y representantes
// por cuenta, y las vistas `catalog_products_shop_cuenta` / `..._privados_cuenta`.
//
// Fixture: dos cuentas (principal y mdp) con LOS MISMOS ids de lista de Alegra ("1", "2", "5") y
// precios distintos por cuenta, para que tomar un valor de la otra cuenta se note. Datos inventados.

const T = "tenant-sombra"
const U = "tenant-sin-cuentas"

const db = () => getDb()
type Fila = Record<string, unknown>
const filas = async (q: ReturnType<typeof sql>): Promise<Fila[]> => [...(await db().execute(q))] as Fila[]

let P: string // cuenta principal
let M: string // cuenta mdp
let tarjeta: string // lista de referencia
let transf: string
let privada: string
let corridaOk: Date

const PRECIOS_IGZ = [
  { idPriceList: "1", name: "Lista 1", price: 1000 },
  { idPriceList: "2", name: "Lista 2", price: 900 },
  { idPriceList: "5", name: "Lista 5", price: 800 },
  { idPriceList: "9", name: "Sin vínculo", price: 1 },
]

async function aplicarSombra(ids: string[] | null = null, cuenta: string | null = null): Promise<number> {
  const idsSql = ids ? sql.raw(`ARRAY[${ids.map((i) => `'${i}'`).join(",")}]::text[]`) : sql`NULL::text[]`
  const cuentaSql = cuenta ? sql`${cuenta}::uuid` : sql`NULL::uuid`
  const [r] = await filas(sql`SELECT aplicar_precios_alegra(${T}, ${idsSql}, ${cuentaSql}) AS n`)
  return Number(r.n)
}

async function sombra(cuenta: string, alegraId: string) {
  const [f] = await filas(sql`SELECT * FROM catalog_precios_web_alegra WHERE tenant_id = ${T} AND cuenta_id = ${cuenta}::uuid AND alegra_id = ${alegraId}`)
  return f as
    | {
        en_cuenta: boolean
        item_id_cuenta: string | null
        motivo: string | null
        precios_online: { idPriceList: string; price: number; main?: boolean; name: string }[]
        precios_online_privados: { idPriceList: string; price: number }[]
        precio_online_ref: string | null
        campanias_online: { pct: number; precios: { idPriceList: string; price: number }[] }[] | null
        es_representante: boolean
      }
    | undefined
}

const precio = (xs: { idPriceList: string; price: number }[], lista: string) => {
  const x = xs.find((e) => e.idPriceList === lista)
  return x === undefined ? undefined : Number(x.price)
}

async function vincular(cuenta: string, lista: string, idAlegra: string) {
  await db().execute(sql`
    INSERT INTO lista_precio_fuente_alegra (tenant_id, lista_id, cuenta_id, alegra_price_list_id, alegra_price_list_nombre, updated_por)
    VALUES (${T}, ${lista}::uuid, ${cuenta}::uuid, ${idAlegra}, ${"Lista " + idAlegra}, 'ana@cliente.example')
    ON CONFLICT (tenant_id, lista_id, cuenta_id) DO UPDATE SET alegra_price_list_id = excluded.alegra_price_list_id`)
}

async function par(sucursal: string, alegraId: string, item: string) {
  await db().execute(sql`
    INSERT INTO catalog_stock_sucursal (tenant_id, sucursal, alegra_id, item_id_cuenta, stock, origen)
    VALUES (${T}, ${sucursal}, ${alegraId}, ${item}, 3, 'sync')`)
}

async function espejo(item: string, precios: { idPriceList: string; price: number | string }[], o: { estado?: string; leidoAt?: Date } = {}) {
  await db().execute(sql`
    INSERT INTO catalog_alegra_precios_cuenta (tenant_id, cuenta_id, item_id, tipo, estado, precios, leido_at)
    VALUES (${T}, ${M}::uuid, ${item}, 'simple', ${o.estado ?? "active"}, ${JSON.stringify(precios)}::jsonb,
            ${(o.leidoAt ?? corridaOk).toISOString()}::timestamptz)`)
}

async function modo(cuenta: string, m: "calculo" | "alegra") {
  await db().execute(sql`UPDATE precios_fuente_cuenta SET modo = ${m} WHERE tenant_id = ${T} AND cuenta_id = ${cuenta}::uuid`)
}

beforeEach(async () => {
  await truncateAll()
  await db().execute(
    sql`truncate table catalog_products, catalog_sync_log, catalog_overlay, catalog_stock_sucursal, alegra_cuentas, campanias restart identity cascade`,
  )
  await seedTenant(T)
  await seedTenant(U)
  ;[{ id: P }] = (await filas(sql`INSERT INTO alegra_cuentas (tenant_id, slug, nombre, principal) VALUES (${T}, 'principal', 'Iguazú', true) RETURNING id`)) as { id: string }[]
  ;[{ id: M }] = (await filas(sql`INSERT INTO alegra_cuentas (tenant_id, slug, nombre) VALUES (${T}, 'mdp', 'Mar del Plata') RETURNING id`)) as { id: string }[]
  await crearSucursal(T, { slug: "igz", nombre: "Iguazú" })
  await crearSucursal(T, { slug: "mdp", nombre: "Mar del Plata" })
  await crearSucursal(T, { slug: "mdp2", nombre: "Mar del Plata Centro" })
  await db().execute(sql`UPDATE sucursales SET cuenta_alegra_id = ${P}::uuid WHERE tenant_id = ${T} AND slug = 'igz'`)
  await db().execute(sql`UPDATE sucursales SET cuenta_alegra_id = ${M}::uuid WHERE tenant_id = ${T} AND slug IN ('mdp', 'mdp2')`)

  tarjeta = await seedLista(T, "Tarjeta", "1.6", { esReferencia: true, orden: 0 })
  transf = await seedLista(T, "Transferencia", "1.3", { orden: 1 })
  privada = await seedLista(T, "Instaladores", "1.2", { orden: 2, privada: true })
  for (const c of [P, M]) {
    await db().execute(sql`INSERT INTO precios_fuente_cuenta (tenant_id, cuenta_id) VALUES (${T}, ${c}::uuid)`)
    await vincular(c, tarjeta, "1")
    await vincular(c, transf, "2")
    await vincular(c, privada, "5")
  }

  // Última corrida completa OK de mdp.
  corridaOk = new Date(Date.now() - 3_600_000)
  await db().execute(sql`
    INSERT INTO catalog_sync_log (tenant_id, cuenta_id, trigger, status, started_at, finished_at)
    VALUES (${T}, ${M}::uuid, 'cron', 'ok', ${corridaOk.toISOString()}::timestamptz, now())`)

  // Productos de la principal (costo 100: el cálculo da 160 / 130 / 120).
  for (const id of ["A1", "A2", "A3", "A4", "A5"]) await seedProducto(T, { alegraId: id, costo: "100", brand: "acme", rawPrice: PRECIOS_IGZ })
  await seedProducto(T, { alegraId: "A6", costo: "100", rawPrice: [{ idPriceList: "2", price: 900 }] })
  await seedProducto(T, { alegraId: "A7", costo: "100", rawPrice: [{ idPriceList: "1", price: "1500.5" }, { idPriceList: "2", price: -3 }] })
  // Fila sólo-MDP: su precios_alegra trae precios MDP con ids reescritos a la principal.
  await seedProducto(T, { alegraId: "mdp:77", costo: "100", rawPrice: [{ idPriceList: "1", price: 5555 }] })
  await db().execute(sql`UPDATE catalog_products SET cuenta_id = ${M}::uuid, alegra_id_cuenta = '77' WHERE tenant_id = ${T} AND alegra_id = 'mdp:77'`)

  // Pares y espejo de mdp (mismos ids de lista, otros precios).
  await par("mdp", "A1", "m1")
  await espejo("m1", [{ idPriceList: "1", price: 2000 }, { idPriceList: "2", price: 1800 }, { idPriceList: "5", price: 1600 }])
  await espejo("77", [{ idPriceList: "1", price: 3000 }, { idPriceList: "2", price: 0 }])
  await par("mdp", "A3", "m3")
  await par("mdp2", "A3", "m3b")
  await espejo("m3", [{ idPriceList: "1", price: 2100 }])
  await espejo("m3b", [{ idPriceList: "1", price: 2200 }])
  await par("mdp", "A4", "m4")
  await espejo("m4", [{ idPriceList: "1", price: 2400 }], { estado: "inactive" })
  await par("mdp", "A5", "m5")
  await espejo("m5", [{ idPriceList: "1", price: 2500 }], { leidoAt: new Date(corridaOk.getTime() - 86_400_000) })

  // Tenant sin cuentas de Alegra (como Avantec): sólo la principal implícita.
  await seedProducto(U, { alegraId: "U1", costo: "50" })
})

afterAll(async () => {
  await truncateAll()
})

describe("aplicar_precios_alegra: regla de precio por cuenta", () => {
  it("principal: precios de precios_alegra de sus filas, lista vinculada, neto al centavo; privadas sin main", async () => {
    await aplicarSombra()
    const a1 = await sombra(P, "A1")
    expect(a1).toMatchObject({ en_cuenta: true, item_id_cuenta: "A1", motivo: "ok", precio_online_ref: "1000.00" })
    expect(a1!.precios_online).toEqual([
      { idPriceList: tarjeta, name: "Tarjeta", price: 1000, main: true },
      { idPriceList: transf, name: "Transferencia", price: 900, main: false },
    ])
    expect(a1!.precios_online_privados).toEqual([{ idPriceList: privada, name: "Instaladores", price: 800 }])
    // El id "9" (sin vínculo) no entra.
    expect(a1!.precios_online.map((x) => Number(x.price))).not.toContain(1)
  })

  it("principal: una fila `mdp:` queda fuera de cuenta, sin precios (aunque precios_alegra traiga el id de la lista)", async () => {
    await aplicarSombra()
    expect(await sombra(P, "mdp:77")).toMatchObject({ en_cuenta: false, motivo: "fuera_de_cuenta", precios_online: [], precios_online_privados: [], precio_online_ref: null })
  })

  it("sin precio en la referencia => sin precios; precio <= 0 => esa lista no entra; texto numérico vale", async () => {
    await aplicarSombra()
    expect(await sombra(P, "A6")).toMatchObject({ en_cuenta: true, motivo: "sin_referencia", precios_online: [], precios_online_privados: [], precio_online_ref: null })
    const a7 = await sombra(P, "A7")
    expect(a7!.precios_online).toEqual([{ idPriceList: tarjeta, name: "Tarjeta", price: 1500.5, main: true }])
  })

  it("secundaria: par vigente toma el espejo de ESA cuenta; fila propia por su id en la cuenta", async () => {
    await aplicarSombra()
    const a1 = await sombra(M, "A1")
    expect(a1).toMatchObject({ en_cuenta: true, item_id_cuenta: "m1", motivo: "ok", precio_online_ref: "2000.00" })
    expect(precio(a1!.precios_online, tarjeta)).toBe(2000)
    expect(precio(a1!.precios_online, transf)).toBe(1800)
    expect(precio(a1!.precios_online_privados, privada)).toBe(1600)
    const propio = await sombra(M, "mdp:77")
    expect(propio).toMatchObject({ en_cuenta: true, item_id_cuenta: "77", motivo: "ok" })
    // 0 en Transferencia: no entra. Nunca el 5555 de precios_alegra.
    expect(propio!.precios_online).toEqual([{ idPriceList: tarjeta, name: "Tarjeta", price: 3000, main: true }])
  })

  it("secundaria: sin par, par ambiguo, ítem inactivo o no visto en la última corrida completa => fuera de cuenta", async () => {
    await aplicarSombra()
    expect(await sombra(M, "A2")).toMatchObject({ en_cuenta: false, motivo: "fuera_de_cuenta", precios_online: [] })
    expect(await sombra(M, "A3")).toMatchObject({ en_cuenta: false, motivo: "par_ambiguo", item_id_cuenta: null, precios_online: [] })
    expect(await sombra(M, "A4")).toMatchObject({ en_cuenta: false, motivo: "item_inactivo", precios_online: [] })
    expect(await sombra(M, "A5")).toMatchObject({ en_cuenta: false, motivo: "fuera_de_cuenta", precios_online: [] })
  })

  it("secundaria sin ninguna corrida completa OK => nada vigente (falla cerrado)", async () => {
    await db().execute(sql`UPDATE catalog_sync_log SET status = 'parcial' WHERE tenant_id = ${T}`)
    await aplicarSombra()
    expect(await sombra(M, "A1")).toMatchObject({ en_cuenta: false, precios_online: [] })
  })

  it("un par manual se respeta como cualquier par", async () => {
    await db().execute(sql`UPDATE catalog_stock_sucursal SET origen = 'manual' WHERE tenant_id = ${T} AND alegra_id = 'A1'`)
    await aplicarSombra()
    expect(precio((await sombra(M, "A1"))!.precios_online, tarjeta)).toBe(2000)
  })

  it("NUNCA toma valores de la otra cuenta (mismos ids de lista, precios distintos)", async () => {
    await aplicar(T, null, "config")
    const todas = await filas(sql`SELECT cuenta_id, alegra_id, precios_online, precios_online_privados FROM catalog_precios_web_alegra WHERE tenant_id = ${T}`)
    const valores = (cuenta: string) =>
      new Set(
        todas
          .filter((f) => f.cuenta_id === cuenta)
          .flatMap((f) => [...(f.precios_online as { price: number }[]), ...(f.precios_online_privados as { price: number }[])])
          .map((x) => Number(x.price)),
      )
    const igz = valores(P)
    const mdp = valores(M)
    for (const v of mdp) expect(igz.has(v), `valor ${v} de mdp aparece en la principal`).toBe(false)
    for (const v of igz) expect(mdp.has(v), `valor ${v} de la principal aparece en mdp`).toBe(false)
    // Y ninguno es del cálculo (160 / 130 / 120) ni del precios_alegra reescrito (5555).
    for (const v of [...igz, ...mdp]) expect([160, 130, 120, 5555]).not.toContain(v)
  })

  it("una fila por producto del tenant; borra huérfanos; sin fila de fuente no escribe nada", async () => {
    await aplicarSombra()
    const [{ n }] = await filas(sql`SELECT count(*)::int AS n FROM catalog_precios_web_alegra WHERE tenant_id = ${T} AND cuenta_id = ${M}::uuid`)
    const [{ total }] = await filas(sql`SELECT count(*)::int AS total FROM catalog_products WHERE tenant_id = ${T}`)
    expect(n).toBe(total)
    await db().execute(sql`DELETE FROM catalog_products WHERE tenant_id = ${T} AND alegra_id = 'A2'`)
    await aplicarSombra()
    expect(await sombra(P, "A2")).toBeUndefined()
    expect(await sombra(M, "A2")).toBeUndefined()
    // Tenant sin cuentas configuradas: nada.
    await filas(sql`SELECT aplicar_precios_alegra(${U})`)
    expect(await filas(sql`SELECT 1 FROM catalog_precios_web_alegra WHERE tenant_id = ${U}`)).toHaveLength(0)
  })

  it("acotado por ids y por cuenta", async () => {
    await aplicarSombra(["A1"], M)
    expect(await filas(sql`SELECT alegra_id FROM catalog_precios_web_alegra WHERE tenant_id = ${T}`)).toEqual([{ alegra_id: "A1" }])
  })

  it("configuración incompleta en `alegra`: no escribe esa cuenta y deja la alerta; en `calculo` escribe igual", async () => {
    await aplicarSombra()
    await modo(M, "alegra")
    await db().execute(sql`DELETE FROM lista_precio_fuente_alegra WHERE tenant_id = ${T} AND cuenta_id = ${M}::uuid AND lista_id = ${privada}::uuid`)
    await db().execute(sql`UPDATE catalog_alegra_precios_cuenta SET precios = '[{"idPriceList":"1","price":9999}]'::jsonb WHERE tenant_id = ${T} AND item_id = 'm1'`)
    await aplicarSombra()
    expect(precio((await sombra(M, "A1"))!.precios_online, tarjeta)).toBe(2000)
    const [f] = await filas(sql`SELECT alerta, alerta_at FROM precios_fuente_cuenta WHERE tenant_id = ${T} AND cuenta_id = ${M}::uuid`)
    expect(f.alerta).toBe("Falta indicar la lista de Alegra de Mar del Plata para: Instaladores. Los precios de esta tienda no se actualizan hasta completarlo.")
    expect(f.alerta_at).not.toBeNull()
    // La principal sigue escribiéndose.
    expect(precio((await sombra(P, "A1"))!.precios_online, tarjeta)).toBe(1000)

    await modo(M, "calculo")
    await aplicarSombra()
    expect(precio((await sombra(M, "A1"))!.precios_online, tarjeta)).toBe(9999)
    const [g] = await filas(sql`SELECT alerta FROM precios_fuente_cuenta WHERE tenant_id = ${T} AND cuenta_id = ${M}::uuid`)
    expect(g.alerta).toBeNull()
  })

  it("aplicar_precios_online refresca la sombra de los ids tocados", async () => {
    await aplicar(T, null, "config")
    await db().execute(sql`UPDATE catalog_products SET raw = '{"price":[{"idPriceList":"1","price":1234}]}'::jsonb WHERE tenant_id = ${T} AND alegra_id = 'A1'`)
    await aplicar(T, ["A1"], "config")
    expect(precio((await sombra(P, "A1"))!.precios_online, tarjeta)).toBe(1234)
    // El cálculo no cambió.
    const [cp] = await filas(sql`SELECT precio_online_ref FROM catalog_products WHERE tenant_id = ${T} AND alegra_id = 'A1'`)
    expect(cp.precio_online_ref).toBe("160.00")
  })

  it("toma el mismo advisory lock que el cálculo", async () => {
    assertLocalTestDb(TEST_DATABASE_URL)
    const a = postgres(TEST_DATABASE_URL, { max: 1, onnotice: () => {} })
    const b = postgres(TEST_DATABASE_URL, { max: 1, onnotice: () => {} })
    try {
      let liberar: () => void = () => {}
      const espera = new Promise<void>((r) => (liberar = r))
      let tomado: () => void = () => {}
      const tomadoP = new Promise<void>((r) => (tomado = r))
      const tenedor = a.begin(async (tx) => {
        await tx`SELECT pg_advisory_xact_lock(hashtext(${"precios_online:" + T}))`
        tomado()
        await espera
      })
      await tomadoP
      const err = await b
        .begin(async (tx) => {
          await tx`SET LOCAL lock_timeout = '200ms'`
          await tx`SELECT aplicar_precios_alegra(${T})`
        })
        .then(() => null, (e: { code?: string }) => e)
      expect(err?.code).toBe("55P03")
      liberar()
      await tenedor
    } finally {
      await a.end()
      await b.end()
    }
  })
})

describe("campañas por cuenta", () => {
  it("misma regla y fórmula (0109) sobre el precio de cada cuenta; aplicar_campanias_online también refresca la sombra", async () => {
    const ahora = new Date()
    const c = await seedCampania(T, { inicio: new Date(ahora.getTime() - 3_600_000), fin: new Date(ahora.getTime() + 86_400_000) })
    await seedRegla(T, c, { tipo: "producto", alegraId: "A1", pct: 10 })
    await aplicar(T, null, "config")
    const [cp] = await filas(sql`SELECT campanias_online FROM catalog_products WHERE tenant_id = ${T} AND alegra_id = 'A1'`)
    const calc = (cp.campanias_online as { precios: { idPriceList: string; price: number }[] }[])[0]
    expect(precio(calc.precios, tarjeta)).toBe(144)
    const igz = (await sombra(P, "A1"))!.campanias_online![0]
    const mdp = (await sombra(M, "A1"))!.campanias_online![0]
    expect(igz).toMatchObject({ id: c, pct: 10, minimo: null, unidades: null })
    expect(precio(igz.precios, tarjeta)).toBe(900)
    expect(precio(igz.precios, transf)).toBe(810)
    expect(precio(mdp.precios, tarjeta)).toBe(1800)
    expect(precio(mdp.precios, transf)).toBe(1620)
    // Mismas claves que la entrada del cálculo.
    expect(Object.keys(igz).sort()).toEqual(Object.keys(calc).sort())
    // Fuera de cuenta: sin entrada.
    expect((await sombra(M, "A2"))!.campanias_online).toBeNull()

    // Una regla nueva aplicada sólo por aplicar_campanias_online llega a la sombra.
    await seedRegla(T, c, { tipo: "producto", alegraId: "mdp:77", pct: 20 })
    await filas(sql`SELECT aplicar_campanias_online(${T}, NULL::text[])`)
    expect(precio((await sombra(M, "mdp:77"))!.campanias_online![0].precios, tarjeta)).toBe(2400)
    expect((await sombra(P, "mdp:77"))!.campanias_online).toBeNull()
  })
})

describe("representante por cuenta", () => {
  async function modelo() {
    // Padre G con dos variantes: V1 más cara, V2 más barata (en la principal y en el cálculo).
    await seedProducto(T, { alegraId: "G", costo: "100", rawPrice: [] })
    await seedProducto(T, { alegraId: "V1", costo: "100", rawPrice: [{ idPriceList: "1", price: 1000 }] })
    await seedProducto(T, { alegraId: "V2", costo: "50", rawPrice: [{ idPriceList: "1", price: 500 }] })
    await seedProducto(T, { alegraId: "V3", costo: "80", rawPrice: [{ idPriceList: "1", price: 800 }] })
    await db().execute(sql`UPDATE catalog_products SET tipo = 'padre' WHERE tenant_id = ${T} AND alegra_id = 'G'`)
    await db().execute(sql`UPDATE catalog_products SET tipo = 'variante', padre_alegra_id = 'G' WHERE tenant_id = ${T} AND alegra_id IN ('V1', 'V2', 'V3')`)
    // En mdp sólo V1 tiene ítem.
    await par("mdp", "V1", "mv1")
    await espejo("mv1", [{ idPriceList: "1", price: 1900 }])
    await aplicar(T, null, "config")
    await recalcularGrupos(T)
    await aplicarSombra()
  }

  it("oráculo: en la principal (precios con el mismo orden que el cálculo) coincide con catalogo-variantes-repo.ts", async () => {
    await modelo()
    const ts = await filas(sql`SELECT alegra_id, es_representante FROM catalog_products WHERE tenant_id = ${T} AND alegra_id IN ('G','V1','V2','V3') ORDER BY alegra_id`)
    const sq = await filas(sql`SELECT alegra_id, es_representante FROM catalog_precios_web_alegra WHERE tenant_id = ${T} AND cuenta_id = ${P}::uuid AND alegra_id IN ('G','V1','V2','V3') ORDER BY alegra_id`)
    expect(sq).toEqual(ts)
    expect(ts.find((f) => f.es_representante)?.alegra_id).toBe("V2")

    // Con stock 0 en la más barata gana la siguiente con stock, en los dos lados.
    await db().execute(sql`UPDATE catalog_products SET stock = 0 WHERE tenant_id = ${T} AND alegra_id = 'V2'`)
    await recalcularGrupos(T)
    const ts2 = await filas(sql`SELECT alegra_id, es_representante FROM catalog_products WHERE tenant_id = ${T} AND alegra_id IN ('G','V1','V2','V3') ORDER BY alegra_id`)
    const sq2 = await filas(sql`SELECT alegra_id, es_representante FROM catalog_precios_web_alegra WHERE tenant_id = ${T} AND cuenta_id = ${P}::uuid AND alegra_id IN ('G','V1','V2','V3') ORDER BY alegra_id`)
    expect(sq2).toEqual(ts2)
    expect(ts2.find((f) => f.es_representante)?.alegra_id).toBe("V3")
  })

  it("en mdp el representante es la variante con precio en la cuenta (el modelo sigue visible)", async () => {
    await modelo()
    const rep = await filas(sql`SELECT alegra_id FROM catalog_precios_web_alegra WHERE tenant_id = ${T} AND cuenta_id = ${M}::uuid AND alegra_id IN ('G','V1','V2','V3') AND es_representante`)
    expect(rep).toEqual([{ alegra_id: "V1" }])
  })
})

describe("vistas por cuenta", () => {
  const COLS = `tenant_id, alegra_id, stock, precios_alegra, activo, alegra_leido_at, name, description, code, brand,
    category_alegra_id, iva_porcentaje, tipo, grupo_id, etiqueta, es_representante, overlay_alegra_id, campanias_online`

  async function vista(tenant: string, cuenta: string) {
    return filas(sql.raw(`SELECT ${COLS}, en_cuenta FROM catalog_products_shop_cuenta WHERE tenant_id = '${tenant}' AND cuenta = '${cuenta}' ORDER BY alegra_id`))
  }
  async function vieja(tenant: string) {
    return filas(sql.raw(`SELECT ${COLS} FROM catalog_products_shop WHERE tenant_id = '${tenant}' ORDER BY alegra_id`))
  }
  const sinEnCuenta = (xs: Fila[]) =>
    xs.map((f) => {
      const r = { ...f }
      delete r.en_cuenta
      return r
    })

  it("paridad: con todo en `calculo`, la vista filtrada por cada cuenta == catalog_products_shop fila a fila", async () => {
    const ahora = new Date()
    const c = await seedCampania(T, { inicio: new Date(ahora.getTime() - 3_600_000), fin: new Date(ahora.getTime() + 86_400_000) })
    await seedRegla(T, c, { tipo: "marca", marca: "acme", pct: 15 })
    await aplicar(T, null, "config")
    const hoy = await vieja(T)
    expect(hoy.length).toBeGreaterThan(0)
    for (const cuenta of ["principal", "mdp"]) {
      const nueva = await vista(T, cuenta)
      expect(sinEnCuenta(nueva), cuenta).toEqual(hoy)
      expect(nueva.every((f) => f.en_cuenta === true)).toBe(true)
    }
    // Privados: igual que la vista de 0068.
    const priv = await filas(sql`SELECT alegra_id, lista_id, precio FROM catalog_products_shop_privados WHERE tenant_id = ${T} ORDER BY alegra_id, lista_id`)
    expect(priv.length).toBeGreaterThan(0)
    for (const cuenta of ["principal", "mdp"]) {
      expect(
        await filas(sql`SELECT alegra_id, lista_id, precio FROM catalog_products_shop_privados_cuenta WHERE tenant_id = ${T} AND cuenta = ${cuenta} ORDER BY alegra_id, lista_id`),
      ).toEqual(priv)
    }
    // Un tenant sin cuentas de Alegra también tiene su principal implícita.
    await aplicar(U, null, "config")
    expect(sinEnCuenta(await vista(U, "principal"))).toEqual(await vieja(U))
  })

  it("cuenta inexistente o de otro tenant => 0 filas", async () => {
    await aplicar(T, null, "config")
    expect(await vista(T, "no-existe")).toHaveLength(0)
    expect(await vista(U, "mdp")).toHaveLength(0)
    expect(await filas(sql`SELECT 1 FROM catalog_products_shop_privados_cuenta WHERE tenant_id = ${T} AND cuenta = 'no-existe'`)).toHaveLength(0)
  })

  it("una cuenta secundaria inactiva no aparece", async () => {
    await aplicar(T, null, "config")
    await db().execute(sql`UPDATE alegra_cuentas SET activa = false WHERE id = ${M}::uuid`)
    expect(await vista(T, "mdp")).toHaveLength(0)
  })

  it("en `alegra` la cuenta toma la sombra (precio, campañas, representante, en_cuenta) y la otra sigue en el cálculo", async () => {
    await aplicar(T, null, "config")
    await modo(M, "alegra")
    const mdp = await vista(T, "mdp")
    const a1 = mdp.find((f) => f.alegra_id === "A1")!
    expect(a1.en_cuenta).toBe(true)
    expect(precio(a1.precios_alegra as { idPriceList: string; price: number }[], tarjeta)).toBe(2000)
    const a2 = mdp.find((f) => f.alegra_id === "A2")!
    expect(a2).toMatchObject({ en_cuenta: false, precios_alegra: [] })
    // El resto de las columnas son las de hoy.
    const hoy = await vieja(T)
    const viejaA2 = hoy.find((f) => f.alegra_id === "A2")!
    expect({ ...a2, precios_alegra: viejaA2.precios_alegra, en_cuenta: undefined, campanias_online: viejaA2.campanias_online }).toEqual({ ...viejaA2, en_cuenta: undefined })
    // La principal: igual que hoy.
    expect(sinEnCuenta(await vista(T, "principal"))).toEqual(hoy)
    // Privados de mdp: los de la sombra.
    const priv = await filas(sql`SELECT alegra_id, lista_id, precio FROM catalog_products_shop_privados_cuenta WHERE tenant_id = ${T} AND cuenta = 'mdp' ORDER BY alegra_id`)
    expect(priv).toEqual([{ alegra_id: "A1", lista_id: privada, precio: "1600.00" }])

    // Sin fila en la sombra el producto no aparece (nunca cae a otra cuenta).
    await db().execute(sql`DELETE FROM catalog_precios_web_alegra WHERE tenant_id = ${T} AND cuenta_id = ${M}::uuid AND alegra_id = 'A1'`)
    expect((await vista(T, "mdp")).find((f) => f.alegra_id === "A1")).toBeUndefined()
  })

  it("la principal en `alegra` muestra `mdp:` fuera de cuenta", async () => {
    await aplicar(T, null, "config")
    await modo(P, "alegra")
    const f = (await vista(T, "principal")).find((x) => x.alegra_id === "mdp:77")!
    expect(f).toMatchObject({ en_cuenta: false, precios_alegra: [] })
  })
})
