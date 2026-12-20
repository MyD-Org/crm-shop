import { describe, expect, it } from "vitest";
import {
  hayLocalidadesEn,
  normalizarCiudad,
  reglaLegada,
  resolverReglaGratis,
  snapshotRegla,
  type DestinoGratis,
  type ReglaGratis,
} from "./envio-gratis";

const BA = "buenosaires";

const localidad = (georefId: string, etiqueta: string, provinciaClave = BA, extra: Partial<DestinoGratis> = {}): DestinoGratis => ({
  tipo: "localidad",
  provinciaClave,
  georefId,
  etiqueta,
  nombreNorm: normalizarCiudad(etiqueta.split(" — ")[0]),
  abreviaturas: [],
  ...extra,
});
const PAIS: DestinoGratis = { tipo: "pais", provinciaClave: null, georefId: null, etiqueta: null, nombreNorm: null, abreviaturas: [] };
const provincia = (clave: string): DestinoGratis => ({ tipo: "provincia", provinciaClave: clave, georefId: null, etiqueta: null, nombreNorm: null, abreviaturas: [] });

// Rectángulos aproximados (sólo para el test): Batán queda dentro del de Mar del Plata y es más chico.
const BBOX_MDP = { sur: -38.2, oeste: -57.8, norte: -37.9, este: -57.5 };
const BBOX_BATAN = { sur: -38.03, oeste: -57.73, norte: -37.98, este: -57.68 };

const MDP: ReglaGratis = {
  id: "r-mdp",
  nombre: "Mar del Plata",
  minimo: 82_644.63,
  orden: 0,
  destinos: [localidad("0642", "Mar del Plata — Buenos Aires", BA, { abreviaturas: ["mdp"], bbox: BBOX_MDP })],
};
const BATAN: ReglaGratis = {
  id: "r-batan",
  nombre: "Batán",
  minimo: 50_000,
  orden: 1,
  destinos: [localidad("0643", "Batán — Buenos Aires", BA, { bbox: BBOX_BATAN })],
};
const NACIONAL: ReglaGratis = { id: "r-pais", nombre: "Nacional", minimo: 200_000, orden: 5, destinos: [PAIS] };
const CORDOBA: ReglaGratis = { id: "r-cba", nombre: "Córdoba", minimo: null, orden: 2, destinos: [provincia("cordoba")] };
const SAN_MARTIN_MZA: ReglaGratis = {
  id: "r-smm",
  nombre: "San Martín (Mendoza)",
  minimo: null,
  orden: 3,
  destinos: [localidad("5001", "San Martín — Mendoza", "mendoza")],
};

describe("normalizarCiudad", () => {
  it("abreviaturas y grafías de Mar del Plata", () => {
    expect(normalizarCiudad("MDP")).toBe("mdp");
    expect(normalizarCiudad("Mar del Plata (Bs As)")).toBe("mardelplata");
    expect(normalizarCiudad("mar del plata, buenos aires")).toBe("mardelplata");
    expect(normalizarCiudad("Mar Del Plata")).toBe("mardelplata");
    expect(normalizarCiudad("Mar del Plata - BA")).toBe("mardelplata");
    expect(normalizarCiudad("Mar del Plata Bs As")).toBe("mardelplata");
  });

  it("no confunde Batán con Mar del Plata ni recorta una ciudad que se llama como una provincia", () => {
    expect(normalizarCiudad("Batán")).toBe("batan");
    expect(normalizarCiudad("Córdoba")).toBe("cordoba");
    expect(normalizarCiudad("")).toBe("");
    expect(normalizarCiudad(null)).toBe("");
  });
});

