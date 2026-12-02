import { describe, expect, it } from "vitest";
import { ordenarRelacionados, tipoDeNombre, type CandidatoRelacionado } from "./relacionados-ranking";

const c = (id: string, name: string, price: number, brand = "Marca A"): CandidatoRelacionado => ({ id, name, brand, price });

describe("tipoDeNombre", () => {
  it("toma la primera palabra, sin tildes ni plural simple", () => {
    expect(tipoDeNombre("Generador naftero 2800W")).toBe("generador");
    expect(tipoDeNombre("Hidrolavadoras 1400W")).toBe("hidrolavadora");
    expect(tipoDeNombre("Cortacésped eléctrico")).toBe("cortacesped");
  });
  it("saltea códigos y números iniciales; sin palabras devuelve vacío", () => {
    expect(tipoDeNombre("1800W Amoladora angular")).toBe("amoladora");
    expect(tipoDeNombre("100 2900")).toBe("");
    expect(tipoDeNombre("")).toBe("");
  });
});

describe("ordenarRelacionados", () => {
  const origen = { id: "g1", name: "Generador naftero 2800W", brand: "Marca A", price: 850_000 };

  it("el mismo tipo va primero y las abrazaderas baratas no entran", () => {
    const candidatos = [
      c("a1", "Abrazadera de manguera tipo americano", 133),
      c("a2", "Abrazadera de manguera tipo americano", 696),
      c("g2", "Generador naftero 5500W", 1_900_000),
      c("m1", "Motobomba naftera 2 pulgadas", 700_000),
      c("h1", "Hidrolavadora 1800W", 300_000),
    ];
    expect(ordenarRelacionados(origen, candidatos, 8)).toEqual(["g2", "m1"]);
  });

  it("un producto de otro tipo necesita precio del mismo orden Y una palabra en común", () => {
    const candidatos = [
      c("t1", "Tablero de transferencia para generador naftero", 400_000),
      c("e1", "Escalera extensible", 750_000),
      c("a1", "Abrazadera para generador naftero", 133),
    ];
    expect(ordenarRelacionados(origen, candidatos, 8)).toEqual(["t1"]);
  });

  it("el mismo tipo entra aunque el precio sea muy distinto", () => {
    expect(ordenarRelacionados(origen, [c("g3", "Generador trifásico 20kW", 9_000_000)], 8)).toEqual(["g3"]);
  });

  it("no incluye al propio producto", () => {
    expect(ordenarRelacionados(origen, [c("g1", "Generador naftero 2800W", 850_000)], 8)).toEqual([]);
  });

  it("entre iguales, gana la misma marca y después el precio más cercano", () => {
    const candidatos = [
      c("g2", "Generador diésel 3000W", 900_000, "Marca B"),
      c("g3", "Generador diésel 3500W", 1_200_000, "Marca A"),
      c("g4", "Generador diésel 2500W", 860_000, "Marca B"),
    ];
    expect(ordenarRelacionados(origen, candidatos, 8)).toEqual(["g3", "g4", "g2"]);
  });

  it("respeta la cantidad y devuelve menos si no hay más parecidos", () => {
    const candidatos = [c("g2", "Generador A", 800_000), c("g3", "Generador B", 900_000), c("g4", "Generador C", 950_000)];
    expect(ordenarRelacionados(origen, candidatos, 2)).toHaveLength(2);
    expect(ordenarRelacionados(origen, [c("a1", "Abrazadera", 100)], 8)).toEqual([]);
  });

  it("sin precio en el origen sólo se muestran los del mismo tipo", () => {
    const sinPrecio = { ...origen, price: 0 };
    expect(ordenarRelacionados(sinPrecio, [c("g2", "Generador X", 1), c("t1", "Tablero", 400_000)], 8)).toEqual(["g2"]);
  });

  it("para completar con hermanas, un producto de otro tipo entra sólo por precio (hasta 3 veces) y los que comparten palabra van primero", () => {
    const o = { id: "a1", name: "Aspersor oscilante 15 boquillas", brand: "M", price: 40_000 };
    const hermanas = [
      c("h1", "Manguera de riego 15m", 38_000),
      c("h2", "Pico de jardín", 90_000),
      c("h3", "Aspersores de jardín dobles", 70_000),
      c("h4", "Motosierra a nafta", 900_000),
    ];
    expect(ordenarRelacionados(o, hermanas, 8)).toEqual(["h3"]);
    expect(ordenarRelacionados(o, hermanas, 8, { sinPalabraComun: true, factorPrecio: 3 })).toEqual(["h3", "h1", "h2"]);
  });
});
