import { describe, it, expect, beforeAll, afterAll } from "vitest"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import postgres from "postgres"
import { TEST_DATABASE_URL, assertLocalTestDb } from "./db-url"

/**
 * Migración 0111 (change `precios-desde-listas-alegra`, E1): las 4 tablas nuevas son sólo del CRM
 * (`shop_app` recibe 42501 y ninguna vista las expone), sus FK compuestas atan cada fila a su
 * tenant y cuenta, los CHECK de modo/estado/motivo, y la migración se puede volver a aplicar sobre
 * una base que ya la tiene (o que trae migraciones de otras ramas, como la 0110). Datos inventados.
 */

const MIGRACION_0111 = fileURLToPath(new URL("../../drizzle/0111_precios_fuente_alegra.sql", import.meta.url))
const TABLAS = ["precios_fuente_cuenta", "lista_precio_fuente_alegra", "catalog_alegra_precios_cuenta", "catalog_precios_web_alegra"]

let sql: postgres.Sql
let rolCreadoAca = false

type Resultado = { ok: true; filas: unknown[] } | { ok: false; code: string }

/** Corre `stmt` como `shop_app` en una transacción que SIEMPRE se revierte. */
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

const SIN_PERMISO = { ok: false, code: "42501" }
const TA = "tenant-fuente-a"
const TB = "tenant-fuente-b"
let cuentaA: string
let cuentaB: string
let listaA: string
let listaB: string

async function limpiar() {
  for (const t of TABLAS.slice().reverse()) await sql.unsafe(`DELETE FROM ${t} WHERE tenant_id IN ('${TA}', '${TB}')`)
  await sql`DELETE FROM listas_precio_online WHERE tenant_id IN (${TA}, ${TB})`
  await sql`DELETE FROM alegra_cuentas WHERE tenant_id IN (${TA}, ${TB})`
  await sql`DELETE FROM precios_online_cambios WHERE tenant_id IN (${TA}, ${TB})`
  await sql`DELETE FROM tenants WHERE id IN (${TA}, ${TB})`
}

