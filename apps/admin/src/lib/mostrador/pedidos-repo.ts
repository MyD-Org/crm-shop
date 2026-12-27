// Pedidos del Mostrador en la base. TODO filtra por `tenantId` (el del guard) y por la sucursal. No
// escribe en Alegra ni emite comprobantes: la caja cobra y factura donde lo hace siempre.

import { and, asc, desc, eq, gte, inArray, sql } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import { getDb } from "@/db"
import { adminUsers, mostradorClientes, mostradorPedidos } from "@/db/schema"
import type { ClientePedido } from "./clientes"
import { leerCliente } from "./clientes-repo"
import type { PapelLista } from "./config"
import type { ConfigActiva } from "./config-repo"
import { total, type EntradaPedido, type EstadoPedido, type PedidoMostrador } from "./pedido"
import { cotizarRenglones } from "./repo"

const MAX_EN_CAJA = 200
const MAX_CERRADOS = 30
const HORAS_CERRADOS = 12

export type ResultadoPedido =
  | { kind: "ok"; pedido: PedidoMostrador }
  | { kind: "not_found" }
  /** Productos que ya no se venden o quedaron sin precio de lista. */
  | { kind: "productos"; faltan: string[] }
  /** El medio de pago elegido no tiene precio para todos los productos. */
  | { kind: "sin_precio" }
  /** El cliente elegido ya no está. */
  | { kind: "cliente" }
  /** Otra persona lo modificó o lo cerró. */
  | { kind: "conflicto" }

const vendedor = alias(adminUsers, "vendedor")
const cajero = alias(adminUsers, "cajero")

const consulta = () =>
  getDb()
    .select({
      id: mostradorPedidos.id,
      numero: mostradorPedidos.numero,
      nombre: mostradorPedidos.nombre,
      cliente: mostradorPedidos.cliente,
      clienteAlegra: mostradorClientes.alegraEstado,
      estado: mostradorPedidos.estado,
      medio: mostradorPedidos.medio,
      renglones: mostradorPedidos.renglones,
      version: mostradorPedidos.version,
      vendedor: vendedor.name,
      creadoAt: mostradorPedidos.createdAt,
      cerradoPor: cajero.name,
      cerradoAt: mostradorPedidos.cerradoAt,
    })
    .from(mostradorPedidos)
    .leftJoin(vendedor, eq(vendedor.id, mostradorPedidos.creadoPor))
    .leftJoin(cajero, eq(cajero.id, mostradorPedidos.cerradoPor))
    .leftJoin(mostradorClientes, and(
      eq(mostradorClientes.tenantId, mostradorPedidos.tenantId),
      eq(sql`'n:' || ${mostradorClientes.id}`, sql`${mostradorPedidos.cliente}->>'id'`),
    ))
    .$dynamic()

type Fila = Awaited<ReturnType<typeof consulta>>[number]

const aPedido = ({ clienteAlegra, ...f }: Fila): PedidoMostrador => ({
  ...f,
  cliente: f.cliente && { ...f.cliente, alegra: clienteAlegra ?? "ok" },
  creadoAt: f.creadoAt.toISOString(),
  cerradoAt: f.cerradoAt?.toISOString() ?? null,
})

const delLocal = (tenantId: string, cfg: ConfigActiva) =>
  and(eq(mostradorPedidos.tenantId, tenantId), eq(mostradorPedidos.sucursal, cfg.sucursal))

async function leerPedido(tenantId: string, cfg: ConfigActiva, id: string): Promise<PedidoMostrador | null> {
  const [f] = await consulta().where(and(delLocal(tenantId, cfg), eq(mostradorPedidos.id, id)))
  return f ? aPedido(f) : null
}

/** Los que esperan en la caja (primero el más viejo) y los cerrados hace poco. */
export async function listarPedidos(
  tenantId: string,
  cfg: ConfigActiva,
): Promise<{ enCaja: PedidoMostrador[]; cerrados: PedidoMostrador[] }> {
  const [enCaja, cerrados] = await Promise.all([
    consulta()
      .where(and(delLocal(tenantId, cfg), eq(mostradorPedidos.estado, "en_caja")))
      .orderBy(asc(mostradorPedidos.createdAt))
      .limit(MAX_EN_CAJA),
    consulta()
      .where(and(
        delLocal(tenantId, cfg),
        inArray(mostradorPedidos.estado, ["cobrado", "anulado"]),
        gte(mostradorPedidos.updatedAt, sql`now() - ${`${HORAS_CERRADOS} hours`}::interval`),
      ))
      .orderBy(desc(mostradorPedidos.updatedAt))
      .limit(MAX_CERRADOS),
  ])
  return { enCaja: enCaja.map(aPedido), cerrados: cerrados.map(aPedido) }
}

async function preparar(tenantId: string, cfg: ConfigActiva, e: EntradaPedido) {
  const { renglones, faltan } = await cotizarRenglones(tenantId, cfg, e.items)
  if (faltan.length > 0) return { kind: "productos", faltan } as const
  if (total(renglones, e.medio) === null) return { kind: "sin_precio" } as const
  const cliente = await fotoCliente(tenantId, cfg, e.cliente)
  if (cliente === undefined) return { kind: "cliente" } as const
  return { kind: "ok", renglones, cliente } as const
}

