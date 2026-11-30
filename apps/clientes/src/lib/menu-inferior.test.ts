import { describe, expect, it } from "vitest";
import {
  etiquetaCarrito,
  hrefCategoria,
  itemActivo,
  ocultaBarraAlSubir,
  ocultaMenuInferior,
  textoContadorCarrito,
} from "./menu-inferior";

describe("itemActivo", () => {
  it.each([
    ["/", "inicio"],
    ["/?utm=x", "inicio"],
    ["/catalogo", "categorias"],
    ["/catalogo/", "categorias"],
    ["/catalogo?categoria=Iluminaci%C3%B3n", "categorias"],
    ["/buscar?q=reflector", "categorias"],
    ["/marcas", "categorias"],
    ["/marcas/una-marca", "categorias"],
    ["/ofertas", "categorias"],
    ["/carrito", "carrito"],
    ["/cuenta", "cuenta"],
    ["/mi-cuenta", "cuenta"],
    ["/mi-cuenta/pedidos/abc", "cuenta"],
    ["/ingresar", "cuenta"],
    ["/registro/verificar", "cuenta"],
  ] as const)("%s → %s", (ruta, item) => {
    expect(itemActivo(ruta)).toBe(item);
  });

  it.each(["/terminos", "/envios-y-pagos", "/marcasx", "/cuentas", "/catalogos", "/producto/123"])(
    "%s no marca ningún ítem",
    (ruta) => {
      expect(itemActivo(ruta)).toBeNull();
    },
  );
});

describe("ocultaMenuInferior", () => {
  it.each(["/producto/123", "/producto/abc/", "/carrito", "/carrito/", "/checkout", "/checkout?pedido=1", "/pagar/token"])(
    "%s lo oculta (barra de compra propia o embudo)",
    (ruta) => {
      expect(ocultaMenuInferior(ruta)).toBe(true);
    },
  );

  it.each(["/", "/catalogo", "/buscar?q=x", "/marcas/x", "/cuenta", "/mi-cuenta/pedidos", "/terminos", "/productos", "/carritos", "/pagar"])(
    "%s lo muestra",
    (ruta) => {
      expect(ocultaMenuInferior(ruta)).toBe(false);
    },
  );
});

describe("hrefCategoria", () => {
  it("codifica la categoría como el nav de la home", () => {
    expect(hrefCategoria("Iluminación & Co")).toBe("/catalogo?categoria=Iluminaci%C3%B3n%20%26%20Co");
  });
});

describe("contador del carrito", () => {
  it("sin unidades no hay número", () => {
    expect(textoContadorCarrito(0)).toBeNull();
    expect(etiquetaCarrito(0)).toBe("Carrito");
  });

  it("cuenta unidades, con tope visual", () => {
    expect(textoContadorCarrito(2)).toBe("2");
    expect(textoContadorCarrito(150)).toBe("99+");
    expect(etiquetaCarrito(1)).toBe("Carrito, 1 unidad");
    expect(etiquetaCarrito(150)).toBe("Carrito, 150 unidades");
  });
});

describe("ocultaBarraAlSubir", () => {
  it("checkout y pago por enlace van sin barra; el resto (ficha incluida) la tiene", () => {
    expect(ocultaBarraAlSubir("/checkout")).toBe(true);
    expect(ocultaBarraAlSubir("/checkout?pedido=1")).toBe(true);
    expect(ocultaBarraAlSubir("/pagar/abc")).toBe(true);
    expect(ocultaBarraAlSubir("/producto/3")).toBe(false);
    expect(ocultaBarraAlSubir("/catalogo")).toBe(false);
    expect(ocultaBarraAlSubir(null)).toBe(false);
  });
});
