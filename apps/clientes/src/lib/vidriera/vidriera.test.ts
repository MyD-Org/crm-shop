import { describe, expect, it } from "vitest";
import type { Product } from "@/data/products";
import {
  buscarPorSku,
  diasHasta,
  lineaCarrito,
  partesPrecio,
  porSku,
  repartirPorRangos,
  resolverCombo,
  restante,
  skusUnicos,
  sugerenciaEnvioGratis,
  textoConDias,
  totalCombo,
  videosConProducto,
  vigente,
} from "./vidriera";

const prod = (o: Partial<Product> & { id: string }): Product =>
  ({ name: `Producto ${o.id}`, brand: "Marca", price: 1000, stock: "in", ...o }) as Product;

/** El formato de pesos separa el signo con un espacio duro (Intl): se compara con uno común. */
const llano = (t: string) => t.replace(/\u00a0/g, " ");

// 6 de diciembre de 2026, 20:00 en Argentina (23:00 UTC).
const AHORA = Date.parse("2026-12-06T23:00:00Z");

describe("vidriera: SKUs y productos", () => {
  it("normaliza, descarta vacíos y repetidos y respeta el orden", () => {
    expect(skusUnicos([" khb-100 ", "KHB-100", undefined, "", "abc"])).toEqual(["KHB-100", "ABC"]);
  });

  it("encuentra un producto por su SKU o por el código de una variante agrupada", () => {
    const modelo = prod({ id: "1", sku: "PANEL", codigosElegidos: ["PANEL-FRIO", "PANEL-CALIDO"] });
    const mapa = porSku([modelo, prod({ id: "2", sku: "otro" })]);
    expect(buscarPorSku(mapa, "panel-calido")?.id).toBe("1");
    expect(buscarPorSku(mapa, "OTRO")?.id).toBe("2");
    expect(buscarPorSku(mapa, undefined)).toBeUndefined();
  });

  it("arma la línea del carrito como la card: nombre con la opción, foto y fin de la campaña", () => {
    const p = prod({ id: "9", name: "Panel 18W", opcion: "Frío", images: [{ url: "https://media.example/p.webp" }] } as Partial<Product> & { id: string });
    expect(lineaCarrito(p)).toEqual({ id: "9", name: "Panel 18W / Frío", brand: "Marca", price: 1000, image: "https://media.example/p.webp" });
  });
});

describe("vidriera: fechas", () => {
  it("sin fecha de fin sigue vigente; pasada la fecha, no", () => {
    expect(vigente(undefined, AHORA)).toBe(true);
    expect(vigente("2026-12-10T23:59:00-03:00", AHORA)).toBe(true);
    expect(vigente("2026-12-01T00:00:00-03:00", AHORA)).toBe(false);
  });

  it("calcula lo que falta para el fin", () => {
    expect(restante("2026-12-08T01:30:15Z", AHORA)).toEqual({ dias: 1, horas: 2, minutos: 30, segundos: 15 });
    expect(restante("2026-12-01T00:00:00Z", AHORA)).toBeNull();
  });

  it("cuenta los días de calendario en hora argentina", () => {
    expect(diasHasta("2026-12-24", AHORA)).toBe(18);
    // A las 22 h de Argentina del 23 ya es 24 en UTC: igual falta 1 día.
    expect(diasHasta("2026-12-24", Date.parse("2026-12-24T01:00:00Z"))).toBe(1);
    expect(diasHasta("24/12", AHORA)).toBeNull();
  });

  it("reemplaza {dias} con plural, singular y sin frase cuando ya pasó", () => {
    expect(textoConDias("Faltan {dias} para Navidad", "2026-12-24", AHORA)).toBe("Faltan 18 días para Navidad");
    expect(textoConDias("Faltan {dias} para Navidad", "2026-12-07", AHORA)).toBe("Falta 1 día para Navidad");
    expect(textoConDias("Faltan {dias} para Navidad", "2026-12-06", AHORA)).toBeUndefined();
    expect(textoConDias("Ideas para regalar", undefined, AHORA)).toBe("Ideas para regalar");
  });
});

describe("vidriera: precios", () => {
  it("separa los centavos del entero", () => {
    const a = partesPrecio(43153.92);
    expect([llano(a.entero), a.centavos]).toEqual(["$ 43.153", "92"]);
    const b = partesPrecio(1000);
    expect([llano(b.entero), b.centavos]).toEqual(["$ 1.000", null]);
  });

  it("reparte por rangos de precio visible y no devuelve rangos vacíos", () => {
    const a = prod({ id: "a", price: 8000, precioFinal: 9680 });
    const b = prod({ id: "b", price: 40000, precioFinal: 48400 });
    const c = prod({ id: "c", price: 90000, precioFinal: 108900 });
    const rangos = repartirPorRangos([a, b, c], [30000, 80000]);
    expect(rangos.map((r) => llano(r.etiqueta))).toEqual(["Hasta $ 30.000", "$ 30.000 a $ 80.000", "Más de $ 80.000"]);
    expect(rangos.map((r) => r.productos.map((p) => p.id))).toEqual([["a"], ["b"], ["c"]]);
    expect(repartirPorRangos([a], [30000, 80000]).map((r) => llano(r.etiqueta))).toEqual(["Hasta $ 30.000"]);
    expect(repartirPorRangos([a, c], []).map((r) => r.etiqueta)).toEqual(["Todos"]);
  });
});

