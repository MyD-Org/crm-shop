import { and, eq, inArray, sql } from "drizzle-orm"
import { getDb } from "@/db"
import { catalogCategories, catalogProducts, catalogStockSucursal, catalogSyncLog, sucursales } from "@/db/schema"
import type { TenantConfig } from "./tenants"
import type { TipoItem } from "./variantes-puras"
import type { AlegraProduct } from "./alegra"
import { configParaCuenta, type CuentaCredenciales } from "./sucursales-cuenta"
import {
  estadoSoloSecundaria,
  mapItemSecundario,
  parearPorCodigo,
  type ItemPrincipalPareo,
  type ItemSecundarioMapeado,
} from "./alegra-pareo"
import { upsertProductosSecundaria, type ProductoSecundaria } from "./catalog-products-repo"
import { sincronizarAtributosDeNombre } from "./catalogo-atributos-repo"
import { abrirCorrida, baseDeCorrida, evaluarCorrida, mensajeDeErrorDeCorrida, MSG_SYNC_EN_CURSO } from "./alegra-sync-guarda"
import {
  absorberSoloSecundaria,
  copiarOverlaySiFalta,
  empujarNoVendiblesDeCuenta,
  listasDeLaPrincipal,
} from "./catalogo-union-repo"
import { avisarShop } from "./aviso-shop"
import { inactivarPreciosNoVistos, upsertPreciosCuenta } from "./alegra-precios-cuenta-repo"
import { aplicarPreciosAlegraDeCuenta } from "./precios-alegra-sombra"
import { recalcularGruposTrasSync } from "./catalogo-variantes-repo"
import { completarItems, leerCuenta, type ControlLectura, type CursorCuenta } from "./alegra-sync-cuenta-lectura"

// Sync de una cuenta de Alegra SECUNDARIA (change `sucursales-igz-mdp`, rebanada D, design D3).
// El catálogo de la tienda es la UNIÓN de las cuentas del tenant emparejadas por código:
//  - PAREADOS (código único a ambos lados con la principal ACTIVA): se escribe SOLO el stock, en
//    `catalog_stock_sucursal`. Nombre, precio, foto, estado, todo lo demás lo define la principal.
//  - SOLO-SECUNDARIA (código único acá y sin fila principal ACTIVA): fila propia en
//    `catalog_products` con `alegra_id` sintético `<slug>:<id_en_cuenta>`, más su stock. Si la
//    principal lo tiene INACTIVO (O8, #671) el ítem se "adopta": se muestra sólo mientras esta
//    cuenta tenga stock (> 0) y vuelve a mandar la principal cuando esta lo reactiva (absorción).
//  - Código duplicado o faltante: NO entra (ni catálogo ni stock); se informa en `resumen`.
// No se llama a Alegra con credenciales de otra cuenta: `configParaCuenta` lanza si faltan.

const LOTE = 500

export const MSG_SIN_SUCURSAL = "La cuenta de Alegra no está asignada a ninguna sucursal."
export const MSG_CUENTA_PRINCIPAL = "La cuenta principal se sincroniza con la sincronización del catálogo."
/** Tope de filas de cada lista de "Códigos a revisar" que se guarda en el resumen. */
export const TOPE_LISTA_REVISAR = 200

export interface CuentaSync extends CuentaCredenciales {
  id: string
  nombre: string
}

export interface ItemRevisar {
  alegraId: string
  codigo: string | null
  nombre: string
}

export interface DuplicadoRevisar {
  codigo: string
  /** Ids (en la principal) de las filas activas con ese código, si el duplicado está de ese lado. */
  principal: string[]
  secundaria: ItemRevisar[]
}

