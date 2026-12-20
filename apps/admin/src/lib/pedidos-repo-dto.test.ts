import { describe, it, expect } from "vitest"
import { sitioCompraATexto, toPedidoDetalleDto, toReglaEnvioGratisDto, type PedidoItemRow, type PedidoRow } from "./pedidos-repo"

// El DTO del detalle arma cada ítem campo por campo. Acá se fija lo que decide el ROL:
// `costoUnitario` sólo existe con `incluirCosto`; `stockActual` viaja siempre. Datos inventados.

const pedido = {
  id: "00000000-0000-4000-8000-000000000001",
  tenantId: "tenant-a",
  numero: 12,
  estado: "pendiente",
  createdAt: new Date("2026-09-29T12:00:00Z"),
  updatedAt: new Date("2026-09-29T12:00:00Z"),
  contactoNombre: "Carla Compradora",
  contactoTelefono: "+54 11 5555-0100",
  entregaTipo: "retiro",
  pagoMetodo: "a_coordinar",
  pagoEstado: "pendiente",
  subtotal: "1000.00",
  iva: "210.00",
  costoEnvio: "0.00",
  total: "1210.00",
  requiereRevision: false,
  facturadoEn: null,
  reservaVenceEn: null,
} as unknown as PedidoRow

const item = (over: Record<string, unknown> = {}): PedidoItemRow =>
  ({
    id: "i1",
    orderId: pedido.id,
    alegraItemId: "art-1",
    code: "COD-1",
    name: "Producto Uno",
    brand: null,
    qty: "3.000",
    precioUnitario: "100.00",
    ivaPorcentaje: "21.00",
    subtotal: "300.00",
    iva: "63.00",
    total: "363.00",
    aTraerDe: null,
    ...over,
  }) as PedidoItemRow

describe("toPedidoDetalleDto: stock y costo del ítem", () => {
  const conCatalogo = item({ catalogoStock: "7", catalogoCosto: "277.9" })

  it("sin incluirCosto (operator) el ítem trae el stock y NO tiene la clave costoUnitario", () => {
    const [dto] = toPedidoDetalleDto(pedido, [conCatalogo]).items
    expect(dto.stockActual).toBe(7)
    expect(dto).not.toHaveProperty("costoUnitario")
  })

  it("con incluirCosto (admin+) trae el costo como número", () => {
    const [dto] = toPedidoDetalleDto(pedido, [conCatalogo], null, [], null, { incluirCosto: true }).items
    expect(dto).toMatchObject({ stockActual: 7, costoUnitario: 277.9 })
  })

  it("sin dato del espejo (producto fuera del catálogo o fila pelada) da null, nunca 0", () => {
    const [sinJoin, pelado] = toPedidoDetalleDto(
      pedido,
      [item({ catalogoStock: null, catalogoCosto: null }), item({ id: "i2" })],
      null,
      [],
      null,
      { incluirCosto: true },
    ).items
    expect(sinJoin).toMatchObject({ stockActual: null, costoUnitario: null })
    expect(pelado).toMatchObject({ stockActual: null, costoUnitario: null })
  })

  it("trae el stock de cada sucursal como número; sin dato, lista vacía", () => {
    const [con, sin] = toPedidoDetalleDto(pedido, [
      item({
        catalogoStock: "24",
        catalogoStockSucursales: [
          { sucursal: "igz", nombre: "Puerto Iguazú", stock: "0" },
          { sucursal: "mdp", nombre: "Mar del Plata", stock: "24" },
        ],
      }),
      item({ id: "i2", catalogoStockSucursales: null }),
    ]).items
    expect(con).toMatchObject({
      stockActual: 24,
      stockSucursales: [
        { sucursal: "igz", nombre: "Puerto Iguazú", stock: 0 },
        { sucursal: "mdp", nombre: "Mar del Plata", stock: 24 },
      ],
    })
    expect(sin.stockSucursales).toEqual([])
  })

  it("un unitCost no numérico en el raw de Alegra no rompe: queda null", () => {
    const [dto] = toPedidoDetalleDto(pedido, [item({ catalogoStock: "abc", catalogoCosto: "" })], null, [], null, {
      incluirCosto: true,
    }).items
    expect(dto).toMatchObject({ stockActual: null, costoUnitario: null })
  })
})

describe("esPagoManual con medios configurables", () => {
  it("lista fija, o slug manual del tenant; nunca con proveedor de pago", async () => {
    const { esPagoManual } = await import("./pedidos-repo")
    expect(esPagoManual({ pagoMetodo: "efectivo", pagoProveedor: null })).toBe(true)
    expect(esPagoManual({ pagoMetodo: "tarjeta-local", pagoProveedor: null })).toBe(false)
    expect(esPagoManual({ pagoMetodo: "tarjeta-local", pagoProveedor: null }, ["tarjeta-local"])).toBe(true)
    expect(esPagoManual({ pagoMetodo: "tarjeta-local", pagoProveedor: "mobbex" }, ["tarjeta-local"])).toBe(false)
    expect(esPagoManual({ pagoMetodo: "efectivo", pagoProveedor: "modo" })).toBe(false)
  })
})

