import { describe, expect, it } from "vitest";
import { UMBRAL_BARRA_PX, decidirBarra, estadoInicialBarra, type EstadoBarra, type LecturaScroll } from "./barra-al-subir";

const INICIO = 200;
const MAX = 5000;

/** Recorre una serie de posiciones de scroll y devuelve el estado final. */
function recorrer(posiciones: number[], desde: EstadoBarra = estadoInicialBarra(0), extra: Partial<LecturaScroll> = {}) {
  return posiciones.reduce((e, y) => decidirBarra(e, { y, max: MAX, inicio: INICIO, ...extra }), desde);
}

describe("decidirBarra", () => {
  it("arriba de todo (header real a la vista) no se muestra, aunque se suba", () => {
    expect(recorrer([150, 120, 100, 50, 0]).visible).toBe(false);
  });

  it("al bajar pasado el header sigue escondida", () => {
    expect(recorrer([100, 300, 600, 900]).visible).toBe(false);
  });

  it("aparece al subir más que el umbral pasado el header", () => {
    expect(recorrer([600, 900, 900 - UMBRAL_BARRA_PX - 1]).visible).toBe(true);
  });

  it("subir justo el umbral (o menos) no alcanza", () => {
    expect(recorrer([600, 900, 900 - UMBRAL_BARRA_PX]).visible).toBe(false);
    expect(recorrer([600, 900, 897]).visible).toBe(false);
  });

  it("cuenta el recorrido acumulado: subir despacio de a 2 px también la muestra", () => {
    const despacio = [900, 898, 896, 894, 892, 890];
    expect(recorrer([600, ...despacio]).visible).toBe(true);
  });

  it("una vez a la vista, se esconde al bajar más que el umbral", () => {
    const visible = recorrer([600, 900, 880]);
    expect(visible.visible).toBe(true);
    expect(recorrer([885, 888], visible).visible).toBe(true);
    expect(recorrer([885, 888, 880 + UMBRAL_BARRA_PX + 1], visible).visible).toBe(false);
  });

  it("a la vista, seguir subiendo corre el ancla: bajar después se mide desde el punto más alto", () => {
    const visible = recorrer([600, 900, 880, 700]);
    expect(visible).toEqual({ visible: true, ancla: 700 });
    expect(recorrer([705], visible).visible).toBe(true);
    expect(recorrer([709], visible).visible).toBe(false);
  });

  it("al volver a la zona del header se esconde", () => {
    const visible = recorrer([600, 900, 500]);
    expect(visible.visible).toBe(true);
    expect(recorrer([INICIO - 1], visible).visible).toBe(false);
  });

  it("el rebote de iOS no cuenta: por debajo de 0 es arriba de todo y más allá del final no es subir", () => {
    expect(recorrer([-40]).visible).toBe(false);
    const alFondo = recorrer([600, MAX, MAX + 60]);
    expect(alFondo.visible).toBe(false);
    // Volver del rebote del fondo (MAX + 60 → MAX) no es subir.
    expect(recorrer([MAX + 30, MAX], alFondo).visible).toBe(false);
  });

  it("bloqueada no cambia la visibilidad, pero el ancla sigue a la posición", () => {
    const visible = recorrer([600, 900, 880]);
    const bloqueada = recorrer([1200, 1500], visible, { bloqueada: true });
    expect(bloqueada).toEqual({ visible: true, ancla: 1500 });

    const escondida = recorrer([600, 900]);
    const tras = recorrer([300, 250], escondida, { bloqueada: true });
    expect(tras).toEqual({ visible: false, ancla: 250 });
    // Al soltarse, el salto que pasó bloqueada no cuenta como recorrido.
    expect(recorrer([248], tras).visible).toBe(false);
  });

  it("bloqueada, si la página volvió arriba (una navegación), se esconde igual", () => {
    const visible = recorrer([600, 900, 880]);
    expect(recorrer([0], visible, { bloqueada: true })).toEqual({ visible: false, ancla: 0 });
  });

  it("devuelve el mismo objeto si nada cambió", () => {
    const e = recorrer([600, 900]);
    expect(decidirBarra(e, { y: 900, max: MAX, inicio: INICIO })).toBe(e);
    const v = recorrer([600, 900, 880]);
    expect(decidirBarra(v, { y: 885, max: MAX, inicio: INICIO })).toBe(v);
  });

  it("el umbral es configurable", () => {
    expect(recorrer([600, 900, 880], undefined, { umbral: 30 }).visible).toBe(false);
    expect(recorrer([600, 900, 860], undefined, { umbral: 30 }).visible).toBe(true);
  });
});
