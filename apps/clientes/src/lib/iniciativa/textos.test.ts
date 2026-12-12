import { describe, expect, it } from "vitest";
import { REGISTRO } from "@/test/registro-usted";
import { MENSAJES_AL_CHAT, TEXTOS_CUENTENOS, TEXTOS_DUDAS_PRODUCTO, TEXTOS_TEASER, textosCuentenos, textosDudasProducto } from "./textos";
import { textosDe } from "@/lib/registro";

const valores = (o: object): string[] =>
  Object.values(o).flatMap((v) =>
    typeof v === "function" ? [String(v("ejemplo"))] : typeof v === "string" ? [v] : Array.isArray(v) ? v.filter((x) => typeof x === "string") : valores(v),
  );

describe("copy de la iniciativa del asesor", () => {
  it("lo que ve el visitante: sin voseo suelto (la de vos la pone quien lo muestra)", () => {
    const todos = [TEXTOS_DUDAS_PRODUCTO, TEXTOS_CUENTENOS, TEXTOS_TEASER].flatMap(valores);
    expect(todos.filter((t) => REGISTRO.test(t))).toEqual([]);
  });

  it("las frases del teaser (neutras: sirven a cualquier trato de marca)", () => {
    expect(TEXTOS_TEASER.sinResultados).toBe("¿Sin resultados? Puedo ayudar a elegir.");
    expect(TEXTOS_TEASER.busquedas).toBe("¿Una ayuda para encontrarlo más rápido?");
    expect(TEXTOS_TEASER.ficha).toBe("¿Dudas sobre este producto?");
    expect(TEXTOS_TEASER.aceptar).toBe("Sí, quiero ayuda");
  });

  it("el teaser tampoco usa usted: neutro", () => {
    const todos = valores(TEXTOS_TEASER);
    expect(todos.filter((t) => /\b(su|sus|le|usted)\b|ayúdeme|Consulte|Toque/i.test(t))).toEqual([]);
  });

  it("los mensajes con consultas las citan", () => {
    expect(MENSAJES_AL_CHAT.sinResultados("luz patio")).toContain("«luz patio»");
    expect(MENSAJES_AL_CHAT.busquedas(["a", "b"])).toContain("«a», «b»");
  });
});

describe("copy de la iniciativa: trato de la marca", () => {
  it("usted es la constante de siempre; vos con su versión", () => {
    const usted = textosDe("usted");
    const vos = textosDe("vos");
    expect(textosDudasProducto(usted).bajada).toBe("Consulte al asesor. Toque una pregunta para empezar.");
    expect(textosDudasProducto(vos).bajada).toBe("Consultá al asesor. Tocá una pregunta para empezar.");
    expect(textosCuentenos(usted).etiqueta).toBe(TEXTOS_CUENTENOS.etiqueta);
    expect(textosCuentenos(vos).etiqueta).toBe("Qué necesitás");
  });
});
