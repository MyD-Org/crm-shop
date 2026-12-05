import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { CONTEXTO, LUGARES } from "./entender/terminos";
import { FRASES_QUE_RESUELVEN, SINONIMOS } from "./entender/sinonimos";
import { VERSION_REGLAS_PLAN } from "./servidor";

/**
 * Los planes de búsqueda se guardan sin vencimiento (`shop.busqueda_interpretaciones`) con sus términos
 * ya calculados: si cambia el diccionario y no sube `VERSION_REGLAS_PLAN`, las consultas que ya se
 * hicieron siguen con los términos viejos (pasó con «doble rayo» en v10). Este test ata la huella del
 * diccionario a la versión.
 *
 * Si falla: subí `VERSION_REGLAS_PLAN` en servidor.ts (con su línea en el comentario) y AGREGÁ una
 * entrada nueva con la huella que muestra el error. No se pisa la huella de una versión ya publicada:
 * eso es justo lo que deja planes viejos sirviendo.
 */
const HUELLA_POR_VERSION: Readonly<Record<number, string>> = {
  11: "d4fc6f48f70fcb2d",
  12: "4b95beb48357861f",
};

function huellaDiccionario(): string {
  const datos = {
    sinonimos: Object.entries(SINONIMOS).sort(([a], [b]) => a.localeCompare(b)),
    frases: Object.entries(FRASES_QUE_RESUELVEN).sort(([a], [b]) => a.localeCompare(b)),
    lugares: [...LUGARES].sort(),
    contexto: [...CONTEXTO].sort(),
  };
  return createHash("sha256").update(JSON.stringify(datos)).digest("hex").slice(0, 16);
}

describe("versión de las reglas del plan", () => {
  it("el diccionario no cambia sin subir VERSION_REGLAS_PLAN", () => {
    expect({ version: VERSION_REGLAS_PLAN, huella: huellaDiccionario() }).toEqual({
      version: VERSION_REGLAS_PLAN,
      huella: HUELLA_POR_VERSION[VERSION_REGLAS_PLAN],
    });
  });
});
