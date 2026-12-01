import { describe, expect, it } from "vitest";
import { alFinal, decidirIsla, estadoInicialIsla, type EstadoIsla } from "./isla-minimizada";

const MAX = 5000;
/** Recorre las posiciones y devuelve el estado final. */
function recorrer(desde: EstadoIsla, ys: number[], max = MAX, bloqueada = false): EstadoIsla {
  return ys.reduce((e, y) => decidirIsla(e, { y, max, bloqueada }), desde);
}

describe("decidirIsla", () => {
  it("arranca abierta", () => {
    expect(estadoInicialIsla(300)).toEqual({ minimizada: false, ancla: 300 });
  });

  it("se minimiza al bajar más de 24 px seguidos, contando de a poco", () => {
    const e = recorrer(estadoInicialIsla(400), [402, 405, 410, 418, 424]);
    expect(e.minimizada).toBe(false);
    expect(recorrer(e, [425]).minimizada).toBe(true);
  });

  it("un vaivén chico no la minimiza (el ancla sigue al punto más alto)", () => {
    const e = recorrer(estadoInicialIsla(400), [415, 395, 415]);
    expect(e.minimizada).toBe(false);
    expect(e.ancla).toBe(395);
  });

  it("minimizada, se abre al subir más de 8 px desde el punto más bajo", () => {
    const min = recorrer(estadoInicialIsla(400), [500, 800]);
    expect(min).toEqual({ minimizada: true, ancla: 800 });
    expect(recorrer(min, [795, 792]).minimizada).toBe(true);
    expect(recorrer(min, [791]).minimizada).toBe(false);
  });

  it("siempre abierta cerca del principio", () => {
    const min = recorrer(estadoInicialIsla(400), [800]);
    expect(recorrer(min, [100]).minimizada).toBe(false);
    expect(recorrer(estadoInicialIsla(0), [30, 60, 110]).minimizada).toBe(false);
  });

  it("se abre al llegar al final (y el rebote de iOS no cuenta como subir)", () => {
    const min = recorrer(estadoInicialIsla(400), [800]);
    expect(recorrer(min, [MAX - 79]).minimizada).toBe(false);
    expect(recorrer(min, [MAX + 60]).minimizada).toBe(false);
  });

  it("bloqueada no cambia, pero el ancla sigue a la posición", () => {
    const min = recorrer(estadoInicialIsla(400), [800]);
    const b = recorrer(min, [300], MAX, true);
    expect(b).toEqual({ minimizada: true, ancla: 300 });
    // Al soltarse, el salto de ese momento no cuenta como subida.
    expect(recorrer(b, [300]).minimizada).toBe(true);
  });

  it("sin cambios devuelve el mismo objeto", () => {
    const e = estadoInicialIsla(400);
    expect(decidirIsla(e, { y: 400, max: MAX })).toBe(e);
  });
});

describe("alFinal", () => {
  it("a menos de 80 px del final", () => {
    expect(alFinal(4921, 5000)).toBe(true);
    expect(alFinal(4920, 5000)).toBe(false);
  });
});
