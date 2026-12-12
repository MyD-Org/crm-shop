import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import postgres from "postgres"
import { TEST_DATABASE_URL, assertLocalTestDb } from "./db-url"
import { guardarStockSoloPropio } from "@/lib/precios-fuente-repo"
import { leerTiendasFuente } from "@/lib/precios-fuente-tiendas"
import { PreciosOnlineError } from "@/lib/precios-online-repo"

/**
 * Migración 0117 (change `tiendas-separadas`, S1): interruptor `stock_solo_propio` por tienda en
 * `precios_fuente_cuenta` y vista `tiendas_shop` para el Shop. `shop_app` lee la vista (la principal
 * aparece aunque no tenga fila, en false; las secundarias inactivas no) y la tabla sigue cerrada
 * (42501). `guardarStockSoloPropio` hace upsert en la principal, sólo actualiza secundarias ya
 * configuradas y rechaza cuentas ajenas. Mismo patrón que precios-fuente-0112-grants. Datos inventados.
 */

const MIGRACION_0117 = fileURLToPath(new URL("../../drizzle/0117_tiendas_stock_solo_propio.sql", import.meta.url))
const T = "tenant-tiendas-0117"
const OTRO = "tenant-tiendas-0117-otro"

function bloqueDeGrants(): string {
  const partes = readFileSync(MIGRACION_0117, "utf8").split("--> statement-breakpoint")
  const bloque = partes[partes.length - 1]
  if (!/DO \$\$/.test(bloque)) throw new Error("0117: no encontré el bloque DO $$ de los GRANTs")
  return bloque
}

let sql: postgres.Sql
let rolCreadoAca = false
let P: string
let M: string
let INACTIVA: string
let AJENA: string

type Resultado = { ok: true; filas: Record<string, unknown>[] } | { ok: false; code: string }

async function comoShopApp(stmt: string): Promise<Resultado> {
  let resultado: Resultado | null = null
  const ROLLBACK = new Error("rollback")
  try {
    await sql.begin(async (tx) => {
      await tx.unsafe("SET LOCAL ROLE shop_app")
      try {
        resultado = { ok: true, filas: [...(await tx.unsafe(stmt))] }
      } catch (e) {
        resultado = { ok: false, code: (e as { code?: string }).code ?? "?" }
      }
      throw ROLLBACK
    })
  } catch (e) {
    if (e !== ROLLBACK) throw e
  }
  if (!resultado) throw new Error("comoShopApp: sin resultado")
  return resultado
}

const vista = async () => {
  const r = await comoShopApp(`SELECT cuenta, stock_solo_propio FROM public.tiendas_shop WHERE tenant_id = '${T}' ORDER BY cuenta`)
  if (!r.ok) throw new Error(`shop_app no pudo leer la vista: ${r.code}`)
  return r.filas.map((f) => [f.cuenta, f.stock_solo_propio])
}

async function limpiar() {
  for (const t of [T, OTRO]) {
    await sql`DELETE FROM precios_fuente_cuenta WHERE tenant_id = ${t}`
    await sql`DELETE FROM sucursales WHERE tenant_id = ${t}`
    await sql`DELETE FROM alegra_cuentas WHERE tenant_id = ${t}`
    await sql`DELETE FROM tenants WHERE id = ${t}`
  }
}

beforeAll(async () => {
  assertLocalTestDb(TEST_DATABASE_URL)
  sql = postgres(TEST_DATABASE_URL, { max: 1, onnotice: () => {} })
  const existe = await sql`SELECT 1 FROM pg_roles WHERE rolname = 'shop_app'`
  if (existe.length === 0) {
    await sql.unsafe("CREATE ROLE shop_app NOLOGIN")
    rolCreadoAca = true
  }
  await sql.unsafe(bloqueDeGrants())
})

beforeEach(async () => {
  await limpiar()
  for (const t of [T, OTRO]) {
    await sql`INSERT INTO tenants (id, name, logo_path, resend_from) VALUES (${t}, ${t}, '/logos/test.svg', 'no-responder@plataforma.example')`
  }
  ;[{ id: P }] = await sql`INSERT INTO alegra_cuentas (tenant_id, slug, nombre, principal) VALUES (${T}, 'igz', 'Iguazú', true) RETURNING id`
  ;[{ id: M }] = await sql`INSERT INTO alegra_cuentas (tenant_id, slug, nombre) VALUES (${T}, 'mdp', 'Mar del Plata') RETURNING id`
  ;[{ id: INACTIVA }] = await sql`INSERT INTO alegra_cuentas (tenant_id, slug, nombre, activa) VALUES (${T}, 'vieja', 'Vieja', false) RETURNING id`
  ;[{ id: AJENA }] = await sql`INSERT INTO alegra_cuentas (tenant_id, slug, nombre, principal) VALUES (${OTRO}, 'igz', 'Otra', true) RETURNING id`
  // mdp ya es tienda configurada; la principal no tiene fila (equivale a `calculo`, false).
  await sql`INSERT INTO precios_fuente_cuenta (tenant_id, cuenta_id) VALUES (${T}, ${M}::uuid)`
  await sql`INSERT INTO sucursales (tenant_id, slug, nombre, orden, cuenta_alegra_id) VALUES
    (${T}, 'igz', 'Iguazú', 0, ${P}::uuid), (${T}, 'mdp-centro', 'MDP Centro', 2, ${M}::uuid),
    (${T}, 'mdp', 'Mar del Plata', 1, ${M}::uuid), (${T}, 'suelta', 'Sin cuenta', 3, NULL)`
})

