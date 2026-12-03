import { describe, expect, it } from "vitest";
import { mapFilaToProduct } from "./catalog";
import { cotizarItem, itemDesdeEspejo, type FilaEspejo } from "./cotizacion";
import { aplicarEstadoPrecio, precioDeSugerencia } from "./precios-cuenta-estado";
import { mostrarAvisoReingreso } from "./aviso-reingreso-visibilidad";
import { feedGoogleXml } from "./feed-google";
import { aProductoAgente, aProductoResuelto } from "./chat-ia-productos";
import type { Product } from "@/data/products";

/**
 * Producto FUERA de la cuenta de precios de la tienda (`en_cuenta = false`, change
 * `precios-desde-listas-alegra` E5): se trata como sin stock y sin precio en cada superficie pura.
 * La fila trae a propósito precio, campaña, stock y modalidad: aunque la vista los mandara, no se
 * muestran ni se cobran. Con `enCuenta` true o ausente (modo `calculo`, fixtures viejos) nada cambia.
 * Datos inventados.
 */

const CAMPANIA = {
  id: "c1",
  reglaId: "r1",
  inicio: "2026-11-27T03:00:00.000Z",
  fin: "2099-12-01T03:00:00.000Z",
  pct: 20,
  unidades: null,
  precios: [
    { idPriceList: "G", price: 800 },
    { idPriceList: "T", price: 700 },
  ],
};

const fila = {
  alegraId: "mdp:7",
  name: "Reflector LED 50 W",
  code: "REF-50",
  description: "Reflector para exterior",
  brand: "Marca",
  ivaPorcentaje: "21.00",
  prices: [
    { idPriceList: "G", name: "General", price: 1000, main: true },
    { idPriceList: "T", name: "Transferencia", price: 900 },
  ],
  stock: "25",
  categoryName: "Iluminación",
  overlayNombre: null,
  overlayFotos: [{ key: "t/a.jpg", w: 800 }],
  overlayModalidadId: "m1",
  campaniasOnline: [CAMPANIA],
};
const HOST = "media.plataforma.example";
const BASE = `https://${HOST}`;
const MEDIOS = {
  destacado: { slug: "transf", nombre: "Transferencia", idListaPrecios: "T" },
  ficha: [{ slug: "transf", nombre: "Transferencia", idListaPrecios: "T" }],
  campanias: [{ id: "c1", nombre: "Apertura", etiqueta: "AP", fin: CAMPANIA.fin }],
};
const MODALIDAD = { id: "m1", texto: "Modalidad 48 h", plazoDias: 2, flujo: "en_linea" as const };

const mapear = (enCuenta?: boolean | null) =>
  mapFilaToProduct({ ...fila, enCuenta }, undefined, [HOST], BASE, MEDIOS, [MODALIDAD]);

describe("mapFilaToProduct: fuera de cuenta", () => {
  it("sin precio, agotado, sin modalidad, sin medios, cuotas ni campaña; conserva nombre, foto y código", () => {
    const p = mapear(false);
    expect(p.fueraDeCuenta).toBe(true);
    expect(p.price).toBe(0);
    expect(p.precioFinal).toBeUndefined();
    expect(p.stock).toBe("out");
    expect(p.stockQty).toBe(0);
    for (const campo of ["ventaSinStock", "precioMedio", "preciosMedios", "cuotasSinInteres", "campania", "oldPrice", "porCantidad"] as const) {
      expect(p[campo], campo).toBeUndefined();
    }
    expect(p.name).toBe("Reflector LED 50 W");
    expect(p.sku).toBe("REF-50");
    expect(p.images?.[0].url).toBe(`${BASE}/t/a.jpg`);
  });

  it("en cuenta (true, null o ausente): el producto de siempre", () => {
    for (const enCuenta of [true, null, undefined]) {
      const p = mapear(enCuenta);
      expect(p.fueraDeCuenta).toBeUndefined();
      expect(p.price).toBe(800);
      expect(p.campania).toBeDefined();
      expect(p.stock).toBe("in");
    }
  });
});

const filaEspejo: FilaEspejo = {
  alegraId: "mdp:7",
  name: "Reflector LED 50 W",
  code: "REF-50",
  brand: "Marca",
  prices: fila.prices,
  stock: "25",
  ivaPorcentaje: "21.00",
  status: "active",
  categoryName: "Iluminación",
  campanias: [CAMPANIA],
};
const CAMPANIAS = { activas: new Set(["c1"]) } as unknown as Parameters<typeof cotizarItem>[5];

