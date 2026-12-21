import { afterEach, describe, expect, it, vi } from "vitest";
import { setFlag } from "@/test/flags";
import { mediosSegunComprador, mediosSegunPublico } from "./mercadopago-flag";

const medios = [{ slug: "transferencia" }, { slug: "mercadopago" }, { slug: "payway" }];

describe("flag mercadopago", () => {
  it("prendido: deja los medios como están", async () => {
    setFlag("mercadopago", true);
    expect(await mediosSegunComprador(medios)).toEqual(medios);
    expect(await mediosSegunPublico(medios)).toEqual(medios);
  });

  it("apagado: saca sólo Mercado Pago", async () => {
    setFlag("mercadopago", false);
    const esperado = [{ slug: "transferencia" }, { slug: "payway" }];
    expect(await mediosSegunComprador(medios)).toEqual(esperado);
    expect(await mediosSegunPublico(medios)).toEqual(esperado);
  });

  it("sin Mercado Pago en la lista no evalúa nada y devuelve una copia", async () => {
    setFlag("mercadopago", false);
    const otros = [{ slug: "transferencia" }];
    const r = await mediosSegunComprador(otros);
    expect(r).toEqual(otros);
    expect(r).not.toBe(otros);
  });

  describe("medios ocultos por tienda (SHOP_MEDIOS_OCULTOS)", () => {
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    const conNave = [{ slug: "transferencia" }, { slug: "mercadopago" }, { slug: "nave" }];

    it("mercadopago oculto: no se ofrece aunque el flag esté prendido", async () => {
      setFlag("mercadopago", true);
      vi.stubEnv("SHOP_MEDIOS_OCULTOS", "mercadopago");
      const esperado = [{ slug: "transferencia" }, { slug: "nave" }];
      expect(await mediosSegunComprador(conNave)).toEqual(esperado);
      expect(await mediosSegunPublico(conNave)).toEqual(esperado);
    });

    it("nave oculto: no se ofrece; Mercado Pago sigue dependiendo del flag", async () => {
      setFlag("mercadopago", true);
      vi.stubEnv("SHOP_MEDIOS_OCULTOS", "nave");
      expect(await mediosSegunComprador(conNave)).toEqual([{ slug: "transferencia" }, { slug: "mercadopago" }]);
      setFlag("mercadopago", false);
      expect(await mediosSegunPublico(conNave)).toEqual([{ slug: "transferencia" }]);
    });

    it("slug desconocido: se ignora", async () => {
      setFlag("mercadopago", true);
      vi.stubEnv("SHOP_MEDIOS_OCULTOS", "inexistente, MALO!");
      expect(await mediosSegunComprador(conNave)).toEqual(conNave);
    });
  });
});