/** Detalle de una corrida de una cuenta secundaria; se guarda en `catalog_sync_log.resumen`. */
export interface ResumenSync {
  v: 1
  cuenta: string
  /** Ítems leídos de la cuenta. */
  items: number
  pareados: number
  soloSecundaria: number
  /** Solo-secundaria "adoptados" porque la principal los tiene inactivos (O8). */
  adoptados: number
  /** Ítems principales activos sin código (no se pueden parear): solo el total. */
  sinCodigoPrincipal: number
  duplicados: { total: number; items: DuplicadoRevisar[] }
  sinCodigo: { total: number; items: ItemRevisar[] }
  /** Variantes con código pero sin opción resoluble (no se pueden parear). Ausente en resúmenes viejos. */
  sinOpcion?: { total: number; items: ItemRevisar[] }
  /** Nombres de listas de precio de la cuenta sin equivalente por nombre en la principal (O9). */
  listasSinEquivalente: string[]
  /** Solo-secundaria que quedaron sin ningún precio (no se pueden vender). */
  sinPrecio: number
  categoriasSinEquivalente: number
  /**
   * Pares (automáticos y manuales) cuya alícuota de IVA difiere entre la principal y esta cuenta
   * (change `precios-desde-listas-alegra`, E3: lo lista el informe de comparación). Ausente en
   * resúmenes viejos.
   */
  ivaDistinto?: { total: number; items: ParIvaDistinto[] }
  /**
   * Filas de stock que no se escribieron porque dos ítems de la cuenta competían por el mismo
   * producto (o un ítem por dos productos): ver `separarStockAmbiguo`. Ausente en resúmenes viejos.
   */
  stockAmbiguo?: { total: number; items: StockAmbiguo[] }
}

export interface ParIvaDistinto {
  /** Id del producto en la principal (`catalog_products.alegra_id`). */
  alegraId: string
  /** Id del ítem en esta cuenta. */
  itemIdCuenta: string
  codigo: string | null
  nombre: string
  ivaPrincipal: number | null
  ivaCuenta: number | null
}

const ivaNum = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/** Pares con alícuota distinta (null = sin alícuota). Orden estable por id de la principal. */
export function paresConIvaDistinto(
  pares: { alegraId: string; itemIdCuenta: string }[],
  ivaPrincipal: Map<string, number | string | null>,
  items: Map<string, AlegraProduct>,
): ParIvaDistinto[] {
  const vistos = new Set<string>()
  const out: ParIvaDistinto[] = []
  for (const p of pares) {
    const clave = `${p.alegraId}\u0000${p.itemIdCuenta}`
    if (vistos.has(clave) || !ivaPrincipal.has(p.alegraId)) continue
    vistos.add(clave)
    const item = items.get(p.itemIdCuenta)
    if (!item) continue
    const a = ivaNum(ivaPrincipal.get(p.alegraId))
    const b = ivaNum(item.ivaPorcentaje)
    if (a === b) continue
    out.push({ alegraId: p.alegraId, itemIdCuenta: p.itemIdCuenta, codigo: item.code, nombre: item.name, ivaPrincipal: a, ivaCuenta: b })
  }
  return out.sort((x, y) => (x.alegraId < y.alegraId ? -1 : x.alegraId > y.alegraId ? 1 : x.itemIdCuenta < y.itemIdCuenta ? -1 : 1))
}

export interface SyncCuentaResult {
  ok: boolean
  cuenta: string
  parcial?: boolean
  motivo?: string
  itemsSynced: number
  categoriesSynced: number
  pareados?: number
  soloSecundaria?: number
  duplicados?: number
  sinCodigo?: number
  error?: string
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size))
  return out
}

const cortar = <T>(xs: T[]): T[] => xs.slice(0, TOPE_LISTA_REVISAR)

export interface FilaStock {
  alegraId: string
  itemIdCuenta: string
  stock: number | null
}

/** Filas de stock que no se escribieron porque su clave o su ítem de la cuenta se repetía. */
export interface StockAmbiguo {
  /** `alegra_id` (clave en `catalog_stock_sucursal`) en disputa. */
  alegraId: string
  /** Ítems de esta cuenta que apuntaban a esa clave (o que apuntaban a más de una clave). */
  itemsCuenta: string[]
  /**
   * `repetido`: la clave o el ítem se repetían en lo leído. `par_manual`: el ítem ya está en un par
   * forzado a mano con otro producto.
   */
  motivo: "repetido" | "par_manual"
}

/**
 * Separa las filas que se pueden escribir de las ambiguas. Criterio explícito: si la misma clave
 * (`alegraId`) llega con ítems distintos de la cuenta, o el mismo ítem de la cuenta llega para
 * claves distintas, NO se escribe ninguna de esas filas (no se elige una al azar) y se devuelven
 * para informarlas. Una fila repetida idéntica (misma clave y mismo ítem) se escribe una sola vez.
 * Con esto un mismo INSERT nunca toca dos veces la misma fila (Postgres lo rechaza con "ON CONFLICT
 * DO UPDATE command cannot affect row a second time") ni repite el ítem del único parcial.
 */