describe("vidriera: combos", () => {
  const transf = { slug: "transferencia", nombre: "Transferencia" };
  const lampara = prod({ id: "l", sku: "LAMP", price: 8000, precioFinal: 9680, precioMedio: { ...transf, price: 6500, precioFinal: 7865 }, porCantidad: { minimo: 3, pct: 12, etiqueta: "Llevando 3" } });
  const guirnalda = prod({ id: "g", sku: "GUIR", price: 30000, precioFinal: 36300, precioMedio: { ...transf, price: 24375, precioFinal: 29493.75 } });

  it("se ofrece sólo entero: si falta un producto o uno no se vende, no hay combo", () => {
    const mapa = porSku([lampara, guirnalda, prod({ id: "x", sku: "SIN", stock: "out" })]);
    expect(resolverCombo([{ sku: "lamp", cantidad: 3 }], mapa)?.map((l) => l.cantidad)).toEqual([3]);
    expect(resolverCombo([{ sku: "LAMP", cantidad: 1 }, { sku: "NO-EXISTE", cantidad: 1 }], mapa)).toBeNull();
    expect(resolverCombo([{ sku: "SIN", cantidad: 1 }], mapa)).toBeNull();
    expect(resolverCombo([], mapa)).toBeNull();
  });

  it("suma como el carrito: precio visible por cantidad, con el descuento por cantidad si alcanza", () => {
    const t = totalCombo([{ producto: lampara, cantidad: 3 }]);
    expect(t.total).toBeCloseTo(9680 * 3 * 0.88, 2);
    expect(t.sinDescuento).toBeCloseTo(9680 * 3, 2);
    expect(t.totalMedio).toBeCloseTo(7865 * 3 * 0.88, 2);
    expect(t.medio).toBe("Transferencia");
    expect(t.unidades).toBe(3);
  });

  it("sin descuento no tacha; sin precio con el medio en algún producto, no muestra el total del medio", () => {
    const t = totalCombo([
      { producto: guirnalda, cantidad: 1 },
      { producto: prod({ id: "v", price: 6000, precioFinal: 7260 }), cantidad: 8 },
    ]);
    expect(t.total).toBe(36300 + 7260 * 8);
    expect(t.sinDescuento).toBeNull();
    expect(t.totalMedio).toBeNull();
    expect(t.medio).toBeNull();
  });
});

describe("vidriera: sugerencia para el envío gratis", () => {
  const candidatos = [
    prod({ id: "chico", price: 4000 }),
    prod({ id: "justo", price: 12500 }),
    prod({ id: "mejor", price: 11000 }),
    prod({ id: "caro", price: 90000 }),
    prod({ id: "agotado", price: 10500, stock: "out" }),
  ];

  it("el más barato que cubre lo que falta, con stock y fuera del carrito", () => {
    expect(sugerenciaEnvioGratis(10000, candidatos, new Set())?.id).toBe("mejor");
    expect(sugerenciaEnvioGratis(10000, candidatos, new Set(["mejor"]))?.id).toBe("justo");
  });

  it("con Transferencia, tiene que cubrir lo que falta también con el precio de ese medio", () => {
    const conMedio = prod({ id: "medio", price: 11000, precioMedio: { slug: "transferencia", nombre: "Transferencia", price: 9000 } });
    expect(sugerenciaEnvioGratis(10000, [conMedio, prod({ id: "justo", price: 12500 })], new Set())?.id).toBe("justo");
  });

  it("no sugiere algo que no alcanza ni algo que cuesta más del triple de lo que falta", () => {
    expect(sugerenciaEnvioGratis(20000, candidatos, new Set())).toBeNull();
    expect(sugerenciaEnvioGratis(0, candidatos, new Set())).toBeNull();
  });
});

describe("vidriera: videos con producto", () => {
  const mapa = porSku([
    prod({ id: "1", sku: "CON-STOCK" }),
    prod({ id: "2", sku: "SIN-STOCK", stock: "out" }),
    prod({ id: "3", sku: "A-PEDIDO", stock: "out", ventaSinStock: { id: "m1", texto: "A pedido", plazoDias: null, flujo: "a_confirmar" } }),
    prod({ id: "4", sku: "SIN-PRECIO", price: 0 }),
  ]);

  it("muestra el video con su producto vendible y el video sin producto", () => {
    const r = videosConProducto([{ video: "/a.mp4", sku: "CON-STOCK" }, { video: "/b.mp4" }], mapa);
    expect(r.map((v) => [v.video, v.productos.map((p) => p.id)])).toEqual([
      ["/a.mp4", ["1"]],
      ["/b.mp4", []],
    ]);
  });

  it("con varios productos muestra los vendibles en orden y saca el video solo si no queda ninguno", () => {
    const r = videosConProducto(
      [
        { video: "/varios.mp4", skus: ["SIN-STOCK", "A-PEDIDO", "CON-STOCK", "CON-STOCK"] },
        { video: "/ninguno.mp4", skus: ["SIN-STOCK", "NO-EXISTE"] },
        { video: "/manda-skus.mp4", sku: "SIN-STOCK", skus: ["CON-STOCK"] },
      ],
      mapa,
    );
    expect(r.map((v) => [v.video, v.productos.map((p) => p.id)])).toEqual([
      ["/varios.mp4", ["3", "1"]],
      ["/manda-skus.mp4", ["1"]],
    ]);
  });

  it("saca el video cuyo producto no se puede vender (sin stock, sin precio o inexistente)", () => {
    const r = videosConProducto(
      [
        { video: "/sin-stock.mp4", sku: "SIN-STOCK" },
        { video: "/sin-precio.mp4", sku: "SIN-PRECIO" },
        { video: "/borrado.mp4", sku: "NO-EXISTE" },
        { video: "/a-pedido.mp4", sku: "A-PEDIDO" },
      ],
      mapa,
    );
    expect(r.map((v) => v.video)).toEqual(["/a-pedido.mp4"]);
  });
});
