import { sql } from "drizzle-orm"
import { getDb, type Db } from "@/db"
import { avisarShop } from "./aviso-shop"
import { idsSql, type Tx } from "./precios-online-repo"

// Precios web desde Alegra por cuenta, "en sombra" (change `precios-desde-listas-alegra`, E2,
// migraciones 0112 y 0114). El trabajo vive en SQL; acá se lo dispara y se lo acota:
//
//  - Por ids (pocos: webhook de un ítem, lotes de la sync): `aplicarPreciosAlegra`, en el acto.
//  - Toda una cuenta (cambio de vínculos, cierre de la sync de la cuenta, `aplicar_precios_online`
//    del tenant entero): NUNCA de una vez. Se marca la sombra pendiente (`marcarSombraPendiente`)
//    y se recalcula POR TRAMOS (`avanzarSombra`): un lote de ids por transacción corta, con el
//    lock `precios_online:<tenant>` tomado sólo durante ese lote, así los recálculos de costo de
//    los webhooks pasan entre lotes. La continúan el panel de Listas (que muestra «Preparando
//    precios de Alegra… N de M»), «Traer precios de Alegra ahora», el cierre de la sync y la sync
//    diaria (runner de GitHub Actions).
//  - Red de seguridad: toda llamada corre con `statement_timeout` y `lock_timeout` locales, para
//    que ningún backend vuelva a quedar minutos con el lock tomado (incidente del 2026-12-03).
//
// La sombra de una cuenta está completa y vigente sólo con `sombra_pendiente = false`: el informe
// de comparación y la activación lo exigen. El aviso al Shop sólo hace falta si la cuenta ya vende
// con estos precios (modo `alegra`).

type Ejecutor = Db | Tx

/** Ids por lote del recálculo por tramos. Con el volumen de central-led (~28 000 productos) un lote tarda ~0,3 s. */
export const LOTE_SOMBRA = 1000
/** Tope de cada sentencia de la sombra: un lote normal tarda menos de 1 s. */
export const STATEMENT_TIMEOUT_SOMBRA_MS = 60_000
/** Espera máxima del lock de precios del tenant antes de rendirse (se reintenta en el próximo tramo). */
export const LOCK_TIMEOUT_SOMBRA_MS = 10_000
/** Presupuesto de un tramo pedido desde el navegador (la ruta tiene maxDuration 60). */
export const PRESUPUESTO_SOMBRA_MS = 20_000
/** Tramo corto al cerrar la sync de una cuenta; el resto lo sigue el panel, el botón o la sync diaria. */
export const PRESUPUESTO_SOMBRA_CIERRE_MS = 15_000

export interface Timeouts {
  statementMs: number
  lockMs: number
}

const TIMEOUTS: Timeouts = { statementMs: STATEMENT_TIMEOUT_SOMBRA_MS, lockMs: LOCK_TIMEOUT_SOMBRA_MS }

type Fila = Record<string, unknown>
const filas = async (ej: Ejecutor, q: ReturnType<typeof sql>): Promise<Fila[]> => [...((await ej.execute(q)) as unknown as Fila[])]

/** Una Tx de drizzle también tiene `.transaction` (savepoints): se la distingue por `rollback`. */
function esTx(ej: Ejecutor): ej is Tx {
  return typeof (ej as Tx).rollback === "function"
}

/**
 * Corre `fn` con `statement_timeout` y `lock_timeout` locales. Con `Db` abre su propia transacción
 * corta; con una `Tx` del llamador los fija sólo mientras dura `fn` y después deja los valores
 * previos (si `fn` falla, la transacción queda abortada y el llamador la descarta).
 */
export async function conTimeouts<T>(ej: Ejecutor, fn: (tx: Tx) => Promise<T>, t: Timeouts = TIMEOUTS): Promise<T> {
  const fijar = (tx: Tx, st: string, lt: string) =>
    tx.execute(sql`SELECT set_config('statement_timeout', ${st}, true), set_config('lock_timeout', ${lt}, true)`)
  const correr = async (tx: Tx) => {
    const [previo] = await filas(tx, sql`SELECT current_setting('statement_timeout') AS st, current_setting('lock_timeout') AS lt`)
    await fijar(tx, `${Math.round(t.statementMs)}ms`, `${Math.round(t.lockMs)}ms`)
    const r = await fn(tx)
    await fijar(tx, String(previo.st), String(previo.lt))
    return r
  }
  return esTx(ej) ? correr(ej) : ej.transaction((tx) => correr(tx))
}

/** El error es de un timeout (sentencia o lock): el tramo se corta y se reintenta después. */
export function esTimeout(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } } | null
  const code = e?.code ?? e?.cause?.code
  return code === "57014" || code === "55P03"
}

