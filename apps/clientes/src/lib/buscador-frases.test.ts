import { describe, expect, it } from "vitest";
import { MIN_PRODUCTOS_FRASE, frasesDeNombres, frasesQueCompletan, unirSugerencias } from "./buscador-frases";

// Nombres inventados con la forma de los del catálogo (línea - tipo, variantes con « / »).
const NOMBRES = [
  "Doble Rayo 1 led x lado 12-24v / Rojo",
  "Doble Rayo 1 led x lado 12-24v / Verde",
  "Doble Rayo 12W",
  "Doble Rayo 2 led x lado 700ma",
  "Tomacorriente doble línea Norte",
  "Tomacorriente doble línea Sur",
  "Tomacorriente simple línea Norte",
  "Lámpara de pie Nórdica",
  "Lámpara de pie trípode",
  "Lámpara LED 9W E27",
  "Lámpara LED 12W E27",
  "Lámparas LED 15W E27",
  "Orión - Aplique Bidireccional 10W",
  "Vega - Aplique Bidireccional 6W",
  "Llave combinada 10 mm",
  "Llaves combinadas juego x 8",
  "Tira a tira conector",
  "Tira a tira conector rápido",
  "Campana 100W",
  "Campana 150W",
  "Faro solar 5W",
];

const textos = (frases: ReturnType<typeof frasesDeNombres>) => frases.map((f) => f.texto);

describe("frasesDeNombres", () => {
  const frases = frasesDeNombres(NOMBRES);

  it("arma frases desde el comienzo de cada parte del nombre, con tildes y en minúsculas", () => {
    expect(textos(frases)).toEqual(expect.arrayContaining(["doble rayo", "lámpara de pie", "lámpara led", "aplique bidireccional", "campana"]));
  });

  it("cuenta productos distintos: las variantes («/ Rojo», «/ Verde») son uno solo", () => {
    expect(frases.find((f) => f.texto === "doble rayo")?.productos).toBe(3);
  });

  it("no arma frases que empiezan en el medio del nombre", () => {
    expect(textos(frases)).not.toContain("doble línea");
    expect(textos(frases)).not.toContain("rayo");
  });

  it("corta en números, en palabras vacías del medio y no termina en una palabra vacía", () => {
    expect(textos(frases)).not.toContain("tira a tira");
    expect(textos(frases)).not.toContain("lámpara de");
    expect(textos(frases).some((t) => /\d/.test(t))).toBe(false);
  });

  it("singular y plural son la misma frase («llave combinada» = «llaves combinadas»)", () => {
    const llave = frases.filter((f) => f.texto.startsWith("llave"));
    expect(llave.map((f) => f.texto)).toEqual(expect.arrayContaining(["llave combinada"]));
    expect(llave.find((f) => f.texto === "llave combinada")?.productos).toBe(2);
    expect(textos(frases)).not.toContain("llaves combinadas");
  });

  it(`descarta lo que aparece en menos de ${MIN_PRODUCTOS_FRASE} productos`, () => {
    expect(textos(frases)).not.toContain("lámpara de pie nórdica");
    expect(textos(frases)).not.toContain("orión");
    expect(textos(frases)).not.toContain("faro");
  });

  it("una frase de dos palabras alcanza con un producto (en un catálogo chico es la que falta)", () => {
    expect(frases.find((f) => f.texto === "faro solar")?.productos).toBe(1);
  });

  it("suma las claves del diccionario con la grafía del catálogo, detrás de las del catálogo", () => {
    const conClaves = frasesDeNombres(NOMBRES, ["lampara de mesa", "doble rayo"]);
    const mesa = conClaves.find((f) => f.texto === "lámpara de mesa");
    expect(mesa).toEqual({ texto: "lámpara de mesa", productos: 0 });
    // Una clave que ya es frase del catálogo no se repite.
    expect(conClaves.filter((f) => f.texto === "doble rayo")).toHaveLength(1);
  });
});

describe("frasesQueCompletan", () => {
  const frases = frasesDeNombres(NOMBRES);

  it("completa lo escrito, las de más productos primero", () => {
    expect(frasesQueCompletan(frases, "lám", 4)).toEqual(["lámpara", "lámpara led", "lámpara de pie"]);
  });

  it("no distingue tildes, mayúsculas ni espacios de más", () => {
    expect(frasesQueCompletan(frases, "  LAMPARA   de ", 4)).toEqual(["lámpara de pie"]);
  });

  it("completa la segunda palabra a medio escribir", () => {
    expect(frasesQueCompletan(frases, "doble r", 4)).toEqual(["doble rayo"]);
  });

  it("no repite lo escrito y respeta el máximo", () => {
    expect(frasesQueCompletan(frases, "doble rayo", 4)).toEqual([]);
    expect(frasesQueCompletan(frases, "l", 2)).toHaveLength(2);
  });

  it("sin texto o sin lugar, nada", () => {
    expect(frasesQueCompletan(frases, "   ", 4)).toEqual([]);
    expect(frasesQueCompletan(frases, "lam", 0)).toEqual([]);
  });
});

describe("unirSugerencias", () => {
  it("las búsquedas frecuentes van primero y las frases llenan lo que queda, sin repetir", () => {
    expect(unirSugerencias(["lampara led"], ["lámpara led", "lámpara de pie", "lámpara de mesa"], [], 3)).toEqual([
      "lampara led",
      "lámpara de pie",
      "lámpara de mesa",
    ]);
  });

  it("no sugiere una frase que es el nombre de una marca (ya tiene su fila)", () => {
    expect(unirSugerencias([], ["norte", "norte aplique"], ["Norte"], 4)).toEqual(["norte aplique"]);
  });
});
