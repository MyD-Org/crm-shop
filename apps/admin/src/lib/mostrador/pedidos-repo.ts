// Pedidos del Mostrador en la base. TODO filtra por `tenantId` (el del guard) y por la sucursal. No
// escribe en Alegra ni emite comprobantes: la caja cobra y factura donde lo hace siempre.

import { and, asc, desc, eq, gte, inArray, sql, type SQL } from "drizzle-orm"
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
const MAX_ABIERTOS = 100
/** Uno sin tocar por más tiempo quedó olvidado: se conserva, pero no se lista. */
const DIAS_ABIERTOS = 7

export type ResultadoPedido =
  | { kind: "ok"; pedido: PedidoMostrador }
  | { kind: "not_found" }
  /** Productos que ya no se venden o quedaron sin precio de lista. */
  | { kind: "productos"; faltan: string[] }
  /** El medio de pago elegido no tiene precio para todos los productos. */
  | { kind: "sin_precio" }
  /** El cliente elegido ya no está. */
  | { kind: "cliente" }
  /** Otra persona lo modificó, lo cerró o lo está armando; `pedido`: cómo está ahora. */
  | { kind: "conflicto"; pedido: PedidoMostrador | null }

const vendedor = alias(adminUsers, "vendedor")
const cajero = alias(adminUsers, "cajero")
const tomador = alias(adminUsers, "tomador")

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
      tiene: tomador.name,
      toma: mostradorPedidos.toma,
      creadoAt: mostradorPedidos.createdAt,
      actualizadoAt: mostradorPedidos.updatedAt,
      enviadoAt: mostradorPedidos.enviadoAt,
      cerradoPor: cajero.name,
      cerradoAt: mostradorPedidos.cerradoAt,
    })
    .from(mostradorPedidos)
    .leftJoin(vendedor, eq(vendedor.id, mostradorPedidos.creadoPor))
    .leftJoin(tomador, and(eq(tomador.id, mostradorPedidos.tomadoPor), eq(mostradorPedidos.estado, "abierto")))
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
  actualizadoAt: f.actualizadoAt.toISOString(),
  enviadoAt: f.enviadoAt?.toISOString() ?? null,
  cerradoAt: f.cerradoAt?.toISOString() ?? null,
})

const delLocal = (tenantId: string, cfg: ConfigActiva) =>
  and(eq(mostradorPedidos.tenantId, tenantId), eq(mostradorPedidos.sucursal, cfg.sucursal))

async function leerPedido(tenantId: string, cfg: ConfigActiva, id: string): Promise<PedidoMostrador | null> {
  const [f] = await consulta().where(and(delLocal(tenantId, cfg), eq(mostradorPedidos.id, id)))
  return f ? aPedido(f) : null
}