describe("resolverReglaGratis", () => {
  const reglas = [MDP, BATAN, NACIONAL, CORDOBA, SAN_MARTIN_MZA];

  it("Mar del Plata por nombre, abreviatura o georefId", () => {
    for (const d of [
      { provinciaClave: BA, localidad: "Mar del Plata" },
      { provinciaClave: BA, localidad: "mdp" },
      { provinciaClave: "Buenos Aires", localidad: "Mar del Plata (Bs As)" },
      { provinciaClave: BA, georefId: "0642" },
    ]) {
      const r = resolverReglaGratis(reglas, d);
      expect("regla" in r && r.aplicada).toEqual({ id: "r-mdp", nombre: "Mar del Plata", alcance: "localidad", destino: "Mar del Plata", minimo: 82_644.63 });
    }
  });

  it("la regla de la localidad rige aunque la compra no llegue al mínimo (no cae a la nacional)", () => {
    const r = resolverReglaGratis(reglas, { provinciaClave: BA, localidad: "Mar del Plata" });
    expect("regla" in r && r.regla.id).toBe("r-mdp");
  });

  it("una localidad sin regla propia usa la provincia o el país", () => {
    const bahia = resolverReglaGratis(reglas, { provinciaClave: BA, localidad: "Bahía Blanca" });
    expect("regla" in bahia && bahia.aplicada.alcance).toBe("pais");
    const cba = resolverReglaGratis(reglas, { provinciaClave: "cordoba", localidad: "Villa María" });
    expect("regla" in cba && cba.aplicada).toMatchObject({ alcance: "provincia", destino: "Córdoba", minimo: null });
  });

  it("homónimos: San Martín de Mendoza no aplica a San Martín de Buenos Aires", () => {
    const ba = resolverReglaGratis([SAN_MARTIN_MZA], { provinciaClave: BA, localidad: "San Martín" });
    expect(ba).toEqual({ motivo: "fuera_de_alcance" });
    const mza = resolverReglaGratis([SAN_MARTIN_MZA], { provinciaClave: "mendoza", localidad: "San Martín" });
    expect("regla" in mza && mza.regla.id).toBe("r-smm");
  });

  it("una regla inactiva no rige", () => {
    const r = resolverReglaGratis([{ ...MDP, activo: false }, NACIONAL], { provinciaClave: BA, localidad: "Mar del Plata" });
    expect("regla" in r && r.regla.id).toBe("r-pais");
  });

  it("sólo provincia y sólo reglas por localidad: pide la localidad", () => {
    expect(resolverReglaGratis([MDP], { provinciaClave: BA })).toEqual({ motivo: "sin_localidad" });
    expect(hayLocalidadesEn([MDP], "Buenos Aires")).toBe(true);
    expect(hayLocalidadesEn([MDP], "cordoba")).toBe(false);
  });

  it("sólo provincia con regla nacional: rige la nacional", () => {
    const r = resolverReglaGratis([MDP, NACIONAL], { provinciaClave: BA });
    expect("regla" in r && r.regla.id).toBe("r-pais");
  });

  it("sin provincia: sólo la nacional sola; con reglas más específicas no promete", () => {
    const sola = resolverReglaGratis([NACIONAL], { provinciaClave: null });
    expect("regla" in sola && sola.regla.id).toBe("r-pais");
    expect(resolverReglaGratis([MDP, NACIONAL], { provinciaClave: null })).toEqual({ motivo: "sin_ubicacion" });
    expect(resolverReglaGratis([MDP], { provinciaClave: null })).toEqual({ motivo: "sin_ubicacion" });
  });

  it("localidad conocida sin regla y sin provincia ni país: fuera de alcance", () => {
    expect(resolverReglaGratis([MDP], { provinciaClave: BA, localidad: "Bahía Blanca" })).toEqual({ motivo: "fuera_de_alcance" });
  });

  it("el georefId no confiable (servidor) se ignora: decide el nombre", () => {
    const r = resolverReglaGratis([MDP], { provinciaClave: BA, localidad: "Bahía Blanca", georefId: "0642" }, { confiarGeorefId: false });
    expect(r).toEqual({ motivo: "fuera_de_alcance" });
    const conNombre = resolverReglaGratis([MDP], { provinciaClave: BA, localidad: "Mar del Plata", georefId: "9999" }, { confiarGeorefId: false });
    expect("regla" in conNombre && conNombre.regla.id).toBe("r-mdp");
  });

  it("un georefId confiable distinto bloquea el match por nombre", () => {
    expect(resolverReglaGratis([MDP], { provinciaClave: BA, localidad: "Mar del Plata", georefId: "9999" })).toEqual({ motivo: "fuera_de_alcance" });
  });

  it("punto verificado: gana el rectángulo más chico (Batán dentro de Mar del Plata)", () => {
    const batan = resolverReglaGratis(reglas, { provinciaClave: BA, localidad: "General Pueyrredon", punto: { lat: -38.0, lon: -57.7 } }, { confiarGeorefId: false });
    expect("regla" in batan && batan.regla.id).toBe("r-batan");
    const mdp = resolverReglaGratis(reglas, { provinciaClave: BA, localidad: "Gral Pueyrredon", punto: { lat: -38.0, lon: -57.55 } }, { confiarGeorefId: false });
    expect("regla" in mdp && mdp.regla.id).toBe("r-mdp");
  });

  it("empate entre destinos de reglas distintas: gana el orden, luego el nombre", () => {
    const a: ReglaGratis = { ...MDP, id: "a", nombre: "B", orden: 2 };
    const b: ReglaGratis = { ...MDP, id: "b", nombre: "A", orden: 1 };
    const c: ReglaGratis = { ...MDP, id: "c", nombre: "A0", orden: 1 };
    const r = resolverReglaGratis([a, c, b], { provinciaClave: BA, localidad: "mdp" });
    expect("regla" in r && r.regla.id).toBe("b");
  });
});

describe("reglaLegada y snapshot", () => {
  it("las columnas viejas pasan a una regla única", () => {
    expect(reglaLegada({ alcance: "pais", provincias: [], minimo: 50_000 })).toMatchObject([{ id: "legacy", minimo: 50_000, destinos: [{ tipo: "pais" }] }]);
    const prov = reglaLegada({ alcance: "provincias", provincias: ["misiones", "corrientes"], minimo: null });
    expect(prov[0].destinos.map((d) => d.provinciaClave)).toEqual(["misiones", "corrientes"]);
    expect(reglaLegada({ alcance: "provincias", provincias: [], minimo: null })).toEqual([]);
  });

  it("snapshot v1", () => {
    expect(snapshotRegla({ id: "r", nombre: "Mar del Plata", alcance: "localidad", destino: "Mar del Plata", minimo: 82_644.63 })).toEqual({
      v: 1,
      id: "r",
      nombre: "Mar del Plata",
      alcance: "localidad",
      destino: "Mar del Plata",
      minimo: 82_644.63,
    });
  });
});