export function separarStockAmbiguo(filas: FilaStock[]): { unicas: FilaStock[]; ambiguas: StockAmbiguo[] } {
  const itemsPorClave = new Map<string, Set<string>>()
  const clavesPorItem = new Map<string, Set<string>>()
  for (const f of filas) {
    itemsPorClave.set(f.alegraId, (itemsPorClave.get(f.alegraId) ?? new Set<string>()).add(f.itemIdCuenta))
    clavesPorItem.set(f.itemIdCuenta, (clavesPorItem.get(f.itemIdCuenta) ?? new Set<string>()).add(f.alegraId))
  }
  // Clausura: una clave en disputa arrastra a sus ítems, y cada ítem a sus otras claves.
  const clavesMalas = new Set<string>()
  const pendientes = [...itemsPorClave].filter(([, items]) => items.size > 1).map(([clave]) => clave)
  for (const [, claves] of clavesPorItem) if (claves.size > 1) pendientes.push(...claves)
  while (pendientes.length > 0) {
    const clave = pendientes.pop() as string
    if (clavesMalas.has(clave)) continue
    clavesMalas.add(clave)
    for (const item of itemsPorClave.get(clave) ?? []) for (const otra of clavesPorItem.get(item) ?? []) pendientes.push(otra)
  }
  const unicas: FilaStock[] = []
  const vistas = new Set<string>()
  for (const f of filas) {
    if (clavesMalas.has(f.alegraId) || vistas.has(f.alegraId)) continue
    vistas.add(f.alegraId)
    unicas.push(f)
  }
  const ambiguas = [...clavesMalas]
    .sort()
    .map((alegraId) => ({ alegraId, itemsCuenta: [...(itemsPorClave.get(alegraId) ?? [])].sort(), motivo: "repetido" as const }))
  return { unicas, ambiguas }
}

/**
 * Escribe el stock de la cuenta en cada una de sus sucursales. No pisa pares manuales ni lecturas
 * más frescas. Las filas ambiguas (`separarStockAmbiguo`) no se escriben: se devuelven.
 *
 * El ítem de la cuenta es único por sucursal (`css_sucursal_item_uniq`). Si el pareo de hoy lleva
 * un ítem a OTRO producto (p. ej. en la principal el código pasó de un producto a otro), la fila
 * vieja todavía lo tiene y el INSERT choca con ese único (el ON CONFLICT sólo cubre la clave
 * primaria). Por eso, en la misma transacción, la fila vieja suelta el ítem (`item_id_cuenta` NULL,
 * stock 0, como en la adopción) antes de escribir la nueva. Una fila vieja MANUAL no se toca: ese
 * ítem no se escribe y se informa (`motivo: "par_manual"`).
 */