/** Materializa la sombra de esos ids (pocos). `cuentaId` null = todas las cuentas configuradas. */
export async function aplicarPreciosAlegra(tenantId: string, ids: string[], cuentaId: string | null, ej: Ejecutor = getDb()): Promise<number> {
  if (ids.length === 0) return 0
  const cuenta = cuentaId === null ? sql`NULL::uuid` : sql`${cuentaId}::uuid`
  return conTimeouts(ej, async (tx) => {
    const [r] = await filas(tx, sql`SELECT aplicar_precios_alegra(${tenantId}, ${idsSql(ids)}, ${cuenta}) AS n`)
    return Number(r?.n ?? 0)
  })
}

/** Deja la sombra de la cuenta (o de todas las configuradas) para recalcular entera, por tramos. No calcula nada. */
export async function marcarSombraPendiente(tenantId: string, cuentaId: string | null, ej: Ejecutor = getDb()): Promise<void> {
  const cuenta = cuentaId === null ? sql`NULL::uuid` : sql`${cuentaId}::uuid`
  await conTimeouts(ej, (tx) => tx.execute(sql`SELECT marcar_sombra_pendiente(${tenantId}, ${cuenta})`))
}

/** Modo de la cuenta: `calculo` si no tiene fila (o la cuenta no es del tenant). */
export async function modoDeCuenta(tenantId: string, cuentaId: string, ej: Ejecutor = getDb()): Promise<"calculo" | "alegra"> {
  const f = await filas(ej, sql`SELECT modo FROM precios_fuente_cuenta WHERE tenant_id = ${tenantId} AND cuenta_id = ${cuentaId}::uuid`)
  return f[0]?.modo === "alegra" ? "alegra" : "calculo"
}

export interface EstadoSombra {
  cuentaId: string
  modo: "calculo" | "alegra"
  /** true = falta recalcular: la sombra no está completa y vigente. */
  pendiente: boolean
  /** Productos ya recalculados en la pasada en curso (= total si está completa). */
  procesados: number
  total: number
  /** Fin de la última pasada completa (ISO) o null. */
  completaAt: string | null
  /** Configuración incompleta con la cuenta en `alegra`: no avanza hasta completarla. */
  alerta: string | null
}

/** Estado de la sombra de las cuentas configuradas del tenant (o de una). */
export async function estadoSombra(tenantId: string, cuentaId: string | null = null, ej: Ejecutor = getDb()): Promise<EstadoSombra[]> {
  const deCuenta = cuentaId === null ? sql`true` : sql`f.cuenta_id = ${cuentaId}::uuid`
  const rows = await filas(
    ej,
    sql`WITH total AS (SELECT count(*)::int AS n FROM catalog_products WHERE tenant_id = ${tenantId})
        SELECT f.cuenta_id, f.modo, f.sombra_pendiente, f.sombra_completa_at, f.alerta, total.n AS total,
               CASE WHEN NOT f.sombra_pendiente THEN total.n
                    WHEN f.sombra_cursor IS NULL THEN 0
                    ELSE (SELECT count(*)::int FROM catalog_products p WHERE p.tenant_id = f.tenant_id AND p.alegra_id <= f.sombra_cursor)
               END AS procesados
        FROM precios_fuente_cuenta f
        JOIN alegra_cuentas a ON a.tenant_id = f.tenant_id AND a.id = f.cuenta_id
        CROSS JOIN total
        WHERE f.tenant_id = ${tenantId} AND (a.principal OR a.activa) AND ${deCuenta}
        ORDER BY a.principal DESC, a.slug`,
  )
  return rows.map((r) => ({
    cuentaId: String(r.cuenta_id),
    modo: r.modo === "alegra" ? "alegra" : "calculo",
    pendiente: r.sombra_pendiente === true,
    procesados: Number(r.procesados ?? 0),
    total: Number(r.total ?? 0),
    completaAt: r.sombra_completa_at ? new Date(r.sombra_completa_at as string).toISOString() : null,
    alerta: r.alerta ? String(r.alerta) : null,
  }))
}

export interface ResultadoLote {
  pendiente: boolean
  procesados: number
  total: number
  alerta: string | null
}

/** UN lote del recálculo por tramos, en su propia transacción corta (lock sólo durante el lote). */
export async function avanzarLote(tenantId: string, cuentaId: string, lote = LOTE_SOMBRA, t: Timeouts = TIMEOUTS): Promise<ResultadoLote> {
  return conTimeouts(
    getDb(),
    async (tx) => {
      const [r] = await filas(tx, sql`SELECT * FROM avanzar_sombra_precios_alegra(${tenantId}, ${cuentaId}::uuid, ${lote}::int)`)
      return {
        pendiente: r?.pendiente === true,
        procesados: Number(r?.procesados ?? 0),
        total: Number(r?.total ?? 0),
        alerta: r?.alerta ? String(r.alerta) : null,
      }
    },
    t,
  )
}