/** undefined: el cliente ya no está. */
async function fotoCliente(tenantId: string, cfg: ConfigActiva, id: string | null): Promise<ClientePedido | null | undefined> {
  if (id === null) return null
  const c = await leerCliente(tenantId, cfg, id)
  return c ? { id: c.id, nombre: c.nombre, documento: c.documento, iva: c.iva, telefono: c.telefono } : undefined
}

/** El `id` lo genera el dispositivo: repetir el envío devuelve el pedido ya guardado. */
export async function crearPedido(
  tenantId: string,
  cfg: ConfigActiva,
  id: string,
  e: EntradaPedido,
  userId: string,
): Promise<ResultadoPedido> {
  const previo = await leerPedido(tenantId, cfg, id)
  if (previo) return { kind: "ok", pedido: previo }
  const p = await preparar(tenantId, cfg, e)
  if (p.kind !== "ok") return p

  await getDb().transaction(async (tx) => {
    // El número es correlativo por sucursal: dos vendedores que envían a la vez esperan turno.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`mostrador_pedidos:${tenantId}:${cfg.sucursal}`}, 0))`)
    const [{ ultimo }] = await tx
      .select({ ultimo: sql<number>`coalesce(max(${mostradorPedidos.numero}), 0)::int` })
      .from(mostradorPedidos)
      .where(delLocal(tenantId, cfg))
    await tx
      .insert(mostradorPedidos)
      .values({
        id,
        tenantId,
        sucursal: cfg.sucursal,
        numero: ultimo + 1,
        nombre: e.nombre,
        medio: e.medio,
        renglones: p.renglones,
        cliente: p.cliente,
        creadoPor: userId,
      })
      .onConflictDoNothing({ target: mostradorPedidos.id })
  })
  const pedido = await leerPedido(tenantId, cfg, id)
  return pedido ? { kind: "ok", pedido } : { kind: "conflicto" }
}

async function actualizar(
  tenantId: string,
  cfg: ConfigActiva,
  id: string,
  version: number,
  desde: EstadoPedido[],
  datos: Partial<typeof mostradorPedidos.$inferInsert>,
): Promise<ResultadoPedido> {
  const cambiados = await getDb()
    .update(mostradorPedidos)
    .set({ ...datos, version: sql`${mostradorPedidos.version} + 1`, updatedAt: sql`now()` })
    .where(and(
      delLocal(tenantId, cfg),
      eq(mostradorPedidos.id, id),
      eq(mostradorPedidos.version, version),
      inArray(mostradorPedidos.estado, desde),
    ))
    .returning({ id: mostradorPedidos.id })
  const pedido = await leerPedido(tenantId, cfg, id)
  if (!pedido) return { kind: "not_found" }
  return cambiados.length > 0 ? { kind: "ok", pedido } : { kind: "conflicto" }
}

/** Cambia los productos de un pedido que todavía está en la caja, con los precios de este momento. */
export async function modificarPedido(
  tenantId: string,
  cfg: ConfigActiva,
  id: string,
  version: number,
  e: EntradaPedido,
): Promise<ResultadoPedido> {
  const p = await preparar(tenantId, cfg, e)
  if (p.kind !== "ok") return p
  return actualizar(tenantId, cfg, id, version, ["en_caja"], { nombre: e.nombre, medio: e.medio, renglones: p.renglones, cliente: p.cliente })
}

/** Pone, cambia o quita el cliente de un pedido que está en la caja. */
export async function cambiarCliente(
  tenantId: string,
  cfg: ConfigActiva,
  id: string,
  version: number,
  clienteId: string | null,
): Promise<ResultadoPedido> {
  const cliente = await fotoCliente(tenantId, cfg, clienteId)
  if (cliente === undefined) return { kind: "cliente" }
  return actualizar(tenantId, cfg, id, version, ["en_caja"], { cliente })
}

export async function cambiarEstado(
  tenantId: string,
  cfg: ConfigActiva,
  id: string,
  version: number,
  cambio: { estado: "cobrado"; medio: PapelLista } | { estado: "anulado" } | { estado: "en_caja" },
  userId: string,
): Promise<ResultadoPedido> {
  if (cambio.estado === "en_caja") {
    return actualizar(tenantId, cfg, id, version, ["cobrado", "anulado"], { estado: "en_caja", cerradoPor: null, cerradoAt: null })
  }
  if (cambio.estado === "cobrado") {
    const pedido = await leerPedido(tenantId, cfg, id)
    if (!pedido) return { kind: "not_found" }
    if (total(pedido.renglones, cambio.medio) === null) return { kind: "sin_precio" }
  }
  return actualizar(tenantId, cfg, id, version, ["en_caja"], { ...cambio, cerradoPor: userId, cerradoAt: new Date() })
}