export async function escribirStock(
  tenantId: string,
  slugs: string[],
  filasEntrada: FilaStock[],
  leidoAt: Date,
  origen: "sync" | "webhook" = "sync",
): Promise<{ ambiguas: StockAmbiguo[] }> {
  const db = getDb()
  const { unicas, ambiguas } = separarStockAmbiguo(filasEntrada)
  if (slugs.length === 0) return { ambiguas }
  const enSucursales = sql.join(slugs.map((s) => sql`${s}`), sql`, `)
  for (const lote of chunk(unicas, LOTE)) {
    await db.transaction(async (tx) => {
      const destinoDe = new Map(lote.map((f) => [f.itemIdCuenta, f.alegraId]))
      const ocupadas = (await tx.execute(sql`
        SELECT alegra_id, item_id_cuenta, origen
        FROM catalog_stock_sucursal
        WHERE tenant_id = ${tenantId}
          AND sucursal IN (${enSucursales})
          AND item_id_cuenta IN (${sql.join(lote.map((f) => sql`${f.itemIdCuenta}`), sql`, `)})
      `)) as unknown as { alegra_id: string; item_id_cuenta: string; origen: string }[]
      const otras = ocupadas.filter((o) => destinoDe.get(o.item_id_cuenta) !== o.alegra_id)
      const conManual = new Set(otras.filter((o) => o.origen === "manual").map((o) => o.item_id_cuenta))
      const soltar = otras.filter((o) => o.origen !== "manual" && !conManual.has(o.item_id_cuenta))
      if (soltar.length > 0) {
        await tx.execute(sql`
          UPDATE catalog_stock_sucursal
          SET item_id_cuenta = NULL, stock = 0, synced_at = now()
          WHERE tenant_id = ${tenantId}
            AND sucursal IN (${enSucursales})
            AND origen <> 'manual'
            AND (alegra_id, item_id_cuenta) IN (${sql.join(soltar.map((o) => sql`(${o.alegra_id}, ${o.item_id_cuenta})`), sql`, `)})
        `)
      }
      for (const item of [...conManual].sort()) ambiguas.push({ alegraId: destinoDe.get(item) as string, itemsCuenta: [item], motivo: "par_manual" })
      const aEscribir = lote.filter((f) => !conManual.has(f.itemIdCuenta))
      if (aEscribir.length === 0) return
      const ahora = new Date()
      await tx
        .insert(catalogStockSucursal)
        .values(
          slugs.flatMap((sucursal) =>
            aEscribir.map((f) => ({
              tenantId,
              sucursal,
              alegraId: f.alegraId,
              itemIdCuenta: f.itemIdCuenta,
              stock: String(f.stock ?? 0),
              origen,
              leidoAt,
              syncedAt: ahora,
            })),
          ),
        )
        .onConflictDoUpdate({
          target: [catalogStockSucursal.tenantId, catalogStockSucursal.sucursal, catalogStockSucursal.alegraId],
          set: {
            itemIdCuenta: sql`excluded.item_id_cuenta`,
            stock: sql`excluded.stock`,
            origen: sql`excluded.origen`,
            leidoAt: sql`excluded.leido_at`,
            syncedAt: sql`excluded.synced_at`,
          },
          setWhere: sql`${catalogStockSucursal.origen} <> 'manual'
            AND coalesce(${catalogStockSucursal.leidoAt}, '-infinity'::timestamptz) <= excluded.leido_at`,
        })
    })
  }
  return { ambiguas }
}

/** Sync de una secundaria en UNA pasada (sin presupuesto): tests y herramientas. */
export async function syncCuentaSecundaria(
  base: TenantConfig,
  cuenta: CuentaSync,
  trigger: "cron" | "manual",
  opts: { aceptarBaja?: boolean } = {},
): Promise<SyncCuentaResult> {
  const t = await syncCuentaSecundariaTramo(base, cuenta, trigger, opts, null, {
    deadline: Number.POSITIVE_INFINITY,
    hayMargenCierre: () => true,
  })
  // Sin presupuesto no puede quedar a medias.
  return t.fin ? t.result : { ok: false, cuenta: cuenta.slug, itemsSynced: 0, categoriesSynced: 0, error: "sync_incompleta" }
}

export type TramoCuenta = { fin: false; cursor: CursorCuenta } | { fin: true; result: SyncCuentaResult }

/** ¿La corrida del cursor sigue abierta? (otra corrida pudo cerrarla por inactividad). */
async function corridaAbierta(logId: string): Promise<boolean> {
  const [row] = await getDb().select({ status: catalogSyncLog.status }).from(catalogSyncLog).where(eq(catalogSyncLog.id, logId))
  return row?.status === "running"
}

/**
 * Un tramo de la sync de una cuenta secundaria (ver `alegra-sync-cuenta-lectura.ts`). Sin cursor
 * abre la corrida; con cursor la retoma (si la corrida ya no está abierta, empieza otra). Lee
 * hasta agotar el presupuesto y, si no terminó o no queda margen para el cierre, devuelve el
 * cursor. Todo lo que pide la cuenta COMPLETA (bajas, cierre del espejo, resumen, `ok`,
 * precios desde Alegra, aviso al Shop) corre sólo en el tramo que cierra.
 */
