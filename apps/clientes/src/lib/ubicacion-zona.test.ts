import { describe, expect, it } from "vitest";
import { localidadConocidaEn } from "./ubicacion-zona";
import type { ReglaGratis } from "./envio-gratis";
import type { MetodoEnvio } from "./envio-zona";

const metodo = (over: Partial<MetodoEnvio> = {}): MetodoEnvio =>
  ({
    activo: true,
    provinciaClave: "buenosaires",
    zonas: [],
    localidades: [
      { georefId: "06357110", etiqueta: "Mar del Plata — Buenos Aires", bbox: { sur: -38.1, norte: -37.9, oeste: -57.7, este: -57.5 } },
      { georefId: "0635711001", etiqueta: "Camet — Buenos Aires", bbox: { sur: -37.92, norte: -37.88, oeste: -57.56, este: -57.5 } },
    ],
    ...over,
  }) as unknown as MetodoEnvio;

describe("localidadConocidaEn", () => {
  it("devuelve la localidad atendida cuyo rectángulo contiene el punto", () => {
    expect(localidadConocidaEn([metodo()], undefined, "buenosaires", -38.0, -57.55)).toEqual({ localidad: "Mar del Plata", id: "06357110" });
  });
  it("con dos que lo contienen, la más chica", () => {
    expect(localidadConocidaEn([metodo()], undefined, "buenosaires", -37.91, -57.53)).toEqual({ localidad: "Camet", id: "0635711001" });
  });
  it("fuera de todas, otra provincia o método inactivo: null", () => {
    expect(localidadConocidaEn([metodo()], undefined, "buenosaires", -34.6, -58.4)).toBeNull();
    expect(localidadConocidaEn([metodo()], undefined, "misiones", -38.0, -57.55)).toBeNull();
    expect(localidadConocidaEn([metodo({ activo: false })], undefined, "buenosaires", -38.0, -57.55)).toBeNull();
    expect(localidadConocidaEn(undefined, undefined, "buenosaires", -38.0, -57.55)).toBeNull();
  });
});

describe("localidadConocidaEn con reglas de envío gratis por localidad", () => {
  const regla = (georefId: string, etiqueta: string, bbox: { sur: number; oeste: number; norte: number; este: number } | null): ReglaGratis => ({
    id: georefId,
    nombre: etiqueta,
    minimo: null,
    orden: 0,
    destinos: [{ tipo: "localidad", provinciaClave: "buenosaires", georefId, etiqueta: `${etiqueta} — Buenos Aires`, nombreNorm: etiqueta.toLowerCase(), abreviaturas: [], bbox }],
  });
  const MDP = regla("0642", "Mar del Plata", { sur: -38.2, oeste: -57.8, norte: -37.9, este: -57.5 });
  const BATAN = regla("0643", "Batán", { sur: -38.03, oeste: -57.73, norte: -37.98, este: -57.68 });

  it("sin métodos: la localidad de la regla (Batán, más chica, gana dentro de Mar del Plata)", () => {
    expect(localidadConocidaEn(undefined, [MDP, BATAN], "buenosaires", -38.0, -57.7)).toEqual({ localidad: "Batán", id: "0643" });
    expect(localidadConocidaEn([], [MDP, BATAN], "buenosaires", -38.1, -57.55)).toEqual({ localidad: "Mar del Plata", id: "0642" });
  });

  it("sin rectángulo, otra provincia o regla inactiva: nada", () => {
    expect(localidadConocidaEn(undefined, [regla("1", "X", null)], "buenosaires", -38.0, -57.7)).toBeNull();
    expect(localidadConocidaEn(undefined, [MDP], "cordoba", -38.0, -57.7)).toBeNull();
    expect(localidadConocidaEn(undefined, [{ ...MDP, activo: false }], "buenosaires", -38.0, -57.7)).toBeNull();
  });
});
