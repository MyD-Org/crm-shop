import { describe, expect, it } from "vitest"
import { hoyBA, mensajeAnulada, mensajeCancelado, mensajeFacturado, mensajeVentaMostrador, mensajeVentaWeb, pesos } from "./mensajes"

const hoy = { cantidad: 5, total: 212400 }

describe("pesos", () => {
  it("separa miles con punto y redondea", () => {
    expect(pesos(212400)).toBe("$212.400")
    expect(pesos(45000.4)).toBe("$45.000")
    expect(pesos(999)).toBe("$999")
    expect(pesos(1234567)).toBe("$1.234.567")
  })
})

describe("hoyBA", () => {
  it("usa la hora de Buenos Aires", () => {
    // 02:00 UTC del 1/12 = 23:00 del 30/11 en Buenos Aires
    expect(hoyBA(new Date("2026-12-01T02:00:00Z"))).toBe("2026-11-30")
  })
})

describe("mensajeVentaMostrador", () => {
  it("arma las cuatro líneas", () => {
    expect(mensajeVentaMostrador({ total: 45000, local: "Mar del Plata", numero: "0003-00000123", cliente: "Juan Pérez", hoy })).toBe(
      "🟢 <b>Venta $45.000</b>\nMostrador · Mar del Plata\nFactura 0003-00000123 · Juan Pérez\nHoy: 5 ventas · $212.400",
    )
  })

  it("sin cliente dice Consumidor final y sin número omite la factura", () => {
    const m = mensajeVentaMostrador({ total: 1, local: "MdP", numero: null, cliente: null, hoy: { cantidad: 1, total: 1 } })
    expect(m).toContain("Consumidor final")
    expect(m).not.toContain("Factura")
    expect(m).toContain("Hoy: 1 venta · $1")
  })

  it("escapa el texto variable", () => {
    expect(mensajeVentaMostrador({ total: 1, local: "<L>", numero: null, cliente: "<x&y>", hoy })).toContain("&lt;x&amp;y&gt;")
  })
})

describe("mensajeVentaWeb", () => {
  it("pagada", () => {
    expect(
      mensajeVentaWeb({
        estado: "pagada",
        total: 62300,
        local: "Mar del Plata",
        numeroPedido: "PED-00001042",
        cliente: "Juan Pérez",
        medio: "Tarjeta o Mercado Pago",
        entrega: "Retiro en el local",
        hoy: { cantidad: 6, total: 274700 },
      }),
    ).toBe(
      "🛒 <b>Venta web $62.300</b> · pagada\nTienda online · Mar del Plata · Pedido PED-00001042\nJuan Pérez · Tarjeta o Mercado Pago · Retiro en el local\nHoy: 6 ventas · $274.700",
    )
  })

  it("facturada y sin datos opcionales", () => {
    const m = mensajeVentaWeb({ estado: "facturada", total: 10, local: "MdP", numeroPedido: "PED-1", cliente: null, medio: null, entrega: null, hoy })
    expect(m.split("\n")[0]).toBe("🛒 <b>Venta web $10</b> · facturada")
    expect(m.split("\n")[2]).toBe("Consumidor final")
  })
})

describe("líneas cortas", () => {
  it("facturado, anulada y cancelado", () => {
    expect(mensajeFacturado("PED-1", "0003-1")).toBe("🧾 Facturado el pedido PED-1 · Factura 0003-1")
    expect(mensajeFacturado("PED-1", null)).toBe("🧾 Facturado el pedido PED-1")
    expect(mensajeAnulada("0003-1", 45000)).toBe("❌ Se anuló la factura 0003-1 · $45.000")
    expect(mensajeAnulada(null, 45000)).toBe("❌ Se anuló una factura · $45.000")
    expect(mensajeCancelado("PED-1", 62300)).toBe("↩️ Se canceló el pedido PED-1 · $62.300")
  })
})