export async function syncCuentaSecundariaTramo(
  base: TenantConfig,
  cuenta: CuentaSync,
  trigger: "cron" | "manual",
  opts: { aceptarBaja?: boolean },
  cursor: CursorCuenta | null,
  ctl: ControlLectura,
): Promise<TramoCuenta> {
  const db = getDb()
  const tenantId = base.id
  const fallo = (error: string): SyncCuentaResult => ({ ok: false, cuenta: cuenta.slug, itemsSynced: 0, categoriesSynced: 0, error })

  if (cuenta.principal) return { fin: true, result: fallo(MSG_CUENTA_PRINCIPAL) }

  let cur = cursor && cursor.slug === cuenta.slug && (await corridaAbierta(cursor.logId)) ? cursor : null
  if (!cur) {
    // La base se toma ANTES de abrir el log de esta corrida (cada cuenta tiene la suya).
    const baseNueva = await baseDeCorrida(tenantId, cuenta.id)
    const inicio = new Date()
    const nuevoLog = await abrirCorrida(tenantId, cuenta.id, trigger, inicio)
    if (!nuevoLog) return { fin: true, result: fallo(MSG_SYNC_EN_CURSO) }
    cur = {
      slug: cuenta.slug,
      nombre: cuenta.nombre,
      logId: nuevoLog,
      runStart: inicio.toISOString(),
      base: baseNueva,
      fase: "lectura",
      start: 0,
      leidos: 0,
      categorias: [],
      espejoOk: true,
      bloques: [],
    }
  }
  const baseCorrida = cur.base
  const runStart = new Date(cur.runStart)
  const logId = cur.logId

  try {
    const cfg = configParaCuenta(base, cuenta)

    const suc = await db
      .select({ slug: sucursales.slug })
      .from(sucursales)
      .where(and(eq(sucursales.tenantId, tenantId), eq(sucursales.cuentaAlegraId, cuenta.id)))
    const slugs = suc.map((s) => s.slug)
    if (slugs.length === 0) throw new Error(MSG_SIN_SUCURSAL)

    // ── Lectura de la cuenta ── (por tramos si hay presupuesto)
    const lectura = await leerCuenta(cfg, tenantId, cuenta.id, cur, ctl)
    if (!lectura.fin) return { fin: false, cursor: lectura.cursor }
    const { categorias, items } = lectura

    // Si la principal ya dio de alta un código que era solo-secundaria (y su propia corrida no
    // llegó a absorberlo), se resuelve antes de escribir: evita dos filas activas por código.
    await absorberSoloSecundaria(tenantId)

    // Pares forzados a mano desde el admin (`origen='manual'`): la sync no los pisa ni los trata
    // como solo-secundaria.
    const manuales = new Set(
      (
        await db
          .select({ item: catalogStockSucursal.itemIdCuenta })
          .from(catalogStockSucursal)
          .where(
            and(
              eq(catalogStockSucursal.tenantId, tenantId),
              inArray(catalogStockSucursal.sucursal, slugs),
              eq(catalogStockSucursal.origen, "manual"),
            ),
          )
      )
        .map((r) => r.item)
        .filter((x): x is string => !!x),
    )
    const itemsAuto = items.filter((it) => !manuales.has(it.alegraId))

    // ── Pareo contra el espejo de la principal ──
    const filasPrincipal = await db
      .select({
        alegraId: catalogProducts.alegraId,
        code: catalogProducts.code,
        status: catalogProducts.status,
        alegraStatus: catalogProducts.alegraStatus,
        tipo: catalogProducts.tipo,
        varianteClave: catalogProducts.varianteClave,
        ivaPorcentaje: catalogProducts.ivaPorcentaje,
      })
      .from(catalogProducts)
      .where(and(eq(catalogProducts.tenantId, tenantId), sql`${catalogProducts.cuentaId} is null`))
    const principales: ItemPrincipalPareo[] = filasPrincipal.map((r) => ({
      alegraId: r.alegraId,
      code: r.code,
      activo: r.status === "active" && r.alegraStatus !== "inactive",
      tipo: r.tipo as TipoItem,
      varianteClave: r.varianteClave,
    }))
    // Variantes (S3): el padre y sus variantes comparten código; la clave de pareo es (código, opción).
    const pareo = parearPorCodigo(
      principales,
      itemsAuto.map((it) => ({ alegraId: it.alegraId, code: it.code, tipo: it.tipo, varianteClave: it.varianteClave })),
    )
    const porId = new Map<string, AlegraProduct>(itemsAuto.map((it) => [it.alegraId, it]))
    // Lectura por tramos: un solo-secundaria guardado liviano (raro) se relee entero de Alegra.
    await completarItems(cfg, lectura.livianos, pareo.soloSecundaria.map((s) => s.secundarioAlegraId), porId, items)
    // Padre de la secundaria -> padre de la principal con el que se pareó (unifica el grupo).
    const padresCanonicos = new Map(pareo.padres.pares.map((x) => [x.secundarioAlegraId, x.principalAlegraId]))

    // ── 1) Pareados: sólo stock ──
    const stockPareados = await escribirStock(
      tenantId,
      slugs,
      pareo.pares.map((p) => ({
        alegraId: p.principalAlegraId,
        itemIdCuenta: p.secundarioAlegraId,
        stock: porId.get(p.secundarioAlegraId)?.stock ?? null,
      })),
      runStart,
    )

    // ── 2) Solo-secundaria: fila propia + stock ──
    const listasPrincipal = await listasDeLaPrincipal(tenantId)
    const categoriasPrincipal = (
      await db
        .select({ alegraId: catalogCategories.alegraId, name: catalogCategories.name })
        .from(catalogCategories)
        .where(eq(catalogCategories.tenantId, tenantId))
    ).map((c) => ({ alegraId: c.alegraId, name: c.name }))

    const mapeados: { m: ItemSecundarioMapeado; adoptada: boolean; principalInactivaAlegraId: string | null }[] = []
    for (const s of pareo.soloSecundaria) {
      const item = porId.get(s.secundarioAlegraId)
      if (!item) continue
      mapeados.push({
        m: mapItemSecundario(item, cuenta, listasPrincipal, categorias, categoriasPrincipal, padresCanonicos),
        adoptada: s.principalInactivaAlegraId != null,
        principalInactivaAlegraId: s.principalInactivaAlegraId,
      })
    }

    // Adopción (O8): el stock de esta cuenta que estaba en la clave de la principal inactiva pasa a
    // la fila sintética (la de la principal queda en 0 y suelta el `item_id_cuenta`), y el overlay de
    // la principal se copia a la sintética si esta no tiene uno propio.
    const adoptadas = mapeados.filter((x) => x.adoptada && x.principalInactivaAlegraId)
    if (adoptadas.length > 0) {
      await db.execute(sql`
        UPDATE catalog_stock_sucursal
        SET stock = 0, item_id_cuenta = NULL, synced_at = now()
        WHERE tenant_id = ${tenantId}
          AND sucursal IN (${sql.join(slugs.map((s) => sql`${s}`), sql`, `)})
          AND alegra_id IN (${sql.join(adoptadas.map((a) => sql`${a.principalInactivaAlegraId}`), sql`, `)})
          AND origen <> 'manual'
      `)
      for (const a of adoptadas) {
        await copiarOverlaySiFalta(db, tenantId, a.principalInactivaAlegraId as string, a.m.producto.alegraId)
      }
    }

    const filasSecundaria: ProductoSecundaria[] = mapeados.map(({ m, adoptada }) => ({
      producto: m.producto,
      alegraIdCuenta: m.alegraIdCuenta,
      estado: estadoSoloSecundaria(adoptada, m.producto.stock),
    }))
    // Anclas (S3): el padre de la secundaria sin par en la principal es la fila ancla de su grupo
    // (`tipo='padre'`, nunca vendible, sin stock). Solo se guardan las que usa alguna variante
    // solo-secundaria; un padre pareado no se guarda (el ancla es el de la principal).
    const padresUsados = new Set<string>()
    for (const { m } of mapeados) {
      const padreDeCuenta = porId.get(m.alegraIdCuenta)?.padreAlegraId
      if (m.producto.tipo === "variante" && padreDeCuenta && !padresCanonicos.has(padreDeCuenta)) padresUsados.add(padreDeCuenta)
    }
    const itemsPorId = new Map<string, AlegraProduct>(items.map((it) => [it.alegraId, it]))
    const anclas: ProductoSecundaria[] = []
    for (const idPadre of padresUsados) {
      const padre = itemsPorId.get(idPadre)
      if (!padre || padre.tipo !== "padre") continue
      const m = mapItemSecundario(padre, cuenta, listasPrincipal, categorias, categoriasPrincipal)
      anclas.push({ producto: m.producto, alegraIdCuenta: m.alegraIdCuenta, estado: "active" })
    }
    await upsertProductosSecundaria(tenantId, cuenta.id, [...filasSecundaria, ...anclas], { leidoAt: runStart, leidoPor: "sync" })
    // Atributos del nombre de las filas solo-secundaria (tolerante, como en la sync principal).
    await sincronizarAtributosDeNombre(tenantId, filasSecundaria.map((f) => f.producto), `sync-cuenta:${cuenta.slug}`)
    const stockPropios = await escribirStock(
      tenantId,
      slugs,
      mapeados.map(({ m }) => ({ alegraId: m.producto.alegraId, itemIdCuenta: m.alegraIdCuenta, stock: m.producto.stock })),
      runStart,
    )

    // ── Espejo de precios de la cuenta (0111): TODOS los ítems leídos (pareados, propios,
    // duplicados, sin código, padres), sin requests extra. Best-effort: si falla (p. ej. migración
    // sin aplicar) no se tira la sync del catálogo ni del stock. Leída por tramos, ya se escribió
    // lote por lote (los ítems livianos no traen precios).
    let espejoOk = lectura.espejoOk
    if (!lectura.espejoEscrito) {
      try {
        await upsertPreciosCuenta(tenantId, cuenta.id, items, runStart)
      } catch (err) {
        espejoOk = false
        console.warn(`[alegra-sync-cuenta] tenant=${tenantId} cuenta=${cuenta.slug} espejo de precios falló: ${err instanceof Error ? err.name : "error"}`)
      }
    }

    // ── Guarda de corrida incompleta (base propia de esta cuenta) ──
    const guarda = evaluarCorrida({ items: items.length, categorias: categorias.length }, baseCorrida, opts)
    if (guarda.parcial) {
      console.warn(
        `[alegra-sync-cuenta] tenant=${tenantId} cuenta=${cuenta.slug} corrida=parcial items=${items.length} ` +
          `base=${baseCorrida?.items ?? "-"} motivo=${guarda.motivo}`,
      )
    }

    // ── 3) No vistos ──
    // Pareados no vistos: stock 0 (conservan `item_id_cuenta`). Solo-secundaria no vistos:
    // `inactive` + stock 0, acotado a ESTA cuenta. Sólo si la lectura no fue parcial.
    if (!guarda.parcialItems) {
      await db.execute(sql`
        UPDATE catalog_stock_sucursal
        SET stock = 0, synced_at = now()
        WHERE tenant_id = ${tenantId}
          AND sucursal IN (${sql.join(slugs.map((s) => sql`${s}`), sql`, `)})
          AND synced_at < ${runStart.toISOString()}::timestamptz
          AND origen <> 'manual'
          AND stock <> 0
      `)
      await db.execute(sql`
        UPDATE catalog_products
        SET status = 'inactive', stock = 0
        WHERE tenant_id = ${tenantId}
          AND cuenta_id = ${cuenta.id}::uuid
          AND synced_at < ${runStart.toISOString()}::timestamptz
      `)
      await empujarNoVendiblesDeCuenta(tenantId, cuenta.id)
      // Espejo de precios: lo que la lectura completa no vio queda inactivo (nunca con lectura parcial).
      if (espejoOk) {
        try {
          await inactivarPreciosNoVistos(tenantId, cuenta.id, runStart)
        } catch (err) {
          console.warn(`[alegra-sync-cuenta] tenant=${tenantId} cuenta=${cuenta.slug} cierre del espejo de precios falló: ${err instanceof Error ? err.name : "error"}`)
        }
      }
    }

    // ── Resumen ──
    const nombreDe = (alegraId: string) => porId.get(alegraId)?.name ?? ""
    const codigoDe = (alegraId: string) => porId.get(alegraId)?.code ?? null
    const listasSin = new Set<string>()
    let sinPrecio = 0
    let categoriasSin = 0
    for (const { m } of mapeados) {
      for (const l of m.listasSinEquivalente) listasSin.add(l)
      if (m.producto.prices.length === 0) sinPrecio++
      if (m.categoriaSinEquivalente) categoriasSin++
    }
    // Pares con IVA distinto (automáticos + manuales de las sucursales de la cuenta).
    const paresManuales = (
      await db
        .select({ alegraId: catalogStockSucursal.alegraId, item: catalogStockSucursal.itemIdCuenta })
        .from(catalogStockSucursal)
        .where(
          and(
            eq(catalogStockSucursal.tenantId, tenantId),
            inArray(catalogStockSucursal.sucursal, slugs),
            eq(catalogStockSucursal.origen, "manual"),
          ),
        )
    ).flatMap((r) => (r.item ? [{ alegraId: r.alegraId, itemIdCuenta: r.item }] : []))
    const ivaDistinto = paresConIvaDistinto(
      [...pareo.pares.map((p) => ({ alegraId: p.principalAlegraId, itemIdCuenta: p.secundarioAlegraId })), ...paresManuales],
      new Map(filasPrincipal.map((r) => [r.alegraId, r.ivaPorcentaje])),
      itemsPorId,
    )
    const stockAmbiguo = [...stockPareados.ambiguas, ...stockPropios.ambiguas]
    if (stockAmbiguo.length > 0) {
      console.warn(`[alegra-sync-cuenta] tenant=${tenantId} cuenta=${cuenta.slug} stock ambiguo sin escribir: ${stockAmbiguo.length}`)
    }
    const sinCodigoSecundaria = pareo.sinCodigo.filter((x) => x.lado === "secundaria")
    const sinOpcionSecundaria = pareo.sinOpcion.filter((x) => x.lado === "secundaria")
    const resumen: ResumenSync = {
      v: 1,
      cuenta: cuenta.slug,
      items: items.length,
      pareados: pareo.pares.length,
      soloSecundaria: mapeados.length,
      adoptados: adoptadas.length,
      sinCodigoPrincipal: pareo.sinCodigo.filter((x) => x.lado === "principal").length,
      duplicados: {
        total: pareo.duplicados.length,
        items: cortar(
          pareo.duplicados.map((d) => ({
            codigo: codigoDe(d.secundaria[0]) ?? d.clave,
            principal: d.principal,
            secundaria: d.secundaria.map((id) => ({ alegraId: id, codigo: codigoDe(id), nombre: nombreDe(id) })),
          })),
        ),
      },
      sinCodigo: {
        total: sinCodigoSecundaria.length,
        items: cortar(sinCodigoSecundaria.map((x) => ({ alegraId: x.alegraId, codigo: null, nombre: nombreDe(x.alegraId) }))),
      },
      sinOpcion: {
        total: sinOpcionSecundaria.length,
        items: cortar(sinOpcionSecundaria.map((x) => ({ alegraId: x.alegraId, codigo: codigoDe(x.alegraId), nombre: nombreDe(x.alegraId) }))),
      },
      listasSinEquivalente: [...listasSin].sort(),
      sinPrecio,
      categoriasSinEquivalente: categoriasSin,
      ivaDistinto: { total: ivaDistinto.length, items: cortar(ivaDistinto) },
      stockAmbiguo: { total: stockAmbiguo.length, items: cortar(stockAmbiguo) },
    }

    // Variantes (0080): las filas solo-secundaria (y sus padres) ya están; se recalculan los grupos del tenant.
    await recalcularGruposTrasSync(tenantId, undefined, `sync-cuenta:${cuenta.slug}`)
    await db
      .update(catalogSyncLog)
      .set({
        status: guarda.parcial ? "parcial" : "ok",
        itemsSynced: items.length,
        categoriesSynced: categorias.length,
        error: guarda.motivo,
        resumen,
        finishedAt: new Date(),
      })
      .where(eq(catalogSyncLog.id, logId))

    // Precios desde Alegra (0112): con el espejo escrito y la corrida cerrada (su inicio cuenta para
    // la vigencia de los ítems), se re-materializa la sombra de ESTA cuenta. Best-effort. El aviso
    // de abajo ya cubre una cuenta en modo `alegra`.
    await aplicarPreciosAlegraDeCuenta(tenantId, cuenta.id, `sync-cuenta:${cuenta.slug}`)

    try {
      await avisarShop(tenantId)
    } catch (err) {
      console.warn(`[alegra-sync-cuenta] tenant=${tenantId} aviso al Shop falló: ${err instanceof Error ? err.name : "error"}`)
    }

    const result: SyncCuentaResult = {
      ok: true,
      cuenta: cuenta.slug,
      ...(guarda.parcial ? { parcial: true, motivo: guarda.motivo ?? undefined } : {}),
      itemsSynced: items.length,
      categoriesSynced: categorias.length,
      pareados: pareo.pares.length,
      soloSecundaria: mapeados.length,
      duplicados: pareo.duplicados.length,
      sinCodigo: sinCodigoSecundaria.length,
    }
    return { fin: true, result }
  } catch (err) {
    const message = mensajeDeErrorDeCorrida(err)
    await db
      .update(catalogSyncLog)
      .set({ status: "error", error: message, finishedAt: new Date() })
      .where(eq(catalogSyncLog.id, logId))
    return { fin: true, result: fallo(message) }
  }
}
