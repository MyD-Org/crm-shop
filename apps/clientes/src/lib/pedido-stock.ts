/**
 * Stock de un pedido YA creado: los locks por ítem y la revalidación al retomar el cobro (change
 * `pedidos-abandonados`).
 *
 * Un pedido con pago en línea que el comprador no paga deja de reservar (regla de la 0053). Si vuelve
 * a pagarlo, sus unidades pudieron irse a otro pedido: antes de abrir un cobro (o de pasarlo a un
 * medio lento, o al acreditar un pago tardío) se relee el disponible con lock, igual que al crearlo.
 *
 * SOLO servidor.
 */
import { eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { orderItems, orders } from "@/db/schema";
import { UnidadesCampaniaError, validarUnidadesEnTx } from "./campanias/unidades";
import { canjeSigueVigenteEnTx } from "./cupones/repo";
import { reservaPendienteSql } from "./pedido-vivo";
import { disponiblesEnTx } from "./stock-disponible";
import { leerDisponibilidadBruta } from "./stock-sucursal";
import { disponibleNeto } from "./sucursales-disponibilidad";
import { leerSucursalesYZonas } from "./sucursales-repo";
import { shopTenantId } from "./tenant";

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

/**
 * Serializa, por ítem, los checkouts que compiten por el mismo stock.
 *
 * `pg_advisory_xact_lock` y no uno de sesión: la conexión pasa por el pooler de
 * Neon en modo transacción, donde un lock de sesión puede quedar en otra
 * conexión. El de transacción se suelta solo con el commit o el rollback. En
 * READ COMMITTED, la relectura que sigue ve lo que commiteó el checkout que tuvo
 * el lock antes: su pedido ya está reservando.
 *
 * Un solo statement con las claves ORDENADAS: dos carritos con los mismos ítems
 * en distinto orden piden los locks en el mismo orden y no se bloquean entre sí.
 * Se ordena por la clave (y no por el id) para que una colisión del hash tampoco
 * invierta el orden. Postgres evalúa las funciones volátiles de la salida
 * después del `order by`, así que los locks se toman en ese orden.
 */
export async function bloquearItems(tx: Pick<ReturnType<typeof getDb>, "execute">, ids: string[]) {
  if (ids.length === 0) return;
  const lista = sql.join(
    [...ids].sort().map((id) => sql`${id}`),
    sql`, `,
  );
  await tx.execute(
    sql`select pg_advisory_xact_lock(k) from (select distinct hashtextextended('shop-stock:' || ${shopTenantId()} || ':' || t.id, 0) as k from unnest(array[${lista}]::text[]) as t(id)) as claves order by k`,
  );
}

/** ¿El pedido está reservando ahora? Misma regla que las vistas (`reservaPendienteSql`). */
async function reservaYSucursal(
  tx: Tx,
  pedidoId: string,
): Promise<{ reserva: boolean; sucursal: string | null } | null> {
  const [fila] = await tx
    .select({
      reserva: sql<boolean>`${reservaPendienteSql("o")}`,
      sucursal: sql<string | null>`o.sucursal`,
    })
    .from(sql`${orders} as o`)
    .where(sql`o.id = ${pedidoId} and o.tenant_id = ${shopTenantId()}`)
    .limit(1);
  return fila ? { reserva: fila.reserva === true, sucursal: fila.sucursal ?? null } : null;
}

/**
 * Ids de los productos del pedido para los que el disponible (sin contar al propio pedido) ya no
 * alcanza, o `[]` si alcanza para todos. Corre DENTRO de la transacción de quien llama, que ya tomó
 * el lock de la fila del pedido (orden de locks: pedido → ítems → campaña → cupón).
 *
 * - Si el pedido está reservando, sus unidades ya están apartadas: devuelve `[]` sin tomar locks
 *   (comparar contra el disponible daría un falso faltante: el disponible ya las descuenta).
 * - Las líneas «a pedido» (`venta_sin_stock`) no se topean con el stock.
 * - Con `orders.sucursal`, por sucursal: origen de cada línea = `coalesce(a_traer_de, sucursal)`,
 *   stock de esa sucursal menos `stock_reservado_sucursal`. Sin sucursal (o sin sucursales activas),
 *   contra el disponible global (`stock_reservado`). No depende del flag: el webhook no tiene request.
 * - Un id que ya no está en el espejo del catálogo cuenta como faltante; uno no inventariable, nunca.
 */
export async function faltantesDelPedidoEnTx(tx: Tx, pedidoId: string): Promise<string[]> {
  const pedido = await reservaYSucursal(tx, pedidoId);
  if (!pedido || pedido.reserva) return [];
  return faltantesSinReserva(tx, pedidoId, pedido.sucursal);
}

/** `faltantesDelPedidoEnTx` de un pedido que ya se sabe que no reserva. */
async function faltantesSinReserva(tx: Tx, pedidoId: string, sucursal: string | null): Promise<string[]> {
  const lineas = await tx
    .select({
      id: orderItems.alegraItemId,
      qty: orderItems.qty,
      aTraerDe: orderItems.aTraerDe,
      ventaSinStock: orderItems.ventaSinStock,
    })
    .from(orderItems)
    .where(eq(orderItems.orderId, pedidoId));
  const conStock = lineas.filter((l) => l.ventaSinStock == null);
  if (conStock.length === 0) return [];

  const ids = [...new Set(conStock.map((l) => l.id))].sort();
  await bloquearItems(tx, ids);

  if (sucursal) {
    // En serie: `leerSucursalesYZonas` puede leer en un savepoint (ver `crearPedido`).
    const datos = await leerSucursalesYZonas(tx);
    const activas = datos.sucursales
      .filter((s) => s.activa)
      .sort((a, b) => a.orden - b.orden || a.slug.localeCompare(b.slug))
      .map((s) => s.slug);
    if (activas.length > 0) {
      const bruta = await leerDisponibilidadBruta(ids, activas, activas[0], tx);
      const pedidas = new Map<string, { id: string; origen: string; qty: number }>();
      for (const l of conStock) {
        const origen = l.aTraerDe ?? sucursal;
        const clave = `${l.id}\u0000${origen}`;
        const previa = pedidas.get(clave);
        pedidas.set(clave, { id: l.id, origen, qty: (previa?.qty ?? 0) + Number(l.qty) });
      }
      const faltan = new Set<string>();
      for (const { id, origen, qty } of pedidas.values()) {
        if (!(id in bruta.stockPorSucursal)) {
          faltan.add(id);
          continue;
        }
        const disponible = disponibleNeto(bruta.stockPorSucursal[id], bruta.reservadoPorSucursal[id], origen);
        if (disponible != null && disponible < qty) faltan.add(id);
      }
      return [...faltan].sort();
    }
  }

  const pedidas = new Map<string, number>();
  for (const l of conStock) pedidas.set(l.id, (pedidas.get(l.id) ?? 0) + Number(l.qty));
  const disponibles = await disponiblesEnTx(tx, ids);
  return ids.filter((id) => {
    if (!disponibles.has(id)) return true; // ya no está en el espejo
    const disponible = disponibles.get(id);
    return disponible != null && disponible < pedidas.get(id)!;
  });
}

/** Líneas del pedido con su regla de campaña, para revalidar las unidades (`validarUnidadesEnTx`). */
export async function lineasDelPedidoEnTx(
  tx: Tx,
  pedidoId: string,
): Promise<{ id: string; qty: number; campaniaReglaId?: string }[]> {
  const filas = await tx
    .select({ id: orderItems.alegraItemId, qty: orderItems.qty, campaniaReglaId: orderItems.campaniaReglaId })
    .from(orderItems)
    .where(eq(orderItems.orderId, pedidoId));
  return filas.map((f) => ({
    id: f.id,
    qty: Number(f.qty),
    ...(f.campaniaReglaId ? { campaniaReglaId: f.campaniaReglaId } : {}),
  }));
}

/** Por qué no se puede retomar el cobro de un pedido que dejó de reservar; null = se puede. */
export type RevalidacionCobro =
  | { sinStock: string[]; motivo?: "unidades_campania" }
  | { cuponNoVigente: true }
  | null;

/**
 * Antes de abrir un cobro en línea de un pedido pendiente (o de pasarlo a un medio lento), DENTRO de la
 * transacción que ya tomó el lock de su fila. Si el pedido está reservando no hay nada que revalidar:
 * sus unidades, su canje y sus unidades de campaña siguen tomados. Si no, en el orden de locks del
 * design (ítems → campaña → cupón): stock (`faltantesDelPedidoEnTx`), unidades de campaña (sin contar
 * al propio pedido) y el canje del cupón (`canjeSigueVigenteEnTx`).
 */
export async function revalidarCobroEnTx(tx: Tx, pedidoId: string): Promise<RevalidacionCobro> {
  const pedido = await reservaYSucursal(tx, pedidoId);
  if (!pedido || pedido.reserva) return null;
  const faltan = await faltantesSinReserva(tx, pedidoId, pedido.sucursal);
  if (faltan.length > 0) return { sinStock: faltan };
  try {
    await validarUnidadesEnTx(tx, await lineasDelPedidoEnTx(tx, pedidoId), pedidoId);
  } catch (err) {
    if (err instanceof UnidadesCampaniaError) return { sinStock: err.ids, motivo: "unidades_campania" };
    throw err;
  }
  if (!(await canjeSigueVigenteEnTx(tx, pedidoId))) return { cuponNoVigente: true };
  return null;
}

/** ¿El pedido está reservando ahora? (`reservaPendienteSql`, con la fila ya bloqueada por quien llama). */
export async function pedidoReservandoEnTx(tx: Tx, pedidoId: string): Promise<boolean> {
  return (await reservaYSucursal(tx, pedidoId))?.reserva === true;
}