describe("toPedidoDetalleDto: venta sin stock", () => {
  const snap = { modalidadId: "m1", nombre: "Modalidad 48 h", texto: "Retiro en ~48 h", plazoDias: 2, flujo: "en_linea" }
  it("lleva el snapshot y null en una línea normal o con jsonb roto", () => {
    const [conSnap, normal, roto, sinCampo] = toPedidoDetalleDto(pedido, [
      item({ ventaSinStock: snap }),
      item({ id: "i2", ventaSinStock: null }),
      item({ id: "i3", ventaSinStock: { modalidadId: 5 } }),
      item({ id: "i4" }),
    ]).items
    expect(conSnap.ventaSinStock).toEqual(snap)
    expect(normal.ventaSinStock).toBeNull()
    expect(roto.ventaSinStock).toBeNull()
    expect(sinCampo.ventaSinStock).toBeNull()
  })
})

describe("toPedidoDetalleDto: campaña de precios de la línea", () => {
  it("con campaña trae el precio normal y el nombre; sin campaña, null", () => {
    const [con] = toPedidoDetalleDto(pedido, [item({ precioNormal: "160.00", campaniaNombre: "Black Friday" })]).items
    expect(con).toMatchObject({ precioNormal: 160, campaniaNombre: "Black Friday" })
    const [sin] = toPedidoDetalleDto(pedido, [item()]).items
    expect(sin).toMatchObject({ precioNormal: null, campaniaNombre: null })
  })
})

describe("sitio de compra del pedido", () => {
  it("muestra el dominio sin protocolo ni www", () => {
    expect(sitioCompraATexto("https://www.tienda-a.example")).toBe("tienda-a.example")
    expect(sitioCompraATexto("https://tienda-b.example")).toBe("tienda-b.example")
  })
  it("null si el pedido es anterior o el valor no es un origen válido", () => {
    expect(sitioCompraATexto(null)).toBeNull()
    expect(sitioCompraATexto("no es url")).toBeNull()
    expect(sitioCompraATexto("http://tienda.example")).toBeNull()
  })
  it("viaja en el DTO del detalle", () => {
    expect(toPedidoDetalleDto({ ...pedido, sitioOrigen: "https://tienda-a.example" }, []).sitioCompra).toBe("tienda-a.example")
  })
})

describe("toPedidoDetalleDto: caja de venta de la línea (catalog_datos_envio)", () => {
  it("sin fila de datos de envío (o fila pelada) el ítem trae envio null", () => {
    const [sinFila, pelado] = toPedidoDetalleDto(pedido, [
      item({ envioPesoKg: null, envioPesoOrigen: null, envioAltoCm: null, envioAnchoCm: null, envioLargoCm: null }),
      item({ id: "i2" }),
    ]).items
    expect(sinFila.envio).toBeNull()
    expect(pelado.envio).toBeNull()
  })

  it("lados y peso declarado", () => {
    const [dto] = toPedidoDetalleDto(pedido, [
      item({ envioPesoKg: "1.200", envioPesoOrigen: "declarado", envioAltoCm: "10.00", envioAnchoCm: "20.00", envioLargoCm: "30.00" }),
    ]).items
    expect(dto.envio).toEqual({ pesoKg: 1.2, pesoEstimado: false, ladosCm: [10, 20, 30] })
  })

  it("peso derivado de la caja master queda marcado como estimado", () => {
    const [dto] = toPedidoDetalleDto(pedido, [
      item({ envioPesoKg: "0.500", envioPesoOrigen: "derivado_master", envioAltoCm: null, envioAnchoCm: null, envioLargoCm: null }),
    ]).items
    expect(dto.envio).toEqual({ pesoKg: 0.5, pesoEstimado: true, ladosCm: null })
  })

  it("con dos de tres lados no hay lados", () => {
    const [dto] = toPedidoDetalleDto(pedido, [
      item({ envioPesoKg: null, envioPesoOrigen: null, envioAltoCm: "10.00", envioAnchoCm: "20.00", envioLargoCm: null }),
    ]).items
    expect(dto.envio).toEqual({ pesoKg: null, pesoEstimado: false, ladosCm: null })
  })
})

describe("toReglaEnvioGratisDto: regla de envío gratis congelada (Shop 0053)", () => {
  const snap = { v: 1, id: "r1", nombre: "Mar del Plata", alcance: "localidad", destino: "Mar del Plata — Buenos Aires", minimo: 82644.63 }

  it("lee la snapshot v1", () => {
    expect(toReglaEnvioGratisDto(snap)).toEqual({
      nombre: "Mar del Plata",
      alcance: "localidad",
      destino: "Mar del Plata — Buenos Aires",
      minimo: 82644.63,
    })
    expect(toReglaEnvioGratisDto({ ...snap, minimo: null })?.minimo).toBeNull()
  })

  it("NULL o snapshot inválida → null", () => {
    expect(toReglaEnvioGratisDto(null)).toBeNull()
    expect(toReglaEnvioGratisDto("x")).toBeNull()
    expect(toReglaEnvioGratisDto([snap])).toBeNull()
    expect(toReglaEnvioGratisDto({ ...snap, v: 2 })).toBeNull()
    expect(toReglaEnvioGratisDto({ ...snap, nombre: "  " })).toBeNull()
    expect(toReglaEnvioGratisDto({ ...snap, minimo: "82644.63" })).toBeNull()
    expect(toReglaEnvioGratisDto({ ...snap, minimo: 0 })).toBeNull()
    expect(toReglaEnvioGratisDto({ ...snap, minimo: undefined })).toBeNull()
  })

  it("el detalle la expone; un pedido viejo (sin columna o NULL) da null", () => {
    expect(toPedidoDetalleDto(pedido, []).envioGratisRegla).toBeNull()
    const conRegla = { ...pedido, envioGratisRegla: snap } as unknown as PedidoRow
    expect(toPedidoDetalleDto(conRegla, []).envioGratisRegla?.nombre).toBe("Mar del Plata")
  })
})
