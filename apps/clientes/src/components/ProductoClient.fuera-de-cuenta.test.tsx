import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { Product } from "@/data/products";

/**
 * Ficha de un producto FUERA de la cuenta de precios de la tienda (`fueraDeCuenta`, change
 * `precios-desde-listas-alegra` E5): «Sin stock», sin precio, sin "Consulte el precio", sin botón de
 * agregar habilitado, sin medios ni aviso de reingreso. Se renderiza en el servidor, sin DOM.
 */

// «Comprar ahora» navega con el router de la app, que no existe en el test.
vi.mock("@/components/carrito/BotonComprarAhora", () => ({ BotonComprarAhora: () => null }));
vi.mock("@/context/CartContext", () => ({ useCart: () => ({ addItem: () => undefined }) }));
vi.mock("@/hooks/usePreciosCuenta", () => ({ usePreciosCuenta: () => new Map() }));
vi.mock("@/components/producto/CuotasConCarrito", () => ({
  CuotasConCarrito: () => null,
  useProgresoCuotasCarrito: () => null,
}));
vi.mock("@/components/BotonFavorito", () => ({ BotonFavorito: () => null }));
vi.mock("@/components/BotonCompartir", () => ({ BotonCompartir: () => null }));
vi.mock("@/components/GaleriaProducto", () => ({ GaleriaProducto: () => null }));
vi.mock("@/components/producto/EntregaProducto", () => ({ EntregaProducto: () => null }));
vi.mock("@/components/producto/DudasProducto", () => ({ DudasProducto: () => null }));
vi.mock("@/components/MediosDePagoModal", () => ({ MediosDePagoModal: () => null }));
vi.mock("@/components/FichaTecnicaModal", () => ({ FichaTecnicaModal: () => null }));
vi.mock("@/components/AvisoReingresoForm", () => ({
  AvisoReingresoForm: ({ alegraId }: { alegraId: string }) => <div data-testid="aviso-form" data-id={alegraId} />,
}));

import { MarcaProvider } from "./MarcaProvider";
import { ProductoClient } from "./ProductoClient";
import { TEXTO_FUERA_DE_CUENTA } from "./TarjetasPrecioCuenta";

const fuera: Product = {
  id: "mdp:11",
  name: "Reflector LED 50 W",
  brand: "",
  price: 0,
  stock: "out",
  stockQty: 0,
  sku: "REF-50",
  fueraDeCuenta: true,
};

const MARCA_PRUEBA = { base: "central" as const, recursosCentral: true, nombre: "Tienda", lema: "" };
// Sin provider rige el default (Luz Atlántica, de vos); con `registro` se prueba una tienda de usted.
const ficha = (producto: Product, registro?: "usted" | "vos") => {
  const ui = <ProductoClient producto={producto} avisoReingreso />;
  return renderToStaticMarkup(
    registro ? <MarcaProvider marca={{ ...MARCA_PRUEBA, registro }}>{ui}</MarcaProvider> : ui,
  );
};

describe("ProductoClient: fuera de la cuenta de precios", () => {
  it("dice «Sin stock» y la leyenda, nunca un precio ni «Consulte el precio»; no ofrece el aviso", () => {
    const html = ficha(fuera);
    expect(html).toContain("Sin stock");
    expect(html).toContain(TEXTO_FUERA_DE_CUENTA);
    expect(html).not.toMatch(/Consult[eá] el precio/);
    expect(html).not.toContain("Precio no disponible");
    expect(html).not.toContain("$");
    expect(html).not.toContain("aviso-form");
    expect(html).not.toContain("Agregar al carrito");
    // Los botones de compra quedan deshabilitados.
    expect(html.match(/<button[^>]*disabled/g)?.length ?? 0).toBeGreaterThan(0);
  });

  it("un producto en cuenta sin precio sigue con «Consulte el precio» (o «Consultá», según la marca)", () => {
    const enCuenta = { ...fuera, id: "12", fueraDeCuenta: undefined, stock: "in" as const, stockQty: 5 };
    const html = ficha(enCuenta, "usted");
    expect(html).toContain("Consulte el precio");
    expect(html).not.toContain(TEXTO_FUERA_DE_CUENTA);
    expect(ficha(enCuenta, "vos")).toContain("Consultá el precio");
  });
});
