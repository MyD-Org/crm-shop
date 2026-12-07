import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { textosDe, type Registro } from "@/lib/registro";
import { REGISTRO, infracciones } from "@/test/registro-usted";
import {
  EJEMPLOS_PLACEHOLDER,
  TEXTOS_FRANJA,
  TEXTOS_SUGERENCIAS,
  placeholderDe,
  textosGuia,
  textosSinResultados,
} from "./textos";

/** Todos los textos de una marca, con las funciones evaluadas con un ejemplo. */
function todos(registro: Registro): string[] {
  const valores = (o: object): string[] =>
    Object.values(o).flatMap((v) =>
      typeof v === "function" ? [String(v("ejemplo"))] : typeof v === "string" ? [v] : Array.isArray(v) ? v.flatMap((x) => (typeof x === "string" ? [x] : valores(x))) : valores(v),
    );
  const r = textosDe(registro);
  return [
    ...valores(TEXTOS_FRANJA),
    ...valores(textosSinResultados(r)),
    ...valores(textosGuia(r)),
    ...valores(TEXTOS_SUGERENCIAS),
    ...EJEMPLOS_PLACEHOLDER.map(placeholderDe),
  ];
}

const fuente = readFileSync(fileURLToPath(new URL("./textos.ts", import.meta.url)), "utf8");

describe("copy de la búsqueda inteligente", () => {
  it("tienda de usted: sin voseo ni tuteo", () => {
    const malos = todos("usted").filter((t) => REGISTRO.test(t));
    expect(malos).toEqual([]);
  });

  it("el voseo del código sólo va dentro de r(…)", () => {
    expect(infracciones(fuente, REGISTRO)).toEqual([]);
  });

  it("tienda de vos: le habla de vos", () => {
    const vos = textosDe("vos");
    expect(textosGuia(vos).titulo).toBe("Podés buscar por");
    expect(textosSinResultados(vos).alternativas).toBe("Quizás te sirva:");
    expect(textosSinResultados(textosDe("usted")).alternativas).toBe("Quizás le sirva:");
  });

  it("los textos con la consulta la citan", () => {
    const TEXTOS_SIN_RESULTADOS = textosSinResultados(textosDe("usted"));
    expect(TEXTOS_FRANJA.texto("luz patio")).toBe("Búsqueda: «luz patio»");
    expect(TEXTOS_SIN_RESULTADOS.sinFiltros("luz patio")).toBe("Buscar «luz patio» sin filtros");
    expect(TEXTOS_SIN_RESULTADOS.titulo("x")).toContain('"x"');
    // Sin número (decisión 29/11): el total del desplegable no es el del Enter.
    expect(TEXTOS_SUGERENCIAS.verTodos).toBe("Ver todos");
    expect(TEXTOS_SUGERENCIAS.enCategoria("Reflectores")).toBe("en Reflectores");
  });
});
