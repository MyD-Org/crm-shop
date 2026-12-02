import { and, eq, isNotNull, isNull, not, or, sql, type SQL } from "drizzle-orm"
import { getDb } from "@/db"
import { alertasVenta } from "@/db/schema"
import type { Tx } from "@/lib/telegram/repo"
import type { TotalHoy } from "./mensajes"

// Libro de ventas avisadas (`alertas_venta`): qué ya se avisó, qué suma en "Hoy" y qué se anuló.
// Las escrituras van dentro de la transacción del servicio, junto con la bandeja de salida.

type Db = ReturnType<typeof getDb>
type Conn = Tx | Db

export type VentaFila = typeof alertasVenta.$inferSelect
export type NuevaVenta = typeof alertasVenta.$inferInsert

export const claveFactura = (cuenta: string, alegraId: string) => `factura:${cuenta}:${alegraId}`
export const clavePedido = (pedidoId: string) => `pedido:${pedidoId}`

export async function ventaPorClave(c: Conn, tenantId: string, clave: string): Promise<VentaFila | null> {
  const [v] = await c
    .select()
    .from(alertasVenta)
    .where(and(eq(alertasVenta.tenantId, tenantId), eq(alertasVenta.clave, clave)))
  return v ?? null
}

/** Inserta la venta si la clave es nueva. true = la registró esta llamada (y le toca avisar). */
export async function registrarVenta(c: Conn, fila: NuevaVenta): Promise<boolean> {
  const r = await c
    .insert(alertasVenta)
    .values(fila)
    .onConflictDoNothing({ target: [alertasVenta.tenantId, alertasVenta.clave] })
    .returning({ id: alertasVenta.id })
  return r.length > 0
}

/** Marca anulada (sólo la primera vez). Devuelve la fila si esta llamada la anuló. */
export async function anular(c: Conn, tenantId: string, clave: string, ahora: Date): Promise<VentaFila | null> {
  const [v] = await c
    .update(alertasVenta)
    .set({ anuladaAt: ahora })
    .where(and(eq(alertasVenta.tenantId, tenantId), eq(alertasVenta.clave, clave), isNull(alertasVenta.anuladaAt)))
    .returning()
  return v ?? null
}

/** La factura (si se había registrado como mostrador) pasa a ser del pedido y deja de sumar. */
export async function ligarFacturaAPedido(
  c: Conn,
  tenantId: string,
  cuenta: string,
  alegraId: string,
  pedidoId: string,
): Promise<void> {
  await c
    .update(alertasVenta)
    .set({ pedidoId })
    .where(and(eq(alertasVenta.tenantId, tenantId), eq(alertasVenta.clave, claveFactura(cuenta, alegraId))))
}

/** true sólo la primera vez: le toca mandar la línea de "Facturado". */
export async function marcarFacturadoAvisado(c: Conn, tenantId: string, clave: string, ahora: Date): Promise<boolean> {
  const r = await c
    .update(alertasVenta)
    .set({ facturadoAvisadoAt: ahora })
    .where(and(eq(alertasVenta.tenantId, tenantId), eq(alertasVenta.clave, clave), isNull(alertasVenta.facturadoAvisadoAt)))
    .returning({ id: alertasVenta.id })
  return r.length > 0
}

/**
 * Ventas del día que ve un destino: no anuladas, sin contar la factura de un pedido (la venta es
 * el pedido), de las cuentas o sucursales del destino.
 */
export async function totalHoy(
  c: Conn,
  tenantId: string,
  filtros: { cuentas: string[]; sucursales: string[] },
  dia: string,
): Promise<TotalHoy> {
  const origen: SQL[] = []
  if (filtros.cuentas.length) origen.push(sql`${alertasVenta.cuenta} = ANY(${sqlArray(filtros.cuentas)})`)
  if (filtros.sucursales.length) origen.push(sql`${alertasVenta.sucursal} = ANY(${sqlArray(filtros.sucursales)})`)
  if (origen.length === 0) return { cantidad: 0, total: 0 }
  const [r] = await c
    .select({
      cantidad: sql<number>`count(*)::int`,
      total: sql<string>`coalesce(sum(${alertasVenta.total}), 0)`,
    })
    .from(alertasVenta)
    .where(
      and(
        eq(alertasVenta.tenantId, tenantId),
        eq(alertasVenta.fecha, dia),
        isNull(alertasVenta.anuladaAt),
        not(and(eq(alertasVenta.tipo, "factura"), isNotNull(alertasVenta.pedidoId)) as SQL),
        or(...origen),
      ),
    )
  return { cantidad: r?.cantidad ?? 0, total: Number(r?.total ?? 0) }
}

function sqlArray(valores: string[]): SQL {
  return sql`ARRAY[${sql.join(
    valores.map((v) => sql`${v}`),
    sql`, `,
  )}]::text[]`
}
