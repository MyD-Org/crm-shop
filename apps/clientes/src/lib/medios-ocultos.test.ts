import { describe, expect, it } from "vitest";
import { mediosOcultos } from "./medios-ocultos";

describe("mediosOcultos", () => {
  it("sin la variable no oculta nada", () => {
    expect(mediosOcultos({})).toEqual(new Set());
    expect(mediosOcultos({ SHOP_MEDIOS_OCULTOS: "" })).toEqual(new Set());
    expect(mediosOcultos({ SHOP_MEDIOS_OCULTOS: "  ,  " })).toEqual(new Set());
  });

  it("separa por coma, recorta y pasa a minúsculas", () => {
    expect(mediosOcultos({ SHOP_MEDIOS_OCULTOS: " MercadoPago , nave" })).toEqual(new Set(["mercadopago", "nave"]));
  });

  it("descarta lo que no parece un slug", () => {
    const r = mediosOcultos({ SHOP_MEDIOS_OCULTOS: "nave,<script>,a b,ñandú," + "x".repeat(41) + ",cuenta_corriente,mp-2" });
    expect(r).toEqual(new Set(["nave", "cuenta_corriente", "mp-2"]));
  });

  it("un slug desconocido se acepta sin error (simplemente no coincide con ningún medio)", () => {
    expect(mediosOcultos({ SHOP_MEDIOS_OCULTOS: "inexistente" })).toEqual(new Set(["inexistente"]));
  });
});