describe("cotización: fuera de cuenta", () => {
  it("la línea queda sin stock, a $0, sin campaña ni venta sin stock (bloquea el pedido)", () => {
    const item = itemDesdeEspejo({ ...filaEspejo, enCuenta: false });
    expect(item.fueraDeCuenta).toBe(true);
    const l = cotizarItem({ id: "mdp:7", qty: 2 }, item, undefined, undefined, { modalidad: MODALIDAD, aPedido: true }, CAMPANIAS);
    expect(l.problema).toBe("sin_stock");
    expect(l.detalle).toBe("Sin stock por el momento.");
    expect(l.precioUnitario).toBe(0);
    expect(l.total).toBe(0);
    expect(l.stockDisponible).toBe(0);
    expect(l.ventaSinStock).toBeUndefined();
    expect(l.campaniaId).toBeUndefined();
    expect(l.sinPrecio).toBeUndefined();
  });

  it("con lista privada no toma el precio privado (sin stock, no 'Consulte')", () => {
    const l = cotizarItem({ id: "mdp:7", qty: 1 }, itemDesdeEspejo({ ...filaEspejo, enCuenta: false }), undefined, 500);
    expect(l.problema).toBe("sin_stock");
    expect(l.precioUnitario).toBe(0);
    expect(l.sinPrecio).toBeUndefined();
  });

  it("inactivo sigue diciendo que ya no está disponible", () => {
    const l = cotizarItem({ id: "mdp:7", qty: 1 }, itemDesdeEspejo({ ...filaEspejo, status: "inactive", enCuenta: false }));
    expect(l.problema).toBe("inactivo");
  });

  it("en cuenta: la línea de siempre", () => {
    const item = itemDesdeEspejo({ ...filaEspejo, enCuenta: true });
    expect(item.fueraDeCuenta).toBeUndefined();
    const l = cotizarItem({ id: "mdp:7", qty: 1 }, item);
    expect(l.problema).toBeUndefined();
    expect(l.precioUnitario).toBe(1000);
  });
});

const fuera: Product = mapear(false);

describe("superficies del navegador y de terceros: fuera de cuenta", () => {
  it("el precio de la cuenta (lista privada) no se le aplica: ni privado, ni Consulte, ni marcador", () => {
    const privado = { price: 500, precioFinal: 605 };
    expect(aplicarEstadoPrecio(fuera, { tipo: "privado", precio: privado as never })).toBe(fuera);
    expect(aplicarEstadoPrecio(fuera, { tipo: "consulte" })).toBe(fuera);
    expect(aplicarEstadoPrecio(fuera, { tipo: "pendiente" })).toBe(fuera);
  });

  it("desplegable de la búsqueda: «Sin stock» en vez del precio; en cuenta, lo de siempre", () => {
    expect(precioDeSugerencia(fuera)).toEqual({ tipo: "sin_stock" });
    expect(precioDeSugerencia(mapear(true))).toEqual({ tipo: "precio", valor: 968 });
    expect(precioDeSugerencia({ price: 0, precioCuenta: "consulte" })).toEqual({ tipo: "consulte" });
  });

  it("no ofrece el aviso de reingreso", () => {
    expect(mostrarAvisoReingreso({ habilitado: true, producto: fuera, noComprable: false })).toBe(false);
    // Control: un agotado en cuenta, sí.
    const agotado = { stock: "out" as const, stockQty: 0 };
    expect(mostrarAvisoReingreso({ habilitado: true, producto: agotado, noComprable: false })).toBe(true);
  });

  it("queda fuera del feed de Google", () => {
    const enCuenta = mapear(true);
    const xml = feedGoogleXml([fuera, { ...enCuenta, id: "8" }], "https://tienda.cliente.example");
    expect(xml).toContain("<g:id>8</g:id>");
    expect(xml).not.toContain("mdp:7");
  });

  it("chat IA: la card no lleva precio y no está disponible; el agente lo ve sin stock", () => {
    const card = aProductoResuelto(fuera);
    expect(card.price).toBeUndefined();
    expect(card.priceNote).toBeUndefined();
    expect(card.available).toBe(false);
    expect(aProductoAgente(fuera).stock).toBe("sin stock");
  });
});
