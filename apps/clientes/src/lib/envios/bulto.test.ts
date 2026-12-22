import { describe, expect, it } from "vitest";
import { armarBulto, dentroDeLimites } from "./bulto";
import { cp4 } from "./cp";

const linea = (ladosCm: [number, number, number], qty = 1, pesoKg = 1, estimado = false) => ({ qty, pesoKg, ladosCm, estimado });

describe("armarBulto", () => {
  it("una línea: apila las unidades sobre el lado menor", () => {
    expect(armarBulto([linea([30, 5, 20], 4, 0.25)])).toEqual({ pesoG: 1000, altoCm: 20, anchoCm: 20, largoCm: 30, estimado: false });
  });

  it("un perfil largo y una caja: del largo del perfil, no un cubo de 100", () => {
    expect(armarBulto([linea([100, 5, 5]), linea([10, 10, 10])])).toMatchObject({ altoCm: 10, anchoCm: 10, largoCm: 100 });
  });

  it("muchas cajas chicas: el cubo que cubre el volumen", () => {
    expect(armarBulto([linea([10, 10, 10], 4), linea([10, 10, 10], 4)])).toMatchObject({ altoCm: 20, anchoCm: 20, largoCm: 20 });
  });

  it("el paquete nunca es más angosto que el producto más ancho", () => {
    const b = armarBulto([linea([60, 40, 2]), linea([10, 10, 10])])!;
    expect(b.largoCm).toBe(60);
    expect(b.anchoCm).toBe(40);
    expect(b.altoCm).toBeGreaterThanOrEqual(10);
  });

  it("peso en gramos, hacia arriba y sin ruido de coma flotante", () => {
    expect(armarBulto([linea([1, 1, 1], 3, 0.1)])!.pesoG).toBe(300);
    expect(armarBulto([linea([1, 1, 1], 1, 0.0004)])!.pesoG).toBe(1);
  });

  it("marca estimado si alguna línea lo es; sin líneas no hay bulto", () => {
    expect(armarBulto([linea([1, 1, 1]), linea([1, 1, 1], 1, 1, true)])!.estimado).toBe(true);
    expect(armarBulto([])).toBeNull();
  });
});

describe("dentroDeLimites", () => {
  const l = { pesoMaxG: 50_000, ladoMaxCm: 200, sumaLadosMaxCm: 300 };
  const b = { pesoG: 1000, altoCm: 50, anchoCm: 50, largoCm: 200, estimado: false };
  it("acepta el máximo y rechaza cada exceso", () => {
    expect(dentroDeLimites(b, l)).toBe(true);
    expect(dentroDeLimites({ ...b, altoCm: 51 }, l)).toBe(false);
    expect(dentroDeLimites({ ...b, altoCm: 10, anchoCm: 10, largoCm: 201 }, l)).toBe(false);
    expect(dentroDeLimites({ ...b, pesoG: 50_001 }, l)).toBe(false);
  });
});

describe("cp4", () => {
  it.each([
    ["7600", "7600"],
    [" b7600abc ", "7600"],
    ["B 7600", "7600"],
    ["760", null],
    ["0600", null],
    ["76001", null],
    [7600, null],
    ["", null],
  ])("%s → %s", (v, r) => expect(cp4(v)).toBe(r));
});
