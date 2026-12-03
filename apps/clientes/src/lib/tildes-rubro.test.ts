import { describe, expect, it } from "vitest";
import { conTilde, conTildes } from "./tildes-rubro";

describe("conTilde", () => {
  it("repone la tilde de palabras del rubro, en sus cuatro formas los adjetivos", () => {
    expect(conTilde("magnetico")).toBe("magnético");
    expect(conTilde("electricas")).toBe("eléctricas");
    expect(conTilde("termomagneticos")).toBe("termomagnéticos");
    expect(conTilde("inalambrica")).toBe("inalámbrica");
    expect(conTilde("lampara")).toBe("lámpara");
    expect(conTilde("bateria")).toBe("batería");
    expect(conTilde("diametro")).toBe("diámetro");
  });
  it("lo demás queda igual (incluida la ñ y lo ambiguo)", () => {
    expect(conTilde("cable")).toBe("cable");
    expect(conTilde("baño")).toBe("baño");
    expect(conTilde("publico")).toBe("publico");
    expect(conTilde("termino")).toBe("termino");
  });
});

describe("conTildes", () => {
  it("respeta la mayúscula inicial y deja el resto del texto", () => {
    expect(conTildes("Protecciones electricas")).toBe("Protecciones eléctricas");
    expect(conTildes("Lampara bulbo 12W, E27")).toBe("Lámpara bulbo 12W, E27");
    expect(conTildes("Pilas y baterias")).toBe("Pilas y baterías");
    expect(conTildes("RELES")).toBe("RELÉS");
  });
});

describe("palabras que son propiedades de un objeto", () => {
  it("«constructor», «toString» o «__proto__» en un nombre quedan como vienen", () => {
    expect(conTilde("constructor")).toBe("constructor");
    expect(conTildes("CONSTRUCTOR toString __proto__ hasOwnProperty")).toBe("CONSTRUCTOR toString __proto__ hasOwnProperty");
  });
});
