import { and, eq, sql } from "drizzle-orm"
import { getDb } from "@/db"
import { catalogAlegraPreciosCuenta } from "@/db/schema"
import type { AlegraProduct } from "./alegra"
import { normalizarCodigoBarras } from "./mostrador/barras"

// Espejo de precios por ítem de las cuentas de Alegra SECUNDARIAS (change
// `precios-desde-listas-alegra`, E1, migración 0111; portado de la rama 0104 sin el costo). Lo
// escriben la sync de la cuenta (TODOS los ítems que lee) y el refresco por webhook (un ítem). Todo
// filtra por tenant y cuenta. Guarda de frescura por fila: una lectura más vieja no pisa a una más
// nueva (`leido_at <= excluded.leido_at`). Nunca se borra: lo que Alegra ya no tiene queda
// `estado = 'inactive'` (404 del webhook o no visto en una corrida completa).

const LOTE = 500

export interface PrecioCuenta {
  idPriceList: string
  price: number
}

export interface FilaPreciosCuenta {
  itemId: string
  tipo: string | null
  estado: "active" | "inactive"
  precios: PrecioCuenta[]
  /** Del ítem EN esta cuenta (puede diferir del de la principal). null = sin dato; 0 es válido. */
  ivaPorcentaje: number | null
  unidad: string | null
  /** Normalizado (lib/mostrador/barras.ts). null si no tiene o no vale como código. */
  codigoBarras: string | null
}

/** Fila del espejo a partir de un ítem leído de la cuenta (`alegraId` = id EN esa cuenta). */
export function filaDePrecios(item: AlegraProduct): FilaPreciosCuenta {
  return {
    itemId: item.alegraId,
    tipo: item.tipo ?? "simple",
    estado: item.status === "inactive" ? "inactive" : "active",
    precios: item.prices.map((p) => ({ idPriceList: String(p.idPriceList), price: p.price })),
    ivaPorcentaje: item.ivaPorcentaje ?? null,
    unidad: item.unidad ?? null,
    codigoBarras: item.codigoBarras ? (normalizarCodigoBarras(item.codigoBarras)?.codigo ?? null) : null,
  }
}

function lotes<T>(xs: T[], n: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n))
  return out
}

/**
 * Upsert por lotes de 500 de los ítems leídos. No pisa una fila con `leido_at` más nuevo. Devuelve
 * la cantidad de ítems procesados (no necesariamente actualizados).
 */
export async function upsertPreciosCuenta(
  tenantId: string,
  cuentaId: string,
  items: AlegraProduct[],
  leidoAt: Date,
): Promise<number> {
  const db = getDb()
  const unicos = [...new Map(items.map((it) => [it.alegraId, filaDePrecios(it)])).values()]
  for (const lote of lotes(unicos, LOTE)) {
    const ahora = new Date()
    await db
      .insert(catalogAlegraPreciosCuenta)
      .values(
        lote.map((f) => ({
          tenantId,
          cuentaId,
          itemId: f.itemId,
          tipo: f.tipo,
          estado: f.estado,
          precios: f.precios,
          ivaPorcentaje: f.ivaPorcentaje === null ? null : String(f.ivaPorcentaje),
          unidad: f.unidad,
          codigoBarras: f.codigoBarras,
          leidoAt,
          syncedAt: ahora,
        })),
      )
      .onConflictDoUpdate({
        target: [catalogAlegraPreciosCuenta.tenantId, catalogAlegraPreciosCuenta.cuentaId, catalogAlegraPreciosCuenta.itemId],
        set: {
          tipo: sql`excluded.tipo`,
          estado: sql`excluded.estado`,
          precios: sql`excluded.precios`,
          ivaPorcentaje: sql`excluded.iva_porcentaje`,
          unidad: sql`excluded.unidad`,
          codigoBarras: sql`excluded.codigo_barras`,
          leidoAt: sql`excluded.leido_at`,
          syncedAt: sql`excluded.synced_at`,
        },
        setWhere: sql`${catalogAlegraPreciosCuenta.leidoAt} <= excluded.leido_at`,
      })
  }
  return unicos.length
}

/**
 * Cierre de una corrida COMPLETA: marca `inactive` los ítems que la lectura no vio (`leido_at`
 * anterior al inicio de la corrida; los que escribió la corrida o un webhook más fresco quedan).
 * Llamar SÓLO si la lectura no fue parcial. Devuelve cuántos marcó.
 */
export async function inactivarPreciosNoVistos(tenantId: string, cuentaId: string, corridaDesde: Date): Promise<number> {
  const marcadas = await getDb()
    .update(catalogAlegraPreciosCuenta)
    .set({ estado: "inactive", syncedAt: new Date() })
    .where(
      and(
        eq(catalogAlegraPreciosCuenta.tenantId, tenantId),
        eq(catalogAlegraPreciosCuenta.cuentaId, cuentaId),
        eq(catalogAlegraPreciosCuenta.estado, "active"),
        sql`${catalogAlegraPreciosCuenta.leidoAt} < ${corridaDesde.toISOString()}::timestamptz`,
      ),
    )
    .returning({ itemId: catalogAlegraPreciosCuenta.itemId })
  return marcadas.length
}

/**
 * Refresco de UN ítem (webhook). `item = null` (404 en Alegra) deja la fila `inactive` (y la crea
 * así si no existía), salvo que haya una lectura más nueva.
 */
export async function espejarItemDeCuenta(
  tenantId: string,
  cuentaId: string,
  itemIdEnCuenta: string,
  item: AlegraProduct | null,
  leidoAt: Date,
): Promise<void> {
  if (item) {
    await upsertPreciosCuenta(tenantId, cuentaId, [{ ...item, alegraId: itemIdEnCuenta }], leidoAt)
    return
  }
  const ahora = new Date()
  await getDb()
    .insert(catalogAlegraPreciosCuenta)
    .values({ tenantId, cuentaId, itemId: itemIdEnCuenta, tipo: null, estado: "inactive", precios: [], leidoAt, syncedAt: ahora })
    .onConflictDoUpdate({
      target: [catalogAlegraPreciosCuenta.tenantId, catalogAlegraPreciosCuenta.cuentaId, catalogAlegraPreciosCuenta.itemId],
      // Conserva los últimos precios conocidos (sirven al informe); sólo cambia el estado.
      set: { estado: sql`excluded.estado`, leidoAt: sql`excluded.leido_at`, syncedAt: sql`excluded.synced_at` },
      setWhere: sql`${catalogAlegraPreciosCuenta.leidoAt} <= excluded.leido_at`,
    })
}
