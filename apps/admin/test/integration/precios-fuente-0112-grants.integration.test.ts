import { describe, it, expect, beforeAll, afterAll } from "vitest"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import postgres from "postgres"
import { TEST_DATABASE_URL, assertLocalTestDb } from "./db-url"

/**
 * Migración 0112 (change `precios-desde-listas-alegra`, E2): `shop_app` lee las dos vistas por
 * cuenta (`catalog_products_shop_cuenta`, `catalog_products_shop_privados_cuenta`) y NADA de las 4
 * tablas de la 0111 (modo, vínculos, espejo y sombra): 42501. Las vistas son de sólo lectura y el
 * bloque de GRANTs es idempotente. Mismo patrón que catalog-products-shop-grants. Datos inventados.
 */

const MIGRACION_0112 = fileURLToPath(new URL("../../drizzle/0112_precios_fuente_alegra_vistas.sql", import.meta.url))
const TABLAS = ["precios_fuente_cuenta", "lista_precio_fuente_alegra", "catalog_alegra_precios_cuenta", "catalog_precios_web_alegra"]
const T = "tenant-grants-0112"

function bloqueDeGrants(): string {
  const partes = readFileSync(MIGRACION_0112, "utf8").split("--> statement-breakpoint")
  const bloque = partes[partes.length - 1]
  if (!/DO \$\$/.test(bloque)) throw new Error("0112: no encontré el bloque DO $$ de los GRANTs")
  return bloque
}

let sql: postgres.Sql
let rolCreadoAca = false

type Resultado = { ok: true; filas: number } | { ok: false; code: string }

async function comoShopApp(stmt: string): Promise<Resultado> {
  let resultado: Resultado | null = null
  const ROLLBACK = new Error("rollback")
  try {
    await sql.begin(async (tx) => {
      await tx.unsafe("SET LOCAL ROLE shop_app")
      try {
        const filas = await tx.unsafe(stmt)
        resultado = { ok: true, filas: filas.count ?? filas.length }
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

const SIN_PERMISO = { ok: false, code: "42501" }

async function limpiar() {
  await sql`DELETE FROM catalog_products WHERE tenant_id = ${T}`
  await sql`DELETE FROM tenants WHERE id = ${T}`
}

describe("migración 0112: lo que shop_app lee de los precios por cuenta (DB real)", () => {
  beforeAll(async () => {
    assertLocalTestDb(TEST_DATABASE_URL)
    sql = postgres(TEST_DATABASE_URL, { max: 1, onnotice: () => {} })
    const existe = await sql`SELECT 1 FROM pg_roles WHERE rolname = 'shop_app'`
    if (existe.length === 0) {
      // Sin el rol el bloque condicional no concede nada y no falla (como al migrar crm_test).
      await sql.unsafe(bloqueDeGrants())
      await sql.unsafe("CREATE ROLE shop_app NOLOGIN")
      rolCreadoAca = true
    }
    await sql.unsafe(bloqueDeGrants())
    await limpiar()
    await sql`INSERT INTO tenants (id, name, logo_path, resend_from) VALUES (${T}, ${T}, '/logos/test.svg', 'no-responder@plataforma.example')`
    await sql`
      INSERT INTO catalog_products (tenant_id, alegra_id, name, status, precios_online_privados)
      VALUES (${T}, '1', 'Ítem', 'active', '[{"idPriceList":"7b0c4c0e-1c1f-4c3e-9f55-1f6f4a8f2e01","name":"Privada","price":10}]'::jsonb)`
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

  it("shop_app lee las dos vistas por cuenta", async () => {
    expect(await comoShopApp(`SELECT * FROM public.catalog_products_shop_cuenta WHERE tenant_id = '${T}' AND cuenta = 'principal'`)).toEqual({ ok: true, filas: 1 })
    expect(await comoShopApp(`SELECT * FROM public.catalog_products_shop_privados_cuenta WHERE tenant_id = '${T}' AND cuenta = 'principal'`)).toEqual({
      ok: true,
      filas: 1,
    })
  })

  it.each(TABLAS)("shop_app sigue sin poder leer %s (42501)", async (tabla) => {
    expect(await comoShopApp(`SELECT * FROM public.${tabla} LIMIT 1`)).toEqual(SIN_PERMISO)
  })

  it.each([
    "UPDATE public.catalog_products_shop_cuenta SET stock = 0",
    "DELETE FROM public.catalog_products_shop_cuenta",
    "DELETE FROM public.catalog_products_shop_privados_cuenta",
  ])("las vistas son de sólo lectura: %s -> rechazado", async (stmt) => {
    // Con UNION la vista no es actualizable (55000) y, además, shop_app no tiene permiso (42501).
    const r = await comoShopApp(stmt)
    expect(r.ok).toBe(false)
    expect(["42501", "55000"]).toContain((r as { code: string }).code)
  })

  it("shop_app no puede ejecutar la materialización", async () => {
    // EXECUTE es público por defecto en funciones nuevas, pero escribe tablas que shop_app no puede tocar.
    expect(await comoShopApp(`SELECT aplicar_precios_alegra('${T}')`)).toEqual(SIN_PERMISO)
  })

  it.each([
    `SELECT marcar_sombra_pendiente('${T}')`,
    `SELECT * FROM avanzar_sombra_precios_alegra('${T}', '00000000-0000-4000-8000-000000000001'::uuid, 10)`,
    `SELECT aplicar_precios_alegra_ids('${T}', ARRAY['1']::text[], NULL::uuid)`,
  ])("shop_app tampoco puede correr la sombra por tramos (0114): %s", async (stmt) => {
    expect(await comoShopApp(stmt)).toEqual(SIN_PERMISO)
  })

  it("la vista por cuenta no expone costo ni datos de la fuente", async () => {
    const cols = await sql`
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name IN ('catalog_products_shop_cuenta', 'catalog_products_shop_privados_cuenta')
        AND (column_name LIKE 'costo%' OR column_name IN ('modo', 'item_id_cuenta', 'motivo', 'alerta', 'cuenta_id'))`
    expect(cols).toHaveLength(0)
  })

  it("el bloque de GRANTs es idempotente", async () => {
    await expect(sql.unsafe(bloqueDeGrants())).resolves.toBeDefined()
  })
})
