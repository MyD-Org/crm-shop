// Qué avisar de un pedido web según su estado actual y lo que ya se avisó. Puro.
//
// La venta web se avisa al pagarse; si se factura sin haberse marcado pagado (paga al retirar),
// se avisa al facturarse. Cuenta UNA vez en "Hoy". La factura posterior va como línea corta.
// Un pedido avisado que se cancela, o que deja de estar pagado sin factura, se avisa y deja de
// sumar. Es idempotente: con el mismo estado y lo ya avisado, no devuelve nada nuevo.

export interface EstadoPedido {
  pagado: boolean
  cancelado: boolean
  /** Tiene una factura real de Alegra (no la reserva de emisión en curso). */
  facturaReal: boolean
}

export interface VentaPedidoPrevia {
  anulada: boolean
  facturadoAvisado: boolean
}

export type AccionPedido =
  | { tipo: "venta"; estado: "pagada" | "facturada"; yaFacturado: boolean }
  | { tipo: "facturado" }
  | { tipo: "ligar_factura" }
  | { tipo: "cancelar" }

export function decidirPedido(p: EstadoPedido, venta: VentaPedidoPrevia | null): AccionPedido[] {
  if (!venta) {
    if (p.cancelado) return []
    if (p.pagado) {
      return p.facturaReal
        ? [{ tipo: "venta", estado: "pagada", yaFacturado: true }, { tipo: "ligar_factura" }]
        : [{ tipo: "venta", estado: "pagada", yaFacturado: false }]
    }
    if (p.facturaReal) return [{ tipo: "venta", estado: "facturada", yaFacturado: true }, { tipo: "ligar_factura" }]
    return []
  }
  if (venta.anulada) return []
  if (p.cancelado || (!p.pagado && !p.facturaReal)) return [{ tipo: "cancelar" }]
  if (!p.facturaReal) return []
  return venta.facturadoAvisado ? [{ tipo: "ligar_factura" }] : [{ tipo: "ligar_factura" }, { tipo: "facturado" }]
}
