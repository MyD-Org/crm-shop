import { describe, expect, it } from "vitest";
import { REGISTRO } from "@/test/registro-usted";
import { textoFaltanPorCantidad } from "./textos";

describe("textoFaltanPorCantidad", () => {
  it("singular y plural, neutro (sirve a las marcas de vos y de usted)", () => {
    expect(textoFaltanPorCantidad({ pct: 10, faltan: 1 })).toBe("Falta 1 unidad para el 10 % de descuento en todas.");
    expect(textoFaltanPorCantidad({ pct: 15, faltan: 3 })).toBe("Faltan 3 unidades para el 15 % de descuento en todas.");
  });

  it("sin trato: ni voseo ni imperativo de usted", () => {
    for (const faltan of [1, 3]) {
      const t = textoFaltanPorCantidad({ pct: 10, faltan });
      expect(REGISTRO.test(t)).toBe(false);
      expect(t).not.toMatch(/\b(?:Agregue|obtenga|su)\b/);
    }
  });
});
