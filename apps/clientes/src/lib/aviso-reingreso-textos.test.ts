import { describe, expect, it } from "vitest";
import { infracciones, REGISTRO } from "@/test/registro-usted";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { textosDe } from "@/lib/registro";
import { erroresAviso, textosAviso, textosBaja } from "./aviso-reingreso-textos";

const fuente = readFileSync(fileURLToPath(new URL("./aviso-reingreso-textos.ts", import.meta.url)), "utf8");
const usted = textosDe("usted");
const TEXTOS = textosAviso(usted);
const ERRORES = erroresAviso(usted);
// Los textos con parámetro se evalúan con un valor de ejemplo.
const valores = (o: object) =>
  Object.values(o).map((t) => (typeof t === "function" ? t("ana@cliente.example") : t) as string);
const todos = [...valores(TEXTOS), ...valores(ERRORES), ...valores(textosBaja(usted))];

describe("textos del aviso de reingreso", () => {
  it("en una tienda de usted: sin tuteo ni voseo; el voseo del código sólo dentro de r(…)", () => {
    expect(infracciones(fuente, REGISTRO)).toEqual([]);
    for (const t of todos) expect(t).not.toMatch(REGISTRO);
  });

  it("en una tienda de vos le habla de vos", () => {
    const vos = textosDe("vos");
    expect(textosAviso(vos).descripcion).toBe(
      "Dejanos tu correo y te avisamos cuando este producto vuelva a estar disponible.",
    );
    expect(erroresAviso(vos).demasiados).toBe("Demasiados intentos. Probá más tarde.");
    expect(textosBaja(vos).hecho).toMatch(/^Te diste de baja/);
  });

  it("no usan dominios reales (solo reservados .example)", () => {
    const dominios = fuente.match(/[a-z0-9-]+\.(?:com|com\.ar|ar|net|org|io)\b/gi) ?? [];
    expect(dominios).toEqual([]);
  });

  it("la confirmación no promete reserva ni precio", () => {
    expect(TEXTOS.ok).toBe("Listo. Le avisaremos por correo cuando vuelva a estar disponible.");
    for (const t of [TEXTOS.ok, TEXTOS.okEncargar]) expect(t).not.toMatch(/reserv|precio/i);
  });

  it("el mensaje de rate limit es el acordado", () => {
    expect(ERRORES.demasiados).toBe("Demasiados intentos. Inténtelo más tarde.");
  });
});
