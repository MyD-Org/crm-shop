import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { REGISTRO, infracciones } from "@/test/registro-usted";
import { AVISO_ELEGIR_CATEGORIA, AVISO_ELEGIR_CATEGORIA_ESPECIFICA } from "@/lib/catalogo-vista";

/**
 * Registro por marca (CLAUDE.md raíz) de los textos del panel de facetas por tipo (change
 * catalogo-filtros-ux): el voseo sólo dentro de `r(…)`; los avisos del panel, neutros.
 */
const CARPETA = fileURLToPath(new URL(".", import.meta.url));

describe("panel de filtros por tipo: registro por marca", () => {
  it("sin voseo suelto ni coloquialismos en el panel y los chips", () => {
    const encontrados = ["CatalogoFiltros.tsx", "CatalogoChips.tsx"].flatMap((n) =>
      infracciones(readFileSync(join(CARPETA, n), "utf8"), REGISTRO).map((m) => `${n}:${m}`),
    );
    expect(encontrados, encontrados.join("\n")).toEqual([]);
  });

  it("los avisos del panel van neutros: sirven a la tienda de vos y a la de usted", () => {
    for (const aviso of [AVISO_ELEGIR_CATEGORIA, AVISO_ELEGIR_CATEGORIA_ESPECIFICA]) {
      expect(REGISTRO.test(aviso)).toBe(false);
      expect(aviso).not.toMatch(/\bElija\b/);
      expect(aviso.startsWith("Al elegir ")).toBe(true);
    }
  });
});