export interface ResultadoAvance {
  /** Queda trabajo que un próximo tramo puede hacer (sin contar las cuentas trabadas por configuración). */
  continuar: boolean
  cuentas: EstadoSombra[]
  /** Cuentas en `alegra` que quedaron completas en este tramo y cuyo Shop se avisó. */
  avisadas: string[]
}

export interface OpcionesAvance {
  cuentaId?: string | null
  /** Tiempo máximo del tramo; Infinity = hasta terminar (runner de la sync diaria). */
  presupuestoMs?: number
  lote?: number
  timeouts?: Timeouts
  avisar?: (tenantId: string) => Promise<unknown>
}

/**
 * Recalcula por tramos la sombra pendiente de las cuentas del tenant (o de una): lote por lote,
 * cada uno en su transacción corta, hasta terminar o agotar el presupuesto. Un timeout (lock o
 * sentencia) corta el tramo sin error: el próximo retoma desde el cursor. Si una cuenta en modo
 * `alegra` queda completa, avisa al Shop.
 */
export async function avanzarSombra(tenantId: string, opts: OpcionesAvance = {}): Promise<ResultadoAvance> {
  const deadline = Date.now() + (opts.presupuestoMs ?? PRESUPUESTO_SOMBRA_MS)
  const avisadas: string[] = []
  let cortado = false
  const pendientes = (await estadoSombra(tenantId, opts.cuentaId ?? null)).filter((c) => c.pendiente)
  for (const c of pendientes) {
    while (!cortado) {
      if (Date.now() >= deadline) {
        cortado = true
        break
      }
      let r: ResultadoLote
      try {
        r = await avanzarLote(tenantId, c.cuentaId, opts.lote ?? LOTE_SOMBRA, opts.timeouts ?? TIMEOUTS)
      } catch (err) {
        if (!esTimeout(err)) throw err
        console.warn(`[precios-alegra] tenant=${tenantId} cuenta=${c.cuentaId} tramo de la sombra cortado por timeout`)
        cortado = true
        break
      }
      // Trabada por configuración (cuenta en `alegra` sin todos los vínculos): no avanza.
      if (r.pendiente && r.alerta) break
      if (!r.pendiente) {
        if (c.modo === "alegra") {
          try {
            await (opts.avisar ?? avisarShop)(tenantId)
            avisadas.push(c.cuentaId)
          } catch (err) {
            console.warn(`[precios-alegra] tenant=${tenantId} aviso al Shop falló: ${err instanceof Error ? err.name : "error"}`)
          }
        }
        break
      }
    }
  }
  const cuentas = await estadoSombra(tenantId, opts.cuentaId ?? null)
  return { continuar: cuentas.some((c) => c.pendiente && !c.alerta), cuentas, avisadas }
}

/**
 * Productos del catálogo que usan un ítem de una cuenta secundaria: su fila propia (`<slug>:<id>`)
 * o los pares de stock de las sucursales de esa cuenta.
 */
export async function productosDeItemDeCuenta(tenantId: string, cuentaId: string, itemIdEnCuenta: string): Promise<string[]> {
  const rows = await filas(
    getDb(),
    sql`
    SELECT p.alegra_id
    FROM catalog_products p
    WHERE p.tenant_id = ${tenantId} AND p.cuenta_id = ${cuentaId}::uuid
      AND coalesce(p.alegra_id_cuenta, substr(p.alegra_id, strpos(p.alegra_id, ':') + 1)) = ${itemIdEnCuenta}
    UNION
    SELECT css.alegra_id
    FROM catalog_stock_sucursal css
    JOIN sucursales s ON s.tenant_id = css.tenant_id AND s.slug = css.sucursal
    WHERE css.tenant_id = ${tenantId} AND s.cuenta_alegra_id = ${cuentaId}::uuid AND css.item_id_cuenta = ${itemIdEnCuenta}
  `,
  )
  return rows.map((f) => String(f.alegra_id)).sort()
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
 * Cierre de la sync de una cuenta: marca su sombra pendiente y avanza un tramo corto (nunca la
 * cuenta entera de una vez). Best-effort, como `recalcularTrasSync`. Devuelve el modo de la cuenta
 * (o null si falló).
 */
export async function aplicarPreciosAlegraDeCuenta(
  tenantId: string,
  cuentaId: string,
  origen: string,
  presupuestoMs: number = PRESUPUESTO_SOMBRA_CIERRE_MS,
): Promise<"calculo" | "alegra" | null> {
  try {
    await marcarSombraPendiente(tenantId, cuentaId)
    await avanzarSombra(tenantId, { cuentaId, presupuestoMs })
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
