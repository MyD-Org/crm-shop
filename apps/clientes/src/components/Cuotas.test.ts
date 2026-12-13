import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CuotasCard } from "./CuotasCard";
import { CuotasLinea } from "./CuotasLinea";
import { MediosDePagoDetalle } from "./MediosDePagoDetalle";
import type { OpcionCuotas } from "@/lib/cuotas-sin-interes";

/** Render estático (sin jsdom, ver vitest.config.ts): verifica QUÉ se muestra. */
const texto = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

const opcion = (p: Partial<OpcionCuotas> = {}): OpcionCuotas => ({
  cuotas: 6,
  total: 120000,
  montoCuota: 20000,
  sinInteres: true,
  ...p,
});

describe("CuotasLinea (card y ficha)", () => {
  it("siempre sin interés", () => {
    expect(texto(renderToStaticMarkup(createElement(CuotasLinea, { opcion: opcion() })))).toBe(
      "6 cuotas sin interés de $ 20.000,00",
    );
  });

  it("sin opción → nada", () => {
    expect(renderToStaticMarkup(createElement(CuotasLinea, { opcion: null }))).toBe("");
  });

  it("tamaño sm (card) es más chico que el default", () => {
    expect(renderToStaticMarkup(createElement(CuotasLinea, { opcion: opcion(), tamano: "sm" }))).toContain("text-xs");
    expect(renderToStaticMarkup(createElement(CuotasLinea, { opcion: opcion() }))).toContain("text-sm");
  });
});

describe("CuotasCard (slot installments de ProductCard)", () => {
  it("sólo la línea de cuotas, sin bloque propio", () => {
    const html = renderToStaticMarkup(createElement(CuotasCard, { opcion: opcion() }));
    expect(texto(html)).toBe("6 cuotas sin interés de $ 20.000,00");
    expect(html.startsWith("<span")).toBe(true);
  });

  it("sin opción → nada", () => {
    expect(renderToStaticMarkup(createElement(CuotasCard, { opcion: null }))).toBe("");
  });
});

