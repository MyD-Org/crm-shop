import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { Product } from "@/data/products";
import { DEFAULTS_HOME } from "@/data/home-defaults";

vi.mock("@/context/CartContext", () => ({ useCart: () => ({ items: [], addItem: vi.fn(), addItems: vi.fn() }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/hooks/usePreciosCuenta", () => ({ usePreciosCuenta: () => new Map() }));
vi.mock("@/components/TarjetaProductoCarrusel", () => ({
  TarjetaProductoCarrusel: ({ producto }: { producto: Product }) => <div data-card={producto.id}>{producto.name}</div>,
}));

import { CombosVista } from "./CombosVista";
import { OfertaSemanaVista } from "./OfertaSemanaVista";
import { PuertasHome } from "./PuertasHome";
import { ReelsVista } from "./ReelsVista";
import { RegalosVista } from "./RegalosVista";

const transf = { slug: "transferencia", nombre: "Transferencia" };
const prod = (o: Partial<Product> & { id: string }): Product =>
  ({
    name: `Producto ${o.id}`,
    brand: "KING",
    price: 35000,
    precioFinal: 42350,
    stock: "in",
    images: [{ url: `https://media.example/${o.id}.webp` }],
    ...o,
  }) as Product;

describe("oferta de la semana", () => {
  const variantes = [
    { etiqueta: "100 W", producto: prod({ id: "100", precioMedio: { ...transf, price: 28000, precioFinal: 33880 } }) },
    { etiqueta: "150 W", producto: prod({ id: "150" }) },
  ];

  it("título con acento, pastillas por variante, precio con el medio y Comprar ahora", () => {
    const html = renderToStaticMarkup(<OfertaSemanaVista contenido={DEFAULTS_HOME.ofertaSemana} variantes={variantes} />);
    expect(html).toContain("UFO King");
    expect(html).toContain("100 W");
    expect(html).toContain("150 W");
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain("con Transferencia");
    expect(html).toContain("Comprar ahora");
    expect(html).toContain("Agregar al carrito");
    expect(html).toContain('href="/producto/100"');
  });

  it("sin video muestra la foto del producto, y con video el reproductor", () => {
    const sin = renderToStaticMarkup(<OfertaSemanaVista contenido={DEFAULTS_HOME.ofertaSemana} variantes={variantes} />);
    expect(sin).not.toContain("<video");
    const con = renderToStaticMarkup(
      <OfertaSemanaVista contenido={{ ...DEFAULTS_HOME.ofertaSemana, video: "https://media.example/v.mp4" }} variantes={variantes} />,
    );
    expect(con).toContain("<video");
    expect(con).toContain("Activar el sonido");
  });

  it("con fecha de fin, la cuenta regresiva", () => {
    const html = renderToStaticMarkup(
      <OfertaSemanaVista contenido={{ ...DEFAULTS_HOME.ofertaSemana, hasta: "2099-01-01T00:00:00-03:00" }} variantes={variantes} />,
    );
    expect(html).toContain('role="timer"');
  });
});

describe("combos", () => {
  it("total, productos del combo y un solo botón para agregarlo entero", () => {
    const lampara = prod({ id: "l", name: "Lámpara de emergencia", price: 8000, precioFinal: 9680 });
    const html = renderToStaticMarkup(
      <CombosVista contenido={DEFAULTS_HOME.combos} combos={[{ titulo: "Kit de 3 lámparas", eyebrow: "Para los cortes", lineas: [{ producto: lampara, cantidad: 3 }] }]} />,
    );
    expect(html).toContain("Kit de 3 lámparas");
    expect(html).toContain("3 productos");
    expect(html).toContain("3 ×");
    expect(html).toContain("Agregar combo");
  });
});

describe("regalos", () => {
  it("pestañas por presupuesto y las cards del catálogo del primer rango", () => {
    const html = renderToStaticMarkup(
      <RegalosVista
        contenido={{ ...DEFAULTS_HOME.regalos, eyebrow: "Faltan 18 días para Navidad" }}
        rangos={[
          { etiqueta: "Hasta $ 30.000", productos: [prod({ id: "a" })] },
          { etiqueta: "Más de $ 30.000", productos: [prod({ id: "b" })] },
        ]}
      />,
    );
    expect(html).toContain("Faltan 18 días para Navidad");
    expect(html).toContain('role="tab"');
    expect(html).toContain('data-card="a"');
    expect(html).not.toContain('data-card="b"');
  });
});

describe("videos de Instagram", () => {
  it("historias, video y el producto con su botón para agregar", () => {
    const html = renderToStaticMarkup(
      <ReelsVista
        contenido={DEFAULTS_HOME.reels}
        reels={[
          { video: "https://media.example/1.mp4", etiqueta: "Galpón", producto: prod({ id: "1", name: "GALPONERA UFO 100W" }) },
          { video: "https://media.example/2.mp4", etiqueta: "Local", producto: null },
        ]}
      />,
    );
    expect(html).toContain('aria-label="Historias"');
    expect(html).toContain("Galpón");
    expect(html).toMatch(/aria-label="Agregar [^"]+ al carrito"/);
    expect(html.match(/<video/g)).toHaveLength(2);
  });
});

describe("entradas por tipo de cliente", () => {
  it("una tarjeta por entrada, la oscura con el color de marca", () => {
    const html = renderToStaticMarkup(<PuertasHome contenido={DEFAULTS_HOME.puertas} />);
    expect(html).toContain("Para tu casa");
    expect(html).toContain("Para el gremio");
    expect(html).toContain("bg-primary");
  });

  it("sin entradas no se dibuja", () => {
    expect(renderToStaticMarkup(<PuertasHome contenido={{ items: [] }} />)).toBe("");
  });
});
