/**
 * ¿El comprador vuelve de Nave al checkout (`/checkout?pedido=<id>&pago=nave`)? Sólo eso: la URL no dice
 * nada del estado del pago (cualquier otro parámetro se ignora). Lo que se muestra sale del sondeo, que
 * consulta a Nave por la intención del pedido (`GET /api/pedidos/[id]/pago`).
 */
export function esRetornoNave(pedidoReintento: string | null, pago: string | string[] | undefined): boolean {
  return pedidoReintento !== null && pago === "nave";
}