describe("MediosDePagoDetalle (modal de la ficha)", () => {
  const html = renderToStaticMarkup(
    createElement(MediosDePagoDetalle, {
      precioContado: 121000,
      opciones: [
        opcion({ cuotas: 3, total: 100, montoCuota: 33.34 }),
        opcion({ cuotas: 6, total: 120000, montoCuota: 20000 }),
      ],
    }),
  );
  const t = texto(html);

  it("las filas de cuotas muestran solo el monto: «Total» queda para lectores de pantalla", () => {
    expect(html).not.toMatch(/text-xs text-muted">Total/);
    expect(html).toContain('<span class="sr-only">Total </span>');
  });

  it("un solo bloque \"Tarjeta de crédito o débito\", sin nombrar al procesador, y 1 pago a precio contado", () => {
    expect(t).toContain("Tarjeta de crédito o débito");
    expect(t).not.toMatch(/Mercado Pago|Payway/);
    expect(html.match(/<section/g)).toHaveLength(1);
    expect(t.match(/1 pago Precio contado/g)).toHaveLength(1);
    expect(t).toContain("$ 121.000,00");
  });

  it("cada cantidad sin interés con su total; no hay CFT, TEA ni recargo", () => {
    expect(t).toContain("6 cuotas de $ 20.000,00 Sin interés");
    expect(t).toContain("$ 120.000,00");
    expect(t).not.toMatch(/CFT|TEA|recargo|con interés/i);
  });

  it("el monto por cuota va redondeado hacia arriba, sin aclarar la primera cuota", () => {
    expect(t).toContain("3 cuotas de $ 33,34");
    expect(t).not.toContain("la primera");
  });

  it("sección con encabezado accesible", () => {
    expect(html).toContain('aria-labelledby="medio-cuotas"');
    expect(html).toContain('id="medio-cuotas"');
  });
});

describe("MediosDePagoDetalle con cuotas que el producto no alcanza", () => {
  const html = renderToStaticMarkup(
    createElement(MediosDePagoDetalle, {
      precioContado: 121000,
      opciones: [opcion({ cuotas: 3, total: 100, montoCuota: 33.34 })],
      noAlcanzadas: [
        { cuotas: 6, minimo: 90000 },
        { cuotas: 12, minimo: 200000 },
      ],
    }),
  );
  const t = texto(html);

  it("texto con el mínimo y sin monto por cuota, atenuadas y después de las alcanzadas", () => {
    expect(t).toContain("6 cuotas sin interés en compras desde $ 90.000");
    expect(t).toContain("12 cuotas sin interés en compras desde $ 200.000");
    expect(t).not.toMatch(/6 cuotas de/);
    expect(html.match(/data-no-alcanzada/g)).toHaveLength(2);
    expect(html.indexOf("3 cuotas de")).toBeLessThan(html.indexOf("data-no-alcanzada"));
    expect(html).toContain("text-muted");
  });
});

describe("MediosDePagoDetalle con el carrito", () => {
  const props = {
    precioContado: 5000,
    opciones: [opcion({ cuotas: 6, total: 5382.06, montoCuota: 897.01 })],
    noAlcanzadas: [
      { cuotas: 8, minimo: 30000 },
      { cuotas: 12, minimo: 90000 },
    ],
  };

  it("el nivel que alcanza con el carrito pasa a ser una fila de cuotas con el monto del producto y la nota del mínimo", () => {
    const html = renderToStaticMarkup(
      createElement(MediosDePagoDetalle, { ...props, conCarrito: { cuotas: 8, total: 15113.84, montoCuota: 1889.23 } }),
    );
    const t = texto(html);
    expect(t).toContain("8 cuotas de $ 1.889,23 Sin interés En compras desde $ 30.000");
    expect(t).not.toContain("8 cuotas sin interés en compras desde");
    expect(t).toContain("12 cuotas sin interés en compras desde $ 90.000");
    expect(html.match(/data-no-alcanzada/g)).toHaveLength(1);
    expect(html.indexOf("6 cuotas de")).toBeLessThan(html.indexOf("8 cuotas de"));
  });

  it("sin carrito, la fila queda atenuada con el mínimo sin ,00", () => {
    const t = texto(renderToStaticMarkup(createElement(MediosDePagoDetalle, props)));
    expect(t).toContain("8 cuotas sin interés en compras desde $ 30.000");
    expect(t).not.toContain("30.000,00");
    expect(t).not.toContain("Le faltan");
  });
});

describe("MediosDePagoDetalle con débito a otro precio", () => {
  const props = {
    precioContado: 121000,
    opciones: [opcion({ cuotas: 6, total: 120000, montoCuota: 20000 })],
  };
  const html = renderToStaticMarkup(
    createElement(MediosDePagoDetalle, { ...props, preciosForma: { debito: 110000, credito: 121000 } }),
  );
  const t = texto(html);

  it("se divide en dos bloques: débito con 1 pago y crédito con 1 pago y cuotas", () => {
    expect(html.match(/<section/g)).toHaveLength(2);
    expect(t).not.toContain("Tarjeta de crédito o débito");
    expect(t).not.toContain("Precio contado");
    expect(t).toContain("Tarjeta de débito 1 pago $ 110.000,00");
    expect(t).toContain("Tarjeta de crédito 1 pago $ 121.000,00 6 cuotas de $ 20.000,00");
    expect(t.indexOf("Tarjeta de débito")).toBeLessThan(t.indexOf("Tarjeta de crédito"));
  });

  it("el débito no lleva cuotas", () => {
    const debito = html.slice(0, html.indexOf("medio-cuotas"));
    expect(debito).not.toContain("cuotas de");
  });

  it("sin precios por forma queda igual que antes", () => {
    const base = renderToStaticMarkup(createElement(MediosDePagoDetalle, props));
    expect(renderToStaticMarkup(createElement(MediosDePagoDetalle, { ...props, preciosForma: null }))).toBe(base);
    expect(texto(base)).toContain("Tarjeta de crédito o débito 1 pago Precio contado $ 121.000,00");
  });
});

describe("MediosDePagoDetalle con crédito en 1 pago a otro precio (change credito-un-pago)", () => {
  const props = {
    precioContado: 121000,
    opciones: [opcion({ cuotas: 6, total: 121000, montoCuota: 20166.67 })],
  };
  const html = renderToStaticMarkup(
    createElement(MediosDePagoDetalle, { ...props, preciosForma: { debito: 110000, credito: 121000, credito1Pago: 115000 } }),
  );
  const t = texto(html);

  it("tres bloques: débito, crédito en 1 pago y crédito en cuotas (sin 1 pago)", () => {
    expect(html.match(/<section/g)).toHaveLength(3);
    expect(t).toContain("Tarjeta de débito 1 pago $ 110.000,00");
    expect(t).toContain("Crédito en 1 pago 1 pago $ 115.000,00");
    expect(t).toContain("Crédito en cuotas 6 cuotas de $ 20.166,67");
    expect(t).not.toContain("Tarjeta de crédito");
    expect(t.indexOf("Crédito en 1 pago")).toBeLessThan(t.indexOf("Crédito en cuotas"));
  });

  it("sin cuotas sin interés que mostrar, no hay bloque de crédito en cuotas", () => {
    const sin = texto(
      renderToStaticMarkup(
        createElement(MediosDePagoDetalle, { precioContado: 121000, opciones: [], preciosForma: { debito: 121000, credito: 121000, credito1Pago: 115000 } }),
      ),
    );
    expect(sin).toContain("Crédito en 1 pago 1 pago $ 115.000,00");
    expect(sin).not.toContain("Crédito en cuotas");
  });
});

describe("MediosDePagoDetalle con medios sin cobro en línea", () => {
  const base = { precioContado: 121000, opciones: [opcion({ cuotas: 3, total: 100, montoCuota: 33.34 })] };

  it("suma un bloque por medio (título y una fila 1 pago con su precio), sin subtítulo", () => {
    const t = texto(
      renderToStaticMarkup(
        createElement(MediosDePagoDetalle, {
          ...base,
          mediosOffline: [{ slug: "transferencia", nombre: "Transferencia bancaria", precioFinal: 108900 }],
        }),
      ),
    );
    expect(t).toContain("Tarjeta de crédito o débito");
    expect(t).toContain("Transferencia bancaria 1 pago $ 108.900");
    expect(t).not.toContain("Transferencia bancaria 1 pago Precio");
  });

  it("sin medios offline queda igual que hoy", () => {
    const a = renderToStaticMarkup(createElement(MediosDePagoDetalle, base));
    const b = renderToStaticMarkup(createElement(MediosDePagoDetalle, { ...base, mediosOffline: [] }));
    expect(b).toBe(a);
  });
});
