import { describe, expect, it } from "vitest";
import { esRetornoNave } from "./retorno-nave";

describe("esRetornoNave (vuelta de Nave al checkout)", () => {
  it("sólo con pedido y pago=nave", () => {
    expect(esRetornoNave("p1", "nave")).toBe(true);
    expect(esRetornoNave(null, "nave")).toBe(false);
    expect(esRetornoNave("p1", "mp")).toBe(false);
    expect(esRetornoNave("p1", undefined)).toBe(false);
    expect(esRetornoNave("p1", ["nave", "nave"])).toBe(false);
  });

  it("es un booleano: parámetros extra («aprobado», ids de pago) no pueden decir nada del estado", () => {
    const r = esRetornoNave("p1", "nave");
    expect(typeof r).toBe("boolean");
    expect(esRetornoNave.length).toBe(2);
  });
});
