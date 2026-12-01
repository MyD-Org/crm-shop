import { describe, expect, it } from "vitest";
import {
  debeCerrarVisor,
  debeQuitarLinea,
  decidirEje,
  indiceBajoDedo,
  progresoCierre,
  umbralQuitarLinea,
} from "./gestos";

describe("decidirEje", () => {
  it("no decide hasta que el dedo se mueve 8 px", () => {
    expect(decidirEje(3, 4)).toBeNull();
    expect(decidirEje(0, 7.9)).toBeNull();
  });
  it("gana el eje dominante", () => {
    expect(decidirEje(12, 5)).toBe("x");
    expect(decidirEje(-12, 5)).toBe("x");
    expect(decidirEje(4, -10)).toBe("y");
  });
  it("en diagonal exacta es vertical (el scroll de la página manda)", () => {
    expect(decidirEje(10, 10)).toBe("y");
  });
});

describe("indiceBajoDedo", () => {
  const bordes = [
    { left: 10, right: 100 },
    { left: 104, right: 160 },
    { left: 164, right: 220 },
    { left: 224, right: 280 },
  ];
  it("el ítem que contiene al dedo", () => {
    expect(indiceBajoDedo(50, bordes)).toBe(0);
    expect(indiceBajoDedo(104, bordes)).toBe(1);
    expect(indiceBajoDedo(279, bordes)).toBe(3);
  });
  it("fuera de la isla, el extremo", () => {
    expect(indiceBajoDedo(-20, bordes)).toBe(0);
    expect(indiceBajoDedo(400, bordes)).toBe(3);
  });
  it("en el hueco entre pastillas, la más cercana", () => {
    expect(indiceBajoDedo(101, bordes)).toBe(0);
    expect(indiceBajoDedo(162.5, bordes)).toBe(2);
  });
  it("sin ítems, -1", () => {
    expect(indiceBajoDedo(10, [])).toBe(-1);
  });
});

describe("debeQuitarLinea", () => {
  it("el umbral es el 35 % del ancho, con un mínimo de 96 px", () => {
    expect(umbralQuitarLinea(200)).toBe(96);
    expect(umbralQuitarLinea(400)).toBe(140);
  });
  it("pasado el umbral hacia la izquierda, se quita", () => {
    expect(debeQuitarLinea(-140, 400, 0)).toBe(true);
    expect(debeQuitarLinea(-139, 400, 0)).toBe(false);
  });
  it("un tirón rápido alcanza con 40 px", () => {
    expect(debeQuitarLinea(-40, 400, -0.6)).toBe(true);
    expect(debeQuitarLinea(-39, 400, -0.6)).toBe(false);
    expect(debeQuitarLinea(-60, 400, -0.3)).toBe(false);
  });
  it("hacia la derecha nunca", () => {
    expect(debeQuitarLinea(300, 400, 2)).toBe(false);
    expect(debeQuitarLinea(0, 400, -2)).toBe(false);
  });
});

describe("debeCerrarVisor", () => {
  it("bajando el 18 % del alto (mínimo 100 px), se cierra", () => {
    expect(debeCerrarVisor(144, 800, 0)).toBe(true);
    expect(debeCerrarVisor(143, 800, 0)).toBe(false);
    expect(debeCerrarVisor(100, 400, 0)).toBe(true);
    expect(debeCerrarVisor(99, 400, 0)).toBe(false);
  });
  it("un tirón rápido hacia abajo alcanza con 40 px", () => {
    expect(debeCerrarVisor(40, 800, 0.5)).toBe(true);
    expect(debeCerrarVisor(39, 800, 0.9)).toBe(false);
  });
  it("hacia arriba nunca", () => {
    expect(debeCerrarVisor(-200, 800, -2)).toBe(false);
  });
});

describe("progresoCierre", () => {
  it("de 0 a 1 en el 40 % del alto (mínimo 200 px)", () => {
    expect(progresoCierre(-10, 800)).toBe(0);
    expect(progresoCierre(160, 800)).toBe(0.5);
    expect(progresoCierre(1000, 800)).toBe(1);
    expect(progresoCierre(100, 300)).toBe(0.5);
  });
});
