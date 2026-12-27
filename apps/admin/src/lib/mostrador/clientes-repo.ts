// Clientes del Mostrador: los contactos de la cuenta de Alegra de la sucursal (espejo
// `alegra_contacts`) más los creados acá que todavía no están en Alegra. TODO filtra por `tenantId`
// (el del guard) y por la cuenta. A Alegra los lleva `clientes-alegra.ts`.

import { and, eq, inArray, sql, type SQL } from "drizzle-orm"
import { getDb } from "@/db"
import { mostradorClientes } from "@/db/schema"
import { terminosCliente, type ClienteMostrador, type EntradaCliente, type ResultadoClientes } from "./clientes"
import type { ConfigActiva } from "./config-repo"
import { filas, leer, type Tx } from "./repo"

const LIMITE = 20
const RECIENTES = 6

const CAMPOS = sql`id, nombre, documento, iva, telefono, alegra`

const base = (tenantId: string, cfg: ConfigActiva): SQL => sql`(
  SELECT 'a:' || c.alegra_id AS id, c.name AS nombre, c.identification_norm AS documento, c.iva_condition AS iva,
    coalesce(c.mobile, c.phone_primary, c.phone_secondary) AS telefono, 'ok' AS alegra,
    concat_ws(' ', c.identification_norm, array_to_string(c.phones_norm, ' '), c.email) AS datos
  FROM alegra_contacts c
  JOIN alegra_cuentas a ON a.tenant_id = c.tenant_id AND a.slug = c.alegra_account AND a.id = ${cfg.cuentaId}::uuid
  WHERE c.tenant_id = ${tenantId} AND c.status = 'active' AND coalesce(c.alegra_status, 'active') = 'active'
    AND (cardinality(c.types) = 0 OR 'client' = ANY(c.types))
  UNION ALL
  SELECT 'n:' || m.id, m.nombre, m.documento, m.iva, m.telefono, m.alegra_estado,
    concat_ws(' ', m.documento, regexp_replace(m.telefono, '[^0-9]', '', 'g'))
  FROM mostrador_clientes m
  WHERE m.tenant_id = ${tenantId} AND m.cuenta_id = ${cfg.cuentaId}::uuid AND m.alegra_estado <> 'ok'
) b`

/** En el orden pedido. Uno creado acá que ya está en Alegra vuelve con su id de Alegra. */
async function porIds(tx: Tx, tenantId: string, cfg: ConfigActiva, ids: string[]): Promise<ClienteMostrador[]> {
  if (ids.length === 0) return []
  const nuevos = ids.filter((i) => i.startsWith("n:")).map((i) => i.slice(2))
  const enAlegra = nuevos.length === 0 ? [] : await tx
    .select({ id: mostradorClientes.id, alegraId: mostradorClientes.alegraId })
    .from(mostradorClientes)
    .where(and(
      eq(mostradorClientes.tenantId, tenantId),
      eq(mostradorClientes.cuentaId, cfg.cuentaId),
      eq(mostradorClientes.alegraEstado, "ok"),
      inArray(mostradorClientes.id, nuevos),
    ))
  const cambio = new Map(enAlegra.map((f) => [`n:${f.id}`, `a:${f.alegraId}`]))
  const pedidos = [...new Set(ids.map((i) => cambio.get(i) ?? i))]
  const r = filas<ClienteMostrador>(await tx.execute(sql`
    SELECT ${CAMPOS} FROM ${base(tenantId, cfg)} WHERE id IN (${sql.join(pedidos.map((i) => sql`${i}`), sql`, `)})`))
  const porId = new Map(r.map((c) => [c.id, c]))
  return pedidos.flatMap((i) => porId.get(i) ?? [])
}

export async function leerCliente(tenantId: string, cfg: ConfigActiva, id: string): Promise<ClienteMostrador | null> {
  const [c] = await leer((tx) => porIds(tx, tenantId, cfg, [id]))
  return c ?? null
}

/** Por nombre, documento, teléfono o correo. Sin nada escrito, los últimos que se usaron en la sucursal. */
export async function buscarClientes(tenantId: string, cfg: ConfigActiva, q: string): Promise<ResultadoClientes> {
  const grupos = terminosCliente(q)
  return leer(async (tx) => {
    if (grupos.length === 0) {
      const r = filas<{ id: string }>(await tx.execute(sql`
        SELECT id FROM (
          SELECT cliente->>'id' AS id, max(updated_at) AS al FROM mostrador_pedidos
          WHERE tenant_id = ${tenantId} AND sucursal = ${cfg.sucursal} AND cliente IS NOT NULL AND updated_at > now() - interval '60 days'
          GROUP BY 1
        ) u ORDER BY al DESC LIMIT ${RECIENTES}`))
      return { items: await porIds(tx, tenantId, cfg, r.map((f) => f.id)), hayMas: false }
    }
    const texto = sql`unaccent(lower(nombre || ' ' || datos))`
    const cumple = sql.join(
      grupos.map((g) => sql`(${sql.join(g.map((t) => sql`strpos(${texto}, unaccent(${t})) > 0`), sql` OR `)})`),
      sql` AND `,
    )
    const r = filas<ClienteMostrador>(await tx.execute(sql`
      SELECT ${CAMPOS} FROM ${base(tenantId, cfg)} WHERE ${cumple}
      ORDER BY starts_with(unaccent(lower(nombre)), unaccent(${grupos[0][0]})) DESC, lower(nombre), id LIMIT ${LIMITE + 1}`))
    return { items: r.slice(0, LIMITE).map((c) => ({ ...c })), hayMas: r.length > LIMITE }
  })
}

export type ResultadoAlta =
  | { kind: "ok"; cliente: ClienteMostrador }
  /** Ya hay uno con ese documento. */
  | { kind: "existe"; cliente: ClienteMostrador }

/** Queda guardado acá al instante. Repetir el envío (mismo `id`) no crea otro. */
export async function crearCliente(tenantId: string, cfg: ConfigActiva, e: EntradaCliente, userId: string): Promise<ResultadoAlta> {
  return leer(async (tx) => {
    // Dos personas que cargan al mismo cliente a la vez esperan turno.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`mostrador_clientes:${tenantId}:${cfg.cuentaId}`}, 0))`)
    const [previo] = await porIds(tx, tenantId, cfg, [`n:${e.id}`])
    if (previo) return { kind: "ok", cliente: previo }
    if (e.documento) {
      const [existente] = filas<ClienteMostrador>(await tx.execute(sql`
        SELECT ${CAMPOS} FROM ${base(tenantId, cfg)} WHERE documento = ${e.documento} ORDER BY id LIMIT 1`))
      if (existente) return { kind: "existe", cliente: existente }
    }
    await tx.insert(mostradorClientes).values({ ...e, tenantId, cuentaId: cfg.cuentaId, creadoPor: userId })
    const { id, ...datos } = e
    return { kind: "ok", cliente: { id: `n:${id}`, ...datos, alegra: "pendiente" } }
  })
}

/** Slug de la cuenta en el espejo de contactos. */
export async function slugDeCuentaId(tenantId: string, cuentaId: string): Promise<string | null> {
  const [f] = filas<{ slug: string }>(await getDb().execute(sql`
    SELECT slug FROM alegra_cuentas WHERE tenant_id = ${tenantId} AND id = ${cuentaId}::uuid AND NOT principal`))
  return f?.slug ?? null
}