/** Los que se están armando, los que esperan en la caja (primero el más viejo) y los cerrados hace poco. */
export async function listarPedidos(
  tenantId: string,
  cfg: ConfigActiva,
): Promise<{ abiertos: PedidoMostrador[]; enCaja: PedidoMostrador[]; cerrados: PedidoMostrador[] }> {
  const [abiertos, enCaja, cerrados] = await Promise.all([
    consulta()
      .where(and(
        delLocal(tenantId, cfg),
        eq(mostradorPedidos.estado, "abierto"),
        gte(mostradorPedidos.updatedAt, sql`now() - ${`${DIAS_ABIERTOS} days`}::interval`),
      ))
      .orderBy(desc(mostradorPedidos.updatedAt))
      .limit(MAX_ABIERTOS),
    consulta()
      .where(and(delLocal(tenantId, cfg), eq(mostradorPedidos.estado, "en_caja")))
      .orderBy(asc(mostradorPedidos.enviadoAt), asc(mostradorPedidos.numero))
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
  return { abiertos: abiertos.map(aPedido), enCaja: enCaja.map(aPedido), cerrados: cerrados.map(aPedido) }
}

/** undefined: el cliente ya no está. */
async function fotoCliente(tenantId: string, cfg: ConfigActiva, id: string | null): Promise<ClientePedido | null | undefined> {
  if (id === null) return null
  const c = await leerCliente(tenantId, cfg, id)
  return c ? { id: c.id, nombre: c.nombre, documento: c.documento, iva: c.iva, telefono: c.telefono } : undefined
}

const cambio = { version: sql`${mostradorPedidos.version} + 1`, updatedAt: sql`now()` }

async function cambiarSi(
  tenantId: string,
  cfg: ConfigActiva,
  id: string,
  condicion: SQL | undefined,
  datos: Partial<typeof mostradorPedidos.$inferInsert>,
): Promise<ResultadoPedido> {
  const cambiados = await getDb()
    .update(mostradorPedidos)
    .set({ ...datos, ...cambio })
    .where(and(delLocal(tenantId, cfg), eq(mostradorPedidos.id, id), condicion))
    .returning({ id: mostradorPedidos.id })
  const pedido = await leerPedido(tenantId, cfg, id)
  if (!pedido) return { kind: "not_found" }
  return { kind: cambiados.length > 0 ? "ok" : "conflicto", pedido }
}

/** Desde la caja: sólo si sigue como se lo vio (`version`). */
const actualizar = (
  tenantId: string,
  cfg: ConfigActiva,
  id: string,
  version: number,
  desde: EstadoPedido[],
  datos: Partial<typeof mostradorPedidos.$inferInsert>,
) => cambiarSi(tenantId, cfg, id, and(eq(mostradorPedidos.version, version), inArray(mostradorPedidos.estado, desde)), datos)

/** El mismo envío, repetido porque no llegó la respuesta. */
const yaEnviado = (p: PedidoMostrador, e: GuardarPedido) =>
  p.estado === "en_caja" && p.toma === e.toma && p.medio === e.medio && (p.cliente?.id ?? null) === e.cliente &&
  p.renglones.length === e.items.length && p.renglones.every((r, i) => r.id === e.items[i].id && r.cantidad === e.items[i].cantidad)

/** Los datos de un pedido abierto y el dispositivo que lo está armando. */
export interface GuardarPedido extends EntradaPedido {
  toma: string
  /** true: además lo manda a la caja. */
  enviar: boolean
}

/**
 * Guarda el pedido que está armando un dispositivo; la primera vez lo crea y le da número. Repetirlo
 * no lo duplica. Si otro vendedor lo siguió en su dispositivo la `toma` ya es otra, y si llegó a la
 * caja ya no se arma: `conflicto`, sin tocar nada.
 */
export async function guardarPedido(
  tenantId: string,
  cfg: ConfigActiva,
  id: string,
  e: GuardarPedido,
  userId: string,
): Promise<ResultadoPedido> {
  const previo = await leerPedido(tenantId, cfg, id)
  if (previo && (previo.toma !== e.toma || previo.estado !== "abierto")) {
    return e.enviar && yaEnviado(previo, e) ? { kind: "ok", pedido: previo } : { kind: "conflicto", pedido: previo }
  }

  const { renglones, faltan } = await cotizarRenglones(tenantId, cfg, e.items)
  if (faltan.length > 0) return { kind: "productos", faltan }
  // Mientras se arma puede faltar el precio de esa lista: lo resuelve el vendedor antes de enviarlo.
  if (e.enviar && total(renglones, e.medio) === null) return { kind: "sin_precio" }
  const cliente = await fotoCliente(tenantId, cfg, e.cliente)
  if (cliente === undefined) return { kind: "cliente" }
  const datos = {
    medio: e.medio,
    renglones,
    cliente,
    tomadoPor: userId,
    // Uno que volvió de la caja para corregirse conserva su lugar en la fila.
    ...(e.enviar && { estado: "en_caja" as const, enviadoAt: previo?.enviadoAt ? new Date(previo.enviadoAt) : new Date() }),
  }

  if (previo) {
    await getDb()
      .update(mostradorPedidos)
      .set({ ...datos, ...cambio })
      .where(and(delLocal(tenantId, cfg), eq(mostradorPedidos.id, id), eq(mostradorPedidos.toma, e.toma), eq(mostradorPedidos.estado, "abierto")))
  } else {
    await getDb().transaction(async (tx) => {
      // El número es correlativo por sucursal: dos vendedores que empiezan a la vez esperan turno.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`mostrador_pedidos:${tenantId}:${cfg.sucursal}`}, 0))`)
      const [{ ultimo }] = await tx
        .select({ ultimo: sql<number>`coalesce(max(${mostradorPedidos.numero}), 0)::int` })
        .from(mostradorPedidos)
        .where(delLocal(tenantId, cfg))
      await tx
        .insert(mostradorPedidos)
        .values({ id, tenantId, sucursal: cfg.sucursal, numero: ultimo + 1, estado: "abierto", toma: e.toma, creadoPor: userId, ...datos })
        .onConflictDoNothing({ target: mostradorPedidos.id })
    })
  }
  // Otro pudo tomarlo entre la lectura y la escritura.
  const pedido = await leerPedido(tenantId, cfg, id)
  return pedido?.toma === e.toma ? { kind: "ok", pedido } : { kind: "conflicto", pedido }
}

/**
 * Lo sigue armando otro dispositivo, tal como quedó guardado. También trae de vuelta uno de la caja:
 * deja de estar para cobrar hasta que se lo envíe de nuevo.
 */
export async function tomarPedido(tenantId: string, cfg: ConfigActiva, id: string, toma: string, userId: string): Promise<ResultadoPedido> {
  return cambiarSi(tenantId, cfg, id, inArray(mostradorPedidos.estado, ["abierto", "en_caja"]), {
    estado: "abierto",
    toma,
    tomadoPor: userId,
  })
}

/** Queda abierto, para que lo siga cualquiera. */
export const soltarPedido = (tenantId: string, cfg: ConfigActiva, id: string, toma: string) =>
  cambiarSi(tenantId, cfg, id, and(eq(mostradorPedidos.toma, toma), eq(mostradorPedidos.estado, "abierto")), { toma: null, tomadoPor: null })

export const descartarPedido = (tenantId: string, cfg: ConfigActiva, id: string, toma: string, userId: string) =>
  cambiarSi(tenantId, cfg, id, and(eq(mostradorPedidos.toma, toma), eq(mostradorPedidos.estado, "abierto")), {
    estado: "descartado",
    cerradoPor: userId,
    cerradoAt: new Date(),
  })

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
