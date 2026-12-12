import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MENSAJE_PEDIDO_DE_OTRO_SITIO,
  mensajePedidoDeOtroSitio,
  normalizarOrigenSitio,
  pedidoEsDeEsteSitio,
  sitioOrigenDeEntorno,
  sitioParaMailDelPedido,
} from "./sitio-origen";
import { textosDe } from "./registro";

afterEach(() => vi.unstubAllEnvs());

describe("normalizarOrigenSitio", () => {
  it("deja sólo el origen https en minúsculas", () => {
    expect(normalizarOrigenSitio("https://Tienda-B.example/ruta?x=1#h")).toBe("https://tienda-b.example");
    expect(normalizarOrigenSitio("https://user:clave@cliente.example/")).toBe("https://cliente.example");
  });
  it("http sólo para localhost y 127.0.0.1", () => {
    expect(normalizarOrigenSitio("http://localhost:3000/x")).toBe("http://localhost:3000");
    expect(normalizarOrigenSitio("http://127.0.0.1:3001")).toBe("http://127.0.0.1:3001");
    expect(normalizarOrigenSitio("http://cliente.example")).toBeNull();
  });
  it("inválido o vacío es null", () => {
    for (const v of [null, undefined, "", "   ", "no es una url", "ftp://cliente.example", "javascript:alert(1)"]) {
      expect(normalizarOrigenSitio(v)).toBeNull();
    }
  });
});

describe("sitioOrigenDeEntorno", () => {
  it("lee NEXT_PUBLIC_SITE_URL normalizada", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://Cliente.example/");
    expect(sitioOrigenDeEntorno()).toBe("https://cliente.example");
  });
  it("sin la variable es null", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    expect(sitioOrigenDeEntorno()).toBeNull();
  });
});

describe("sitioParaMailDelPedido", () => {
  it("usa el sitio guardado si es válido", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://cliente.example");
    expect(sitioParaMailDelPedido("https://tienda-b.example")).toBe("https://tienda-b.example");
  });
  it("sin guardado o inválido cae al del entorno", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://cliente.example");
    expect(sitioParaMailDelPedido(null)).toBe("https://cliente.example");
    expect(sitioParaMailDelPedido("basura")).toBe("https://cliente.example");
  });
  it("sin nada es undefined (los helpers de mail toman su default)", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    expect(sitioParaMailDelPedido(null)).toBeUndefined();
  });
});

describe("pedidoEsDeEsteSitio (guarda al recotizar un pedido)", () => {
  const principal = { sitio: "https://tienda.example", cuentaPrecios: "principal" };
  const mdp = { sitio: "https://otra.example", cuentaPrecios: "mdp" };

  it("el pedido del mismo sitio: sí (normaliza mayúsculas y la barra final)", () => {
    expect(pedidoEsDeEsteSitio("https://tienda.example", principal)).toBe(true);
    expect(pedidoEsDeEsteSitio("https://TIENDA.example/", principal)).toBe(true);
    expect(pedidoEsDeEsteSitio("https://otra.example", mdp)).toBe(true);
  });

  it("el pedido de otro sitio: no, en los dos sentidos", () => {
    expect(pedidoEsDeEsteSitio("https://otra.example", principal)).toBe(false);
    expect(pedidoEsDeEsteSitio("https://tienda.example", mdp)).toBe(false);
  });

  it("despliegue sin sitio configurado: sólo pedidos sin sitio, y sólo con la cuenta principal", () => {
    expect(pedidoEsDeEsteSitio("https://tienda.example", { sitio: null, cuentaPrecios: "principal" })).toBe(false);
    expect(pedidoEsDeEsteSitio(null, { sitio: null, cuentaPrecios: "principal" })).toBe(true);
  });

  it("pedido sin sitio (anterior a 0044) o con un dato roto: sólo desde la cuenta principal", () => {
    for (const viejo of [null, undefined, "", "no-es-url"]) {
      expect(pedidoEsDeEsteSitio(viejo, principal)).toBe(true);
      expect(pedidoEsDeEsteSitio(viejo, mdp)).toBe(false);
    }
  });

  it("el mensaje del 409 va en usted", () => {
    expect(MENSAJE_PEDIDO_DE_OTRO_SITIO).toMatch(/Cambie/);
    expect(MENSAJE_PEDIDO_DE_OTRO_SITIO).not.toMatch(/\b(tu|tus|vos|te)\b/i);
    expect(mensajePedidoDeOtroSitio(textosDe("usted"))).toBe(MENSAJE_PEDIDO_DE_OTRO_SITIO);
  });

  it("de vos: «Cambiá el medio de pago…»", () => {
    expect(mensajePedidoDeOtroSitio(textosDe("vos"))).toMatch(/^Este pedido se hizo en otra tienda\. Cambiá /);
  });
});