afterAll(async () => {
  if (!sql) return
  await limpiar()
  if (rolCreadoAca) {
    await sql.unsafe("DROP OWNED BY shop_app")
    await sql.unsafe("DROP ROLE shop_app")
  }
  await sql.end()
})

describe("migración 0117: vista tiendas_shop para shop_app (DB real)", () => {
  it("shop_app lee la vista: principal sin fila en false, secundaria activa, sin la inactiva", async () => {
    expect(await vista()).toEqual([
      ["mdp", false],
      ["principal", false],
    ])
  })

  it("refleja el interruptor de cada tienda", async () => {
    await sql`UPDATE precios_fuente_cuenta SET stock_solo_propio = true WHERE tenant_id = ${T} AND cuenta_id = ${M}::uuid`
    expect(await vista()).toEqual([
      ["mdp", true],
      ["principal", false],
    ])
  })

  it("expone sólo tenant, cuenta y el booleano", async () => {
    const cols = await sql`
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'tiendas_shop' ORDER BY ordinal_position`
    expect(cols.map((c) => c.column_name)).toEqual(["tenant_id", "cuenta", "stock_solo_propio"])
  })

  it("shop_app sigue sin poder leer precios_fuente_cuenta (42501)", async () => {
    expect(await comoShopApp("SELECT * FROM public.precios_fuente_cuenta LIMIT 1")).toEqual({ ok: false, code: "42501" })
  })

  it("la vista es de sólo lectura para shop_app", async () => {
    const r = await comoShopApp("UPDATE public.tiendas_shop SET stock_solo_propio = true")
    expect(r.ok).toBe(false)
    expect(["42501", "55000"]).toContain((r as { code: string }).code)
  })

  it("el bloque de GRANTs es idempotente", async () => {
    await expect(sql.unsafe(bloqueDeGrants())).resolves.toBeDefined()
  })
})

describe("guardarStockSoloPropio y leerTiendasFuente", () => {
  it("principal sin fila: la crea en `calculo` con el interruptor y la auditoría", async () => {
    const r = await guardarStockSoloPropio(T, P, true, "ana@cliente.example")
    expect(r).toMatchObject({ cuentaId: P, stockSoloPropio: true, cambiadoPor: "ana@cliente.example" })
    expect(r.cambiadoAt).not.toBeNull()
    const [fila] = await sql`SELECT modo, stock_solo_propio FROM precios_fuente_cuenta WHERE tenant_id = ${T} AND cuenta_id = ${P}::uuid`
    expect(fila).toEqual({ modo: "calculo", stock_solo_propio: true })
    expect(await vista()).toEqual([
      ["mdp", false],
      ["principal", true],
    ])
  })

  it("secundaria configurada: sólo cambia el interruptor (no toca el modo)", async () => {
    await sql`UPDATE precios_fuente_cuenta SET modo = 'alegra' WHERE tenant_id = ${T} AND cuenta_id = ${M}::uuid`
    await guardarStockSoloPropio(T, M, true, "ana@cliente.example")
    await guardarStockSoloPropio(T, M, false, "beto@cliente.example")
    const [fila] = await sql`
      SELECT modo, stock_solo_propio, stock_solo_propio_cambiado_por FROM precios_fuente_cuenta WHERE tenant_id = ${T} AND cuenta_id = ${M}::uuid`
    expect(fila).toEqual({ modo: "alegra", stock_solo_propio: false, stock_solo_propio_cambiado_por: "beto@cliente.example" })
  })

  it("secundaria activa sin fila (no es tienda) → 404 y no crea la fila", async () => {
    await sql`DELETE FROM precios_fuente_cuenta WHERE tenant_id = ${T} AND cuenta_id = ${M}::uuid`
    await expect(guardarStockSoloPropio(T, M, true, "ana@cliente.example")).rejects.toMatchObject({ status: 404, code: "tienda_no_existe" })
    const filas = await sql`SELECT 1 FROM precios_fuente_cuenta WHERE tenant_id = ${T} AND cuenta_id = ${M}::uuid`
    expect(filas).toHaveLength(0)
  })

  it.each([
    ["de otro tenant", () => AJENA],
    ["inactiva", () => INACTIVA],
  ])("cuenta %s → 404", async (_, cuenta) => {
    const p = guardarStockSoloPropio(T, cuenta(), true, "ana@cliente.example")
    await expect(p).rejects.toBeInstanceOf(PreciosOnlineError)
    await expect(p).rejects.toMatchObject({ status: 404 })
  })

  it("leerTiendasFuente mapea el interruptor y las sucursales propias (por orden y slug)", async () => {
    await guardarStockSoloPropio(T, M, true, "ana@cliente.example")
    const tiendas = await leerTiendasFuente(T, undefined, null)
    expect(tiendas.map((t) => [t.cuenta, t.stockSoloPropio, t.sucursalesPropias])).toEqual([
      ["principal", false, ["igz"]],
      ["mdp", true, ["mdp", "mdp-centro"]],
    ])
  })
})
