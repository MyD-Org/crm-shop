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

// Contenido de ejemplo de cada sección: los defaults del código arrancan vacíos y ocultos.
const OFERTA = { ...DEFAULTS_HOME.ofertaSemana, titulo: "Galponeras *UFO King*", variantes: [] };
const PUERTAS = {
  items: [
    { titulo: "Para tu casa", imagen: "/images/deco-velador.webp", href: "/catalogo" },
    { titulo: "Para el gremio", imagen: "/images/prod-panel-warm.webp", href: "/catalogo", oscura: true },
  ],
};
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
    const html = renderToStaticMarkup(<OfertaSemanaVista contenido={OFERTA} variantes={variantes} />);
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
    const sin = renderToStaticMarkup(<OfertaSemanaVista contenido={OFERTA} variantes={variantes} />);
    expect(sin).not.toContain("<video");
    const con = renderToStaticMarkup(
      <OfertaSemanaVista contenido={{ ...OFERTA, video: "https://media.example/v.mp4" }} variantes={variantes} />,
    );
    expect(con).toContain("<video");
    expect(con).toContain("Activar el sonido");
  });

  it("con fecha de fin, la cuenta regresiva", () => {
    const html = renderToStaticMarkup(
      <OfertaSemanaVista contenido={{ ...OFERTA, hasta: "2099-01-01T00:00:00-03:00" }} variantes={variantes} />,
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

  it("la foto de fondo y el texto del botón son del comercio", () => {
    const rangos = [{ etiqueta: "Hasta $ 30.000", productos: [prod({ id: "a" })] }];
    const con = renderToStaticMarkup(
      <RegalosVista
        contenido={{ ...DEFAULTS_HOME.regalos, fondo: "/images/deco-guirnalda.webp", linkTodos: "/catalogo", linkTodosTexto: "Ver todos los regalos" }}
        rangos={rangos}
      />,
    );
    expect(con).toContain("deco-guirnalda");
    expect(con).toContain("Ver todos los regalos");
    const sin = renderToStaticMarkup(<RegalosVista contenido={{ ...DEFAULTS_HOME.regalos, linkTodos: "/catalogo" }} rangos={rangos} />);
    expect(sin).not.toContain("<img");
    expect(sin).toContain("Ver más");
  });
});

describe("videos con producto", () => {
  it("historias, video y el producto con su botón para agregar", () => {
    const html = renderToStaticMarkup(
      <ReelsVista
        contenido={DEFAULTS_HOME.reels}
        reels={[
          { video: "https://media.example/1.mp4", etiqueta: "Galpón", productos: [prod({ id: "1", name: "GALPONERA UFO 100W" })] },
          { video: "https://media.example/2.mp4", etiqueta: "Local", productos: [] },
        ]}
      />,
    );
    expect(html).toContain('aria-label="Historias"');
    expect(html).toContain("Galpón");
    expect(html).toMatch(/aria-label="Agregar [^"]+ al carrito"/);
    expect(html.match(/<video/g)).toHaveLength(2);
  });

  it("con varios productos avisa cuántos son y lleva el enlace al catálogo filtrado", () => {
    const html = renderToStaticMarkup(
      <ReelsVista
        contenido={DEFAULTS_HOME.reels}
        reels={[
          {
            video: "https://media.example/1.mp4",
            etiqueta: "Solares",
            productos: [prod({ id: "1", name: "APLIQUE SOLAR 5W" }), prod({ id: "2", name: "APLIQUE SOLAR 10W" })],
            enlace: { label: "Ver solares", href: "/catalogo?q=solar" },
          },
        ]}
      />,
    );
    expect(html).toContain("2 productos");
    expect(html).toContain('href="/catalogo?q=solar"');
    expect(html).toContain("Ver solares");
  });
});

describe("entradas por tipo de cliente", () => {
  it("una tarjeta por entrada, la oscura con el color de marca", () => {
    const html = renderToStaticMarkup(<PuertasHome contenido={PUERTAS} />);
    expect(html).toContain("Para tu casa");
    expect(html).toContain("Para el gremio");
    expect(html).toContain("bg-primary");
  });

  it("sin entradas no se dibuja", () => {
    expect(renderToStaticMarkup(<PuertasHome contenido={{ items: [] }} />)).toBe("");
  });
});
