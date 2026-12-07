import { describe, expect, it } from "vitest";
import { REGISTRO } from "@/test/registro-usted";
import { MENSAJES_AL_CHAT, TEXTOS_CUENTENOS, TEXTOS_DUDAS_PRODUCTO, TEXTOS_TEASER } from "./textos";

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
