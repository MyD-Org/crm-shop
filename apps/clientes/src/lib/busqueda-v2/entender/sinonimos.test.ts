import { describe, expect, it } from "vitest";
import { raizPlural } from "../../catalogo-busqueda";
import { SINONIMOS, compactoDeFrase, expansiones } from "./sinonimos";

describe("sinónimos", () => {
  it("claves normalizadas, en singular y sin marcas ni códigos", () => {
    for (const [clave, valores] of Object.entries(SINONIMOS)) {
      expect(clave).toMatch(/^[a-z ]+$/);
      if (!clave.includes(" ")) expect(raizPlural(clave)).toBe(clave);
      expect(valores.length).toBeGreaterThan(0);
      for (const v of valores) expect(v).toMatch(/^[a-z0-9 -]+$/);
    }
    expect(Object.keys(SINONIMOS).length).toBeGreaterThanOrEqual(70);
  });

  it("expande palabras sueltas y frases, sin repetir lo que ya está en la consulta", () => {
    expect(expansiones(["foco", "calido"], "foco calido")).toEqual(["lampara", "bulbo"]);
    expect(expansiones(["proyector", "reflector"], "proyector reflector")).toEqual([]);
    expect(expansiones(["llave", "luz", "doble"], "llave de luz doble")).toEqual(
      expect.arrayContaining(["interruptor", "tecla", "modulo"]),
    );
    expect(expansiones(["termica"], "termica 20 amperes")).toEqual(["termomagnet"]);
    expect(expansiones(["nada"], "nada")).toEqual([]);
  });

  it("palabras de la calle del rubro: tira, decorativa, ajustar, luz de mesa, celu", () => {
    expect(expansiones(["tira", "led"], "tira de led")).toEqual(["neon"]);
    expect(expansiones(["neon"], "neon")).toEqual(["tira"]);
    expect(expansiones(["tira", "neon"], "tira neon")).toEqual([]);
    expect(expansiones(["decorativa"], "luz decorativa")).toEqual(["filamento", "vintage", "guirnalda"]);
    expect(expansiones(["decorativo"], "decorativo")).toEqual(["filamento", "vintage", "guirnalda"]);
    for (const verbo of ["ajustar", "ajustador", "apretar"]) {
      expect(expansiones([verbo, "tornillo"], `${verbo} tornillo`)).toEqual(["destornill", "atornill"]);
    }
    expect(expansiones(["luz", "mesa"], "luz de mesa")).toEqual(["velador", "escritorio"]);
    expect(expansiones(["foco", "celu"], "foco para usar desde el celu")).toEqual(
      expect.arrayContaining(["lampara", "bulbo", "wifi", "smart", "inteligente"]),
    );
  });

  it("frases en plural o con otra preposición cuentan igual", () => {
    expect(compactoDeFrase("campanas para el galpon")).toBe("campana galpon");
    expect(expansiones(["campana"], "campanas para el galpon")).toEqual(["galponera", "higbay"]);
    expect(expansiones(["llave", "luz"], "llave para luz")).toEqual(expect.arrayContaining(["interruptor", "tecla"]));
  });

  it("high bay y engrapadora: como lo escribe la calle y como lo escribe el catálogo", () => {
    expect(expansiones(["high", "bay"], "high bay")).toEqual(["galponera", "higbay"]);
    expect(expansiones(["highbay"], "highbay")).toEqual(["galponera", "higbay", "high"]);
    expect(expansiones(["engrampadora"], "engrampadora")).toEqual(["engrap", "abroch"]);
    expect(expansiones(["abrochadora"], "abrochadora")).toEqual(["engramp", "engrap"]);
  });

  it("sierra, motosierra y electrosierra se encuentran entre sí y traen la sierra de poda (el catálogo las escribe en una palabra)", () => {
    expect(expansiones(["motosierra"], "motosierra")).toEqual(["electrosierra", "sierra de poda"]);
    expect(expansiones(["electrosierra"], "electrosierra")).toEqual(["motosierra", "sierra de poda"]);
    expect(expansiones(["sierra"], "sierra")).toEqual(["electrosierra", "motosierra", "sierra de poda"]);
  });

  it("«deco» (línea de teclas) no expande ni es destino: no arrastra interruptores a «decorativa»", () => {
    expect(Object.hasOwn(SINONIMOS, "deco")).toBe(false);
    expect(Object.values(SINONIMOS).flat()).not.toContain("deco");
  });
});

describe("femenino en -dora", () => {
  it("toma los sinónimos de su forma en -dor", () => {
    expect(expansiones(["atornilladora"], "atornilladora")).toEqual(expansiones(["atornillador"], "atornillador"));
  });
  it("no se expande a su propia forma en -dor", () => {
    expect(expansiones(["atornilladora"], "atornilladora")).not.toContain("atornillador");
  });
});
