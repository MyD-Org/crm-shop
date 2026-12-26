// Códigos asociados desde el Mostrador. TODO filtra por `tenantId` (el del guard) y por la cuenta de
// la sucursal. Acá sólo se guarda; lo que va a Alegra lo hace `codigos-alegra.ts` después.

import { and, eq, isNull, sql } from "drizzle-orm"
import { getDb } from "@/db"
import { adminUsers, mostradorCodigos } from "@/db/schema"
import type { Asociacion, EntradaAsociar } from "./codigos"
import type { ConfigActiva } from "./config-repo"
import { desde, filas, idsEscaneados, leer, vendibles, type Tx } from "./repo"

export type ResultadoAsociar =
  | { kind: "ok" }
  /** El producto elegido no se vende en la sucursal. */
  | { kind: "producto" }
  /** El código ya abre otro producto (alguien lo asoció recién): hay que volver a escanear. */
  | { kind: "en_uso" }

const vigente = (tenantId: string, cuentaId: string, codigo: string) =>
  and(
    eq(mostradorCodigos.tenantId, tenantId),
    eq(mostradorCodigos.cuentaId, cuentaId),
    eq(mostradorCodigos.codigo, codigo),
    isNull(mostradorCodigos.reemplazadoAt),
  )

async function itemDeProducto(tx: Tx, tenantId: string, cfg: ConfigActiva, producto: string): Promise<string | null> {
  const r = await tx.execute(sql`
    SELECT e.item_id ${desde(tenantId, cfg)} WHERE ${vendibles(tenantId, cfg)} AND p.alegra_id = ${producto} LIMIT 1`)
  return filas<{ item_id: string }>(r)[0]?.item_id ?? null
}

/**
 * Guarda de qué producto es un código. Desde ese momento es de ése y de ningún otro. Repetir el
 * envío (mismo `id`) no guarda otra, y si ya era así tampoco. Si el código cambió desde que se
 * escaneó, no guarda nada.
 */
export async function asociarCodigo(tenantId: string, cfg: ConfigActiva, e: EntradaAsociar, userId: string): Promise<ResultadoAsociar> {
  return leer(async (tx) => {
    // Dos personas con el mismo código esperan turno.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`mostrador_codigos:${tenantId}:${cfg.cuentaId}:${e.codigo}`}, 0))`)
    const [previa] = await tx
      .select({ id: mostradorCodigos.id })
      .from(mostradorCodigos)
      .where(and(eq(mostradorCodigos.id, e.id), eq(mostradorCodigos.tenantId, tenantId)))
    if (previa) return { kind: "ok" }

    const item = e.producto === null ? null : await itemDeProducto(tx, tenantId, cfg, e.producto)
    if (e.producto !== null && item === null) return { kind: "producto" }

    const actuales = await idsEscaneados(tx, tenantId, cfg, { tipo: "codigo", codigo: e.codigo })
    if (e.producto !== null && actuales.length === 1 && actuales[0] === e.producto) return { kind: "ok" }
    if (e.desde === null ? actuales.length > 0 : !actuales.includes(e.desde)) return { kind: "en_uso" }

    const [anterior] = await tx
      .update(mostradorCodigos)
      .set({ reemplazadoAt: sql`now()` })
      .where(vigente(tenantId, cfg.cuentaId, e.codigo))
      .returning({ itemId: mostradorCodigos.itemId, quitarDe: mostradorCodigos.quitarDe })
    // Todos los ítems de la cuenta que lo tienen o pudieron quedar con él, también los inactivos.
    const enAlegra = filas<{ item_id: string }>(await tx.execute(sql`
      SELECT item_id FROM catalog_alegra_precios_cuenta
      WHERE tenant_id = ${tenantId} AND cuenta_id = ${cfg.cuentaId}::uuid AND codigo_barras = ${e.codigo}`)).map((f) => f.item_id)
    const quitarDe = [...new Set([...enAlegra, ...(anterior?.quitarDe ?? []), ...(anterior?.itemId ? [anterior.itemId] : [])])]

    await tx.insert(mostradorCodigos).values({
      id: e.id,
      tenantId,
      cuentaId: cfg.cuentaId,
      codigo: e.codigo,
      itemId: item,
      quitarDe: quitarDe.filter((i) => i !== item),
      creadoPor: userId,
    })
    return { kind: "ok" }
  })
}

/** Quién asoció un código desde el Mostrador y cómo quedó en Alegra; null si nadie lo hizo. */
export async function leerAsociacion(tenantId: string, cfg: ConfigActiva, codigo: string): Promise<Asociacion | null> {
  const [f] = await getDb()
    .select({
      por: adminUsers.name,
      al: mostradorCodigos.creadoAt,
      estado: mostradorCodigos.alegraEstado,
      motivo: mostradorCodigos.alegraMotivo,
    })
    .from(mostradorCodigos)
    .leftJoin(adminUsers, eq(adminUsers.id, mostradorCodigos.creadoPor))
    .where(vigente(tenantId, cfg.cuentaId, codigo))
  return f ? { por: f.por, al: f.al.toISOString(), alegra: { estado: f.estado, motivo: f.motivo } } : null
}
