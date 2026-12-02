import { describe, expect, it } from "vitest"
import type { AlegraFacturaResumen } from "@/lib/alegra"
import { decidirFactura, type VentaPrevia } from "./factura"

const ahora = new Date("2026-11-30T15:00:00Z") // 12:00 en Buenos Aires
const factura = (o: Partial<AlegraFacturaResumen> = {}): AlegraFacturaResumen => ({
  alegraId: "123",
  numero: "0003-00000123",
  fecha: "2026-11-30",
  total: 45000,
  estado: "open",
  clienteAlegraId: "9",
  clienteNombre: "Juan Pérez",
  ...o,
})
const mostrador: VentaPrevia = { anulada: false, pedidoId: null }
const dePedido: VentaPrevia = { anulada: false, pedidoId: "p-1" }

describe("decidirFactura", () => {
  it("una factura abierta de hoy es venta de mostrador", () => {
    expect(decidirFactura({ evento: "new-invoice", factura: factura(), existente: null, pedidoId: null, ahora })).toEqual({ tipo: "venta_mostrador" })
  })

  it("la de ayer también cuenta (el edit que abre un borrador de anoche)", () => {
    expect(decidirFactura({ evento: "edit-invoice", factura: factura({ fecha: "2026-11-29" }), existente: null, pedidoId: null, ahora }).tipo).toBe(
      "venta_mostrador",
    )
  })

  it("una factura vieja editada no se avisa", () => {
    expect(decidirFactura({ evento: "edit-invoice", factura: factura({ fecha: "2026-11-27" }), existente: null, pedidoId: null, ahora })).toEqual({
      tipo: "nada",
      motivo: "vieja",
    })
  })

  it("un borrador no se avisa", () => {
    expect(decidirFactura({ evento: "new-invoice", factura: factura({ estado: "draft" }), existente: null, pedidoId: null, ahora })).toEqual({
      tipo: "nada",
      motivo: "borrador",
    })
  })

  it("una ya registrada no se repite", () => {
    expect(decidirFactura({ evento: "edit-invoice", factura: factura(), existente: mostrador, pedidoId: null, ahora })).toEqual({
      tipo: "nada",
      motivo: "duplicada",
    })
  })

  it("la factura de un pedido web no es venta de mostrador", () => {
    expect(decidirFactura({ evento: "new-invoice", factura: factura(), existente: null, pedidoId: "p-1", ahora })).toEqual({ tipo: "de_pedido" })
  })

  it("borrar o anular una venta de mostrador avisada se avisa", () => {
    expect(decidirFactura({ evento: "delete-invoice", factura: null, existente: mostrador, pedidoId: null, ahora })).toEqual({ tipo: "anular", avisar: true })
    expect(decidirFactura({ evento: "edit-invoice", factura: factura({ estado: "void" }), existente: mostrador, pedidoId: null, ahora })).toEqual({
      tipo: "anular",
      avisar: true,
    })
  })

  it("anular la factura de un pedido no se avisa (la venta es el pedido)", () => {
    expect(decidirFactura({ evento: "delete-invoice", factura: null, existente: dePedido, pedidoId: null, ahora })).toEqual({ tipo: "anular", avisar: false })
  })

  it("anular algo que nunca se avisó no hace nada", () => {
    expect(decidirFactura({ evento: "delete-invoice", factura: null, existente: null, pedidoId: null, ahora })).toEqual({ tipo: "nada", motivo: "duplicada" })
    expect(decidirFactura({ evento: "delete-invoice", factura: null, existente: { ...mostrador, anulada: true }, pedidoId: null, ahora })).toEqual({
      tipo: "nada",
      motivo: "duplicada",
    })
  })

  it("una factura que Alegra ya no tiene (404) en un edit se trata como anulada", () => {
    expect(decidirFactura({ evento: "edit-invoice", factura: null, existente: mostrador, pedidoId: null, ahora })).toEqual({ tipo: "anular", avisar: true })
  })
})