describe("migración 0111: precios por cuenta desde Alegra (DB real)", () => {
  beforeAll(async () => {
    assertLocalTestDb(TEST_DATABASE_URL)
    sql = postgres(TEST_DATABASE_URL, { max: 1, onnotice: () => {} })
    const existe = await sql`SELECT 1 FROM pg_roles WHERE rolname = 'shop_app'`
    if (existe.length === 0) {
      await sql.unsafe("CREATE ROLE shop_app NOLOGIN")
      rolCreadoAca = true
    }
    await limpiar()
    for (const t of [TA, TB]) {
      await sql`INSERT INTO tenants (id, name, logo_path, resend_from) VALUES (${t}, ${t}, '/logos/test.svg', 'no-responder@plataforma.example')`
    }
    ;[{ id: cuentaA }] = await sql`INSERT INTO alegra_cuentas (tenant_id, slug, nombre) VALUES (${TA}, 'mdp', 'Sucursal A') RETURNING id`
    ;[{ id: cuentaB }] = await sql`INSERT INTO alegra_cuentas (tenant_id, slug, nombre) VALUES (${TB}, 'mdp', 'Sucursal B') RETURNING id`
    ;[{ id: listaA }] = await sql`INSERT INTO listas_precio_online (tenant_id, nombre, coeficiente) VALUES (${TA}, 'General', 1.5) RETURNING id`
    ;[{ id: listaB }] = await sql`INSERT INTO listas_precio_online (tenant_id, nombre, coeficiente) VALUES (${TB}, 'General', 1.5) RETURNING id`
    await sql`INSERT INTO precios_fuente_cuenta (tenant_id, cuenta_id) VALUES (${TA}, ${cuentaA})`
    await sql`
      INSERT INTO lista_precio_fuente_alegra (tenant_id, lista_id, cuenta_id, alegra_price_list_id, alegra_price_list_nombre, updated_por)
      VALUES (${TA}, ${listaA}, ${cuentaA}, '9', 'General MDP', 'ana@cliente.example')`
    await sql`
      INSERT INTO catalog_alegra_precios_cuenta (tenant_id, cuenta_id, item_id, estado, precios, leido_at)
      VALUES (${TA}, ${cuentaA}, '10', 'active', ${sql.json([{ idPriceList: "9", price: 160 }])}, now())`
    await sql`INSERT INTO catalog_precios_web_alegra (tenant_id, cuenta_id, alegra_id, en_cuenta) VALUES (${TA}, ${cuentaA}, '1', true)`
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

  it.each(TABLAS)("shop_app no puede leer ni escribir %s", async (tabla) => {
    expect(await comoShopApp(`SELECT * FROM public.${tabla} LIMIT 1`)).toEqual(SIN_PERMISO)
    expect(await comoShopApp(`UPDATE public.${tabla} SET tenant_id = tenant_id`)).toEqual(SIN_PERMISO)
    expect(await comoShopApp(`DELETE FROM public.${tabla}`)).toEqual(SIN_PERMISO)
  })

  it("ninguna vista del esquema public expone las tablas nuevas, salvo las por cuenta de la 0112 y tiendas_shop (0117)", async () => {
    // 0112: `catalog_products_shop_cuenta` y `..._privados_cuenta` leen el modo y la sombra para
    // elegir qué precio mostrar; no exponen vínculos ni el espejo (columnas fijas, test aparte).
    // 0117: `tiendas_shop` expone sólo cuenta -> stock_solo_propio (columnas fijas en
    // tiendas-shop-0117.integration.test.ts).
    const POR_CUENTA = ["catalog_products_shop_cuenta", "catalog_products_shop_privados_cuenta"]
    const PERMITIDAS: Record<string, string[]> = {
      precios_fuente_cuenta: [...POR_CUENTA, "tiendas_shop"],
      catalog_precios_web_alegra: POR_CUENTA,
    }
    for (const t of TABLAS) {
      const vistas = await sql`SELECT viewname FROM pg_views WHERE schemaname = 'public' AND definition ILIKE ${"%" + t + "%"} ORDER BY viewname`
      expect(vistas.map((v) => v.viewname), t).toEqual(PERMITIDAS[t] ?? [])
    }
  })

  it("las FK compuestas atan cada fila al tenant de su cuenta y de su lista", async () => {
    await expect(sql`INSERT INTO precios_fuente_cuenta (tenant_id, cuenta_id) VALUES (${TA}, ${cuentaB})`).rejects.toMatchObject({ code: "23503" })
    await expect(
      sql`INSERT INTO catalog_alegra_precios_cuenta (tenant_id, cuenta_id, item_id, estado, leido_at) VALUES (${TA}, ${cuentaB}, '1', 'active', now())`,
    ).rejects.toMatchObject({ code: "23503" })
    // Lista de otro tenant.
    await expect(
      sql`INSERT INTO lista_precio_fuente_alegra (tenant_id, lista_id, cuenta_id, alegra_price_list_id, alegra_price_list_nombre, updated_por)
          VALUES (${TA}, ${listaB}, ${cuentaA}, '9', 'x', 'x')`,
    ).rejects.toMatchObject({ code: "23503" })
    // Vínculo o sombra de una cuenta sin fila de fuente.
    await expect(sql`INSERT INTO catalog_precios_web_alegra (tenant_id, cuenta_id, alegra_id, en_cuenta) VALUES (${TB}, ${cuentaB}, '1', true)`).rejects.toMatchObject({
      code: "23503",
    })
  })

  it("CHECK de modo, estado y motivo; modo por defecto calculo", async () => {
    const [f] = await sql`SELECT modo, sitio_origen, alerta FROM precios_fuente_cuenta WHERE tenant_id = ${TA}`
    expect(f).toEqual({ modo: "calculo", sitio_origen: null, alerta: null })
    await expect(sql`UPDATE precios_fuente_cuenta SET modo = 'otro' WHERE tenant_id = ${TA}`).rejects.toMatchObject({ code: "23514" })
    await expect(sql`UPDATE catalog_alegra_precios_cuenta SET estado = 'borrado' WHERE tenant_id = ${TA}`).rejects.toMatchObject({ code: "23514" })
    await expect(sql`UPDATE catalog_precios_web_alegra SET motivo = 'otro' WHERE tenant_id = ${TA}`).rejects.toMatchObject({ code: "23514" })
    await sql`UPDATE catalog_precios_web_alegra SET motivo = 'fuera_de_cuenta' WHERE tenant_id = ${TA}`
  })

  it("borrar la lista web borra sus vínculos", async () => {
    const [{ id }] = await sql`INSERT INTO listas_precio_online (tenant_id, nombre, coeficiente) VALUES (${TA}, 'Temporal', 1.2) RETURNING id`
    await sql`
      INSERT INTO lista_precio_fuente_alegra (tenant_id, lista_id, cuenta_id, alegra_price_list_id, alegra_price_list_nombre, updated_por)
      VALUES (${TA}, ${id}, ${cuentaA}, '9', 'General MDP', 'x')`
    await sql`DELETE FROM listas_precio_online WHERE id = ${id}`
    expect(await sql`SELECT 1 FROM lista_precio_fuente_alegra WHERE lista_id = ${id}`).toHaveLength(0)
  })

  it("se puede volver a aplicar sobre una base que ya la tiene, sin perder datos", async () => {
    const stmts = readFileSync(MIGRACION_0111, "utf8").split("--> statement-breakpoint")
    await sql.begin(async (tx) => {
      for (const s of stmts) await tx.unsafe(s)
    })
    expect(await sql`SELECT 1 FROM lista_precio_fuente_alegra WHERE tenant_id = ${TA}`).toHaveLength(1)
    expect(await sql`SELECT 1 FROM catalog_alegra_precios_cuenta WHERE tenant_id = ${TA}`).toHaveLength(1)
  })
})
