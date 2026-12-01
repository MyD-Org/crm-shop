import { describe, expect, it } from "vitest";
import {
  geometriaPastillas,
  izquierdaBajoDedo,
  etiquetaCarrito,
  itemActivo,
  conFlechaVolver,
  destinoVolver,
  ocultaBarraAlSubir,
  ocultaMenuInferior,
  textoContadorCarrito,
} from "./menu-inferior";

describe("itemActivo", () => {
  it.each([
    ["/", "inicio"],
    ["/?utm=x", "inicio"],
    ["/catalogo", "catalogo"],
    ["/catalogo/", "catalogo"],
    ["/catalogo?categoria=Iluminaci%C3%B3n", "catalogo"],
    ["/buscar?q=reflector", "catalogo"],
    ["/marcas", "catalogo"],
    ["/marcas/una-marca", "catalogo"],
    ["/ofertas", "catalogo"],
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

describe("ocultaMenuInferior en el carrito", () => {
  it("con productos lo oculta (está la barra de compra); vacío lo muestra", () => {
    expect(ocultaMenuInferior("/carrito")).toBe(true);
    expect(ocultaMenuInferior("/carrito", true)).toBe(true);
    expect(ocultaMenuInferior("/carrito", false)).toBe(false);
    expect(ocultaMenuInferior("/producto/3", false)).toBe(true);
  });
});

describe("conFlechaVolver / destinoVolver", () => {
  it("sin flecha en las pestañas del menú; con flecha en lo demás", () => {
    for (const r of ["/", "/catalogo", "/catalogo?q=led", "/buscar", "/carrito", "/cuenta"]) expect(conFlechaVolver(r)).toBe(false);
    for (const r of ["/producto/3", "/marcas/led-premium", "/mi-cuenta/pedidos", "/checkout", "/terminos"]) expect(conFlechaVolver(r)).toBe(true);
    expect(conFlechaVolver(null)).toBe(false);
  });
  it("sin página anterior de la tienda, a la sección madre", () => {
    expect(destinoVolver("/producto/3")).toBe("/catalogo");
    expect(destinoVolver("/marcas/led-premium")).toBe("/catalogo");
    expect(destinoVolver("/mi-cuenta/pedidos/7")).toBe("/cuenta");
    expect(destinoVolver("/checkout")).toBe("/carrito");
    expect(destinoVolver("/terminos")).toBe("/");
  });
});

describe("geometriaPastillas", () => {
  it("con la segunda encendida, reparte 1 + 1,7 + 1 + 1", () => {
    const g = geometriaPastillas(4, 1);
    const suma = 4.7;
    expect(g[0]).toEqual({ inicio: 0, ancho: 1 / suma });
    expect(g[1].inicio).toBeCloseTo(1 / suma);
    expect(g[1].ancho).toBeCloseTo(1.7 / suma);
    expect(g[2].inicio).toBeCloseTo(2.7 / suma);
    expect(g[3].inicio + g[3].ancho).toBeCloseTo(1);
  });
  it("sin encendida, partes iguales", () => {
    expect(geometriaPastillas(4, -1).map((p) => p.ancho)).toEqual([0.25, 0.25, 0.25, 0.25]);
  });
});

describe("izquierdaBajoDedo", () => {
  it("centra el dorado bajo el dedo", () => {
    expect(izquierdaBajoDedo(150, 350, 100, 6)).toBe(100);
  });
  it("pasado un extremo, resiste (un cuarto)", () => {
    expect(izquierdaBajoDedo(16, 350, 100, 6)).toBe(6 - 40 * 0.25);
    expect(izquierdaBajoDedo(384, 350, 100, 6)).toBe(244 + 90 * 0.25);
  });
});
