import { sql } from "drizzle-orm"
import { getDb, type Db } from "@/db"
import { avisarShop } from "./aviso-shop"
import { idsSql, type Tx } from "./precios-online-repo"

// Precios web desde Alegra por cuenta, "en sombra" (change `precios-desde-listas-alegra`, E2,
// migración 0112). El trabajo vive en SQL (`aplicar_precios_alegra`); acá sólo se lo dispara desde
// los escritores que la función de cálculo no cubre:
//  - el espejo de precios de una cuenta SECUNDARIA (sync completa de la cuenta y webhook de un
//    ítem): ese espejo no pasa por `aplicar_precios_online`;
//  - un cambio de vínculos (lista web × cuenta): toda la cuenta.
// El aviso al Shop sólo hace falta si la cuenta ya vende con estos precios (modo `alegra`): en
// `calculo` la sombra no se muestra.

type Ejecutor = Db | Tx

/** Materializa la sombra. `ids` null = todo el tenant; `cuentaId` null = todas las cuentas configuradas. */
export async function aplicarPreciosAlegra(
  tenantId: string,
  ids: string[] | null,
  cuentaId: string | null,
  ej: Ejecutor = getDb(),
): Promise<number> {
  if (ids !== null && ids.length === 0) return 0
  const cuenta = cuentaId === null ? sql`NULL::uuid` : sql`${cuentaId}::uuid`
  const [r] = (await ej.execute(sql`SELECT aplicar_precios_alegra(${tenantId}, ${idsSql(ids)}, ${cuenta}) AS n`)) as unknown as { n: number }[]
  return Number(r?.n ?? 0)
}

/** Modo de la cuenta: `calculo` si no tiene fila (o la cuenta no es del tenant). */
export async function modoDeCuenta(tenantId: string, cuentaId: string, ej: Ejecutor = getDb()): Promise<"calculo" | "alegra"> {
  const filas = (await ej.execute(sql`
    SELECT modo FROM precios_fuente_cuenta WHERE tenant_id = ${tenantId} AND cuenta_id = ${cuentaId}::uuid
  `)) as unknown as { modo: string }[]
  return filas[0]?.modo === "alegra" ? "alegra" : "calculo"
}

/**
 * Productos del catálogo que usan un ítem de una cuenta secundaria: su fila propia (`<slug>:<id>`)
 * o los pares de stock de las sucursales de esa cuenta.
 */
export async function productosDeItemDeCuenta(tenantId: string, cuentaId: string, itemIdEnCuenta: string): Promise<string[]> {
  const filas = (await getDb().execute(sql`
    SELECT p.alegra_id
    FROM catalog_products p
    WHERE p.tenant_id = ${tenantId} AND p.cuenta_id = ${cuentaId}::uuid
      AND coalesce(p.alegra_id_cuenta, substr(p.alegra_id, strpos(p.alegra_id, ':') + 1)) = ${itemIdEnCuenta}
    UNION
    SELECT css.alegra_id
    FROM catalog_stock_sucursal css
    JOIN sucursales s ON s.tenant_id = css.tenant_id AND s.slug = css.sucursal
    WHERE css.tenant_id = ${tenantId} AND s.cuenta_alegra_id = ${cuentaId}::uuid AND css.item_id_cuenta = ${itemIdEnCuenta}
  `)) as unknown as { alegra_id: string }[]
  return filas.map((f) => f.alegra_id).sort()
}

/**
 * Tras refrescar el espejo de UN ítem (webhook): re-materializa los productos que lo usan en esa
 * cuenta. Best-effort: un error se registra y no tumba el refresco del stock (la sync diaria lo
 * recupera). Devuelve los ids tocados.
 */
export async function aplicarPreciosAlegraTrasItem(tenantId: string, cuentaId: string, itemIdEnCuenta: string, origen: string): Promise<string[]> {
  try {
    const ids = await productosDeItemDeCuenta(tenantId, cuentaId, itemIdEnCuenta)
    if (ids.length > 0) await aplicarPreciosAlegra(tenantId, ids, cuentaId)
    return ids
  } catch (err) {
    console.warn(`[precios-alegra] tenant=${tenantId} origen=${origen} la sombra falló: ${err instanceof Error ? err.message : "error"}`)
    return []
  }
}

/**
 * Re-materializa una cuenta entera (cierre de la sync de la cuenta). Best-effort, como
 * `recalcularTrasSync`. Devuelve el modo de la cuenta (o null si falló).
 */
export async function aplicarPreciosAlegraDeCuenta(tenantId: string, cuentaId: string, origen: string): Promise<"calculo" | "alegra" | null> {
  try {
    await aplicarPreciosAlegra(tenantId, null, cuentaId)
    return await modoDeCuenta(tenantId, cuentaId)
  } catch (err) {
    console.warn(`[precios-alegra] tenant=${tenantId} origen=${origen} la sombra falló: ${err instanceof Error ? err.message : "error"}`)
    return null
  }
}

/** Aviso al Shop sólo si la cuenta vende con los precios de Alegra. Nunca tira. */
export async function avisarShopSiAlegra(tenantId: string, modo: "calculo" | "alegra" | null, origen: string): Promise<boolean> {
  if (modo !== "alegra") return false
  try {
    await avisarShop(tenantId)
    return true
  } catch (err) {
    console.warn(`[precios-alegra] tenant=${tenantId} origen=${origen} aviso al Shop falló: ${err instanceof Error ? err.name : "error"}`)
    return false
  }
}
