import { describe, expect, it } from "vitest"
import { decidirPedido } from "./pedido"

const est = (o: Partial<{ pagado: boolean; cancelado: boolean; facturaReal: boolean }> = {}) => ({
  pagado: false,
  cancelado: false,
  facturaReal: false,
  ...o,
})
const avisada = { anulada: false, facturadoAvisado: false }

describe("decidirPedido", () => {
  it("un pedido recién pagado es venta pagada", () => {
    expect(decidirPedido(est({ pagado: true }), null)).toEqual([{ tipo: "venta", estado: "pagada", yaFacturado: false }])
  })

  it("un pedido pendiente sin factura no avisa nada", () => {
    expect(decidirPedido(est(), null)).toEqual([])
  })

  it("facturado sin pago (paga al retirar) es venta facturada y queda ligado", () => {
    expect(decidirPedido(est({ facturaReal: true }), null)).toEqual([
      { tipo: "venta", estado: "facturada", yaFacturado: true },
      { tipo: "ligar_factura" },
    ])
  })

  it("pagado y facturado antes de enterarnos: una sola venta, sin línea aparte de facturado", () => {
    expect(decidirPedido(est({ pagado: true, facturaReal: true }), null)).toEqual([
      { tipo: "venta", estado: "pagada", yaFacturado: true },
      { tipo: "ligar_factura" },
    ])
  })

  it("la misma venta no se repite", () => {
    expect(decidirPedido(est({ pagado: true }), avisada)).toEqual([])
  })

  it("se factura después del pago: línea de facturado una vez", () => {
    expect(decidirPedido(est({ pagado: true, facturaReal: true }), avisada)).toEqual([{ tipo: "ligar_factura" }, { tipo: "facturado" }])
    expect(decidirPedido(est({ pagado: true, facturaReal: true }), { ...avisada, facturadoAvisado: true })).toEqual([{ tipo: "ligar_factura" }])
  })

  it("venta facturada que después se paga no vuelve a sumar", () => {
    expect(decidirPedido(est({ pagado: true, facturaReal: true }), { anulada: false, facturadoAvisado: true })).toEqual([{ tipo: "ligar_factura" }])
  })

  it("cancelado o despagado sin factura se cancela", () => {
    expect(decidirPedido(est({ pagado: true, cancelado: true }), avisada)).toEqual([{ tipo: "cancelar" }])
    expect(decidirPedido(est(), avisada)).toEqual([{ tipo: "cancelar" }])
  })

  it("un pedido cancelado nunca avisado no avisa", () => {
    expect(decidirPedido(est({ pagado: true, cancelado: true }), null)).toEqual([])
  })

  it("una venta ya anulada no hace nada más", () => {
    expect(decidirPedido(est({ cancelado: true }), { anulada: true, facturadoAvisado: false })).toEqual([])
  })
})
