/**
 * Cuándo un pedido de la tienda "sigue tomando" algo (stock, unidades de campaña, un canje de cupón)
 * y cuándo cuenta como compra hecha. Un solo lugar para que los tres no se separen.
 *
 * - Vivo: no cancelado y pagado, avanzado de estado o pendiente con la reserva viva
 *   (`coalesce(reserva_vence_en, created_at + 24 h) > now()`; `'infinity'` = sin vencimiento).
 * - Comprado: pagado o avanzado de estado (lo que el CRM muestra como "canjeado" y lo que cuenta
 *   para "sólo primera compra").
 */
import { sql, type SQL } from "drizzle-orm";

const ALIAS_RE = /^[a-z_][a-z0-9_]*$/;

function alias(a: string): SQL {
  if (!ALIAS_RE.test(a)) throw new Error(`alias inválido: ${a}`);
  return sql.raw(a);
}

/**
 * Gracia de un pedido con pago en línea (Mercado Pago, Payway) desde que se creó o desde el último
 * cobro iniciado (`pago_iniciado_en`): mientras dura, reserva aunque no tenga intento abierto.
 * Change `pedidos-abandonados`; la regla que lo usa entra con la migración 0053.
 */
export const GRACIA_PAGO_EN_LINEA_MS = 30 * 60_000;

/**
 * Antigüedad máxima de un intento `pendiente` que sostiene la reserva. Es la misma ventana de la
 * reconciliación (`VENTANA_MS` de `pagos/reconciliar.ts`): pasado eso el pago ya no se consulta.
 */
export const VENTANA_INTENTO_RESERVA_MS = 3 * 24 * 60 * 60_000;

/**
 * A qué edad se cancela un pedido en línea abandonado. Es la ventana de cobro (`VENTANA_PAGO_MS` de
 * `pedidos.ts`): pasado eso ya no se puede pagar.
 */
export const CANCELAR_ABANDONADO_MS = 24 * 60 * 60_000;

/**
 * Si un pedido (de cualquier estado vivo, no facturado) está reservando: el mismo paréntesis que las
 * vistas `shop.stock_reservado` y `shop.stock_reservado_sucursal`, sin los estados vivos ni el
 * facturado (eso lo agrega quien lo usa). Tienen que cambiar juntos.
 *
 * Hoy (0028/0025): avanzado de estado, pagado, o pendiente con `reserva_vence_en` (o 24 h) a futuro.
 */
export function reservaPendienteSql(a: string): SQL {
  const o = alias(a);
  return sql`(${o}.estado <> 'pendiente' or ${o}.pago_estado = 'pagado' or coalesce(${o}.reserva_vence_en, ${o}.created_at + interval '24 hours') > now())`;
}

export function pedidoVivoSql(a: string): SQL {
  const o = alias(a);
  return sql`(${o}.estado <> 'cancelado' and ${reservaPendienteSql(a)})`;
}

export function pedidoCompradoSql(a: string): SQL {
  const o = alias(a);
  return sql`(${o}.pago_estado = 'pagado' or ${o}.estado in ('confirmado', 'preparacion', 'en_camino', 'entregado'))`;
}
