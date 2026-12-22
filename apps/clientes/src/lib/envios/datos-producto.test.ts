import { describe, expect, it } from "vitest";
import { resolverDatosEnvio } from "./datos-producto";

const m = (pesoKg: string | null, altoCm: string | null = "1", anchoCm: string | null = "2", largoCm: string | null = "3") => ({ pesoKg, altoCm, anchoCm, largoCm });
const base = {
  padres: new Map<string, string | null>([["hija", "madre"], ["madre", null], ["suelta", null]]),
  tipicos: new Map([["madre", m("5", "10", "10", "10")]]),
};

describe("resolverDatosEnvio", () => {
  it("usa los reales si están los cuatro", () => {
    const r = resolverDatosEnvio({ ...base, productos: [{ id: "1", categoriaId: "hija" }], reales: new Map([["1", m("0.5")]]) });
    expect(r.get("1")).toEqual({ pesoKg: 0.5, ladosCm: [1, 2, 3], estimado: false });
  });

  it("si falta uno, no mezcla: el juego de la categoría o de la ascendiente más cercana", () => {
    const r = resolverDatosEnvio({ ...base, productos: [{ id: "1", categoriaId: "hija" }], reales: new Map([["1", m("0.5", null)]]) });
    expect(r.get("1")).toEqual({ pesoKg: 5, ladosCm: [10, 10, 10], estimado: true });
  });

  it("sin datos ni categoría con valores, el producto no está", () => {
    const r = resolverDatosEnvio({ ...base, productos: [{ id: "1", categoriaId: "suelta" }, { id: "2", categoriaId: null }], reales: new Map() });
    expect(r.size).toBe(0);
  });
});
