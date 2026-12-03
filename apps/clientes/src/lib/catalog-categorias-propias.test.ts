import { beforeEach, describe, expect, it, vi } from "vitest";
import { ACTIVO_EN_TIENDA, dbGrabadora, sinLecturaDelArbol, esLecturaDelArbol, type ConsultaGrabada } from "@/db/__fixtures__/db-grabadora";

/**
 * Categorías propias del CRM en la tienda: el árbol que llega por la sync del
 * overlay manda sobre las categorías de Alegra en el menú, las facetas y el
 * filtro. Sin árbol (sync nunca corrida), todo sigue como antes.
 */

let grabadora = dbGrabadora();
vi.mock("@/db", () => ({ getDb: () => grabadora.db }));

import { arbolCompletoConConteo, getFacetaCategorias, categoriasPlanasConConteo, enArbolConConteo, getCategorias, rutaEnArbol, getFacetas, getPaginaCatalogo } from "./catalog";

const ILUMINACION = "11111111-1111-4111-8111-111111111111";
const FOCOS = "22222222-2222-4222-8222-222222222222";
const TIRAS = "33333333-3333-4333-8333-333333333333";
const ELECTRICIDAD = "44444444-4444-4444-8444-444444444444";
const SEGURIDAD = "55555555-5555-4555-8555-555555555555";

/** Filas del árbol en el orden de columnas de la consulta: id, parentId, nombre, orden. */
const ARBOL: unknown[][] = [
  [ELECTRICIDAD, null, "ELECTRICIDAD", 1],
  [ILUMINACION, null, "ILUMINACION", 0],
  [FOCOS, ILUMINACION, "Focos led", 0],
  [TIRAS, ILUMINACION, "Tiras led", 1],
  [SEGURIDAD, null, "SEGURIDAD", 2],
];

const esConteoPorCategoria = (c: ConsultaGrabada) => c.sql.includes('group by "public"."catalog_overlay"."categoria_id"');

/** Árbol cargado; productos: 3 directos en ILUMINACION, 2 en Focos led, 4 en ELECTRICIDAD. */
function conArbol() {
  return dbGrabadora((c) => {
    if (esLecturaDelArbol(c)) return ARBOL;
    if (esConteoPorCategoria(c)) return [[ILUMINACION, 3], [FOCOS, 2], [ELECTRICIDAD, 4]];
    if (c.sql.includes("count(*)")) return [[1]];
    return [];
  });
}

beforeEach(() => {
  vi.stubEnv("SHOP_TENANT_ID", "tenant-test");
  grabadora = dbGrabadora((c) => (c.sql.includes("count(*)") ? [[1]] : []));
});

describe("rutaEnArbol", () => {
  const nodos = ARBOL.map(([id, parentId, nombre, orden]) => ({
    id: id as string,
    parentId: parentId as string | null,
    nombre: nombre as string,
    orden: orden as number,
  }));

  it("de la raíz a la categoría", () => {
    expect(rutaEnArbol(nodos, FOCOS)).toEqual(["ILUMINACION", "Focos led"]);
    expect(rutaEnArbol(nodos, ILUMINACION)).toEqual(["ILUMINACION"]);
  });

  it("vacía si la categoría no está o cuelga de una que no está (inactiva)", () => {
    expect(rutaEnArbol(nodos, "no-existe")).toEqual([]);
    expect(rutaEnArbol(nodos.filter((n) => n.id !== ILUMINACION), FOCOS)).toEqual([]);
  });
});

describe("enArbolConConteo", () => {
  const nodos = ARBOL.map(([id, parentId, nombre, orden]) => ({
    id: id as string,
    parentId: parentId as string | null,
    nombre: nombre as string,
    orden: orden as number,
  }));

  it("suma cada producto en su categoría y en todas las que la contienen", () => {
    const r = enArbolConConteo(nodos, new Map([[FOCOS, 2], [ILUMINACION, 3]]));
    expect(r).toEqual([
      { label: "ILUMINACION", count: 5, nivel: 1 },
      { label: "Focos led", count: 2, nivel: 2 },
    ]);
  });

  it("respeta el orden del CRM y pone cada rama completa antes de la siguiente", () => {
    const r = enArbolConConteo(nodos, new Map([[ELECTRICIDAD, 1], [TIRAS, 1], [FOCOS, 1], [SEGURIDAD, 1]]));
    expect(r.map((f) => f.label)).toEqual(["ILUMINACION", "Focos led", "Tiras led", "ELECTRICIDAD", "SEGURIDAD"]);
  });

  it("una categoría sin productos no aparece", () => {
    const r = enArbolConConteo(nodos, new Map([[ELECTRICIDAD, 1]]));
    expect(r.map((f) => f.label)).toEqual(["ELECTRICIDAD"]);
  });

  it("lo que cuelga de una categoría inactiva (fuera del árbol) no se muestra", () => {
    const sinIluminacion = nodos.filter((n) => n.id !== ILUMINACION);
    const r = enArbolConConteo(sinIluminacion, new Map([[FOCOS, 2]]));
    expect(r).toEqual([]);
  });
});

describe("arbolCompletoConConteo", () => {
  const nodos = ARBOL.map(([id, parentId, nombre, orden]) => ({
    id: id as string,
    parentId: parentId as string | null,
    nombre: nombre as string,
    orden: orden as number,
  }));

  it("conserva las categorías del catálogo, con 0 las que el filtro deja afuera", () => {
    const base = new Map([[FOCOS, 2], [ELECTRICIDAD, 4]]);
    const r = arbolCompletoConConteo(nodos, base, new Map([[FOCOS, 1]]));
    expect(r).toEqual([
      { label: "ILUMINACION", count: 1, nivel: 1 },
      { label: "Focos led", count: 1, nivel: 2 },
      { label: "ELECTRICIDAD", count: 0, nivel: 1 },
    ]);
  });
});

describe("categoriasPlanasConConteo", () => {
  it("conserva el orden y las categorías del catálogo; las que el filtro deja afuera cuentan 0", () => {
    const base = [{ label: "A", count: 5 }, { label: "B", count: 3 }, { label: "C", count: 1 }];
    expect(categoriasPlanasConConteo(base, [{ label: "C", count: 1 }, { label: "A", count: 2 }])).toEqual([
      { label: "A", count: 2 },
      { label: "B", count: 0 },
      { label: "C", count: 1 },
    ]);
  });
});

describe("filtro por categoría", () => {
  it("con árbol, busca en el subárbol de la categoría por la clasificación del CRM", async () => {
    await getPaginaCatalogo("principal", { soloVisibles: false, filtros: { categorias: ["ILUMINACION"] } });
    for (const { sql, params } of sinLecturaDelArbol(grabadora.consultas)) {
      expect(sql).toContain("with recursive arbol");
      expect(sql).toContain('"public"."catalog_overlay"."categoria_id" in');
      expect(params).toContain("ILUMINACION");
      expect(params).toContain("tenant-test");
    }
  });

  it("sin árbol cae a la categoría de Alegra, en la misma consulta", async () => {
    await getPaginaCatalogo("principal", { soloVisibles: false, filtros: { categorias: ["ILUMINACION"] } });
    for (const { sql } of sinLecturaDelArbol(grabadora.consultas)) {
      expect(sql).toMatch(/not exists \(select 1 from "public"\."shop_categories" where activa and tenant_id = \$\d+\)/);
      expect(sql).toContain('"catalog_categories_shop"."name" in');
    }
  });
});

describe("facetas de categorías", () => {
  it("con árbol, salen del árbol con los conteos sumados y el nivel", async () => {
    grabadora = conArbol();
    const { categorias } = await getFacetas("principal", {}, false);
    expect(categorias).toEqual([
      { label: "ILUMINACION", count: 5, nivel: 1 },
      { label: "Focos led", count: 2, nivel: 2 },
      { label: "ELECTRICIDAD", count: 4, nivel: 1 },
    ]);
    expect(sinLecturaDelArbol(grabadora.consultas).some((c) => c.sql.includes('group by "catalog_categories_shop"."name"'))).toBe(false);
  });

  it("con búsqueda, el árbol sigue completo: lo que la búsqueda deja afuera cuenta 0", async () => {
    // Primero el conteo del catálogo sin filtros, después el de la búsqueda (sólo 1 foco).
    let conteos = 0;
    grabadora = dbGrabadora((c) => {
      if (esLecturaDelArbol(c)) return ARBOL;
      if (esConteoPorCategoria(c)) return ++conteos === 1 ? [[ILUMINACION, 3], [FOCOS, 2], [ELECTRICIDAD, 4]] : [[FOCOS, 1]];
      return [];
    });
    const { categorias } = await getFacetas("principal", { texto: { q: "foco" } }, false);
    expect(categorias).toEqual([
      { label: "ILUMINACION", count: 1, nivel: 1 },
      { label: "Focos led", count: 1, nivel: 2 },
      { label: "ELECTRICIDAD", count: 0, nivel: 1 },
    ]);
  });

  it("sin árbol y con búsqueda, siguen todas las categorías de Alegra, con 0 las que no cuentan", async () => {
    let conteos = 0;
    grabadora = dbGrabadora((c) => {
      if (c.sql.includes('group by "catalog_categories_shop"."name"')) {
        return ++conteos === 1 ? [["ILUMINACION", 5], ["ELECTRICIDAD", 4]] : [["ILUMINACION", 1]];
      }
      return [];
    });
    const { categorias } = await getFacetas("principal", { texto: { q: "foco" } }, false);
    expect(categorias).toEqual([
      { label: "ILUMINACION", count: 1 },
      { label: "ELECTRICIDAD", count: 0 },
    ]);
  });

  it("sinFacetaCategorias: no se cuentan categorías (las pone el total fijo de la caché) y sale vacía", async () => {
    grabadora = conArbol();
    const f = await getFacetas("principal", { texto: { q: "foco" }, sinFacetaCategorias: true }, false);
    expect(f.categorias).toEqual([]);
    expect(sinLecturaDelArbol(grabadora.consultas).some(esConteoPorCategoria)).toBe(false);
  });

  it("el total fijo de cada categoría no depende de la búsqueda, la marca ni el precio", async () => {
    const consulta = async (filtros: Parameters<typeof getFacetaCategorias>[1]) => {
      grabadora = conArbol();
      await getFacetaCategorias("principal", filtros, false);
      return sinLecturaDelArbol(grabadora.consultas).filter(esConteoPorCategoria).map((c) => c.sql + JSON.stringify(c.params));
    };
    const fijo = await consulta({ soloStock: true });
    // El panel pide siempre lo mismo (sólo el default de stock), sin importar lo que se busque.
    expect(fijo).toEqual(await consulta({ soloStock: true }));
    // Y con la búsqueda y la marca puestas, la consulta es otra: por eso la página no la usa.
    expect(fijo).not.toEqual(await consulta({ soloStock: true, texto: { q: "foco" }, marcas: ["X"] }));
  });

  it("sin árbol, siguen agrupando por la categoría de Alegra", async () => {
    await getFacetas("principal", {}, false);
    expect(sinLecturaDelArbol(grabadora.consultas).some((c) => c.sql.includes('group by "catalog_categories_shop"."name"'))).toBe(true);
    expect(sinLecturaDelArbol(grabadora.consultas).some(esConteoPorCategoria)).toBe(false);
  });
});

describe("menú (getCategorias)", () => {
  it("con árbol, sólo las raíces con productos, en el orden del CRM", async () => {
    grabadora = conArbol();
    expect(await getCategorias("principal", false)).toEqual(["ILUMINACION", "ELECTRICIDAD"]);
  });

  it("con árbol, cuenta con el mismo criterio que la grilla (activos y con precio)", async () => {
    grabadora = conArbol();
    await getCategorias("principal", false);
    const conteo = sinLecturaDelArbol(grabadora.consultas).find(esConteoPorCategoria);
    expect(conteo?.sql).toContain(`and ${ACTIVO_EN_TIENDA} and`);
    expect(conteo?.sql).toMatch(/coalesce\(\s*case when jsonb_typeof[\s\S]*?\)\s*>\s*0/);
  });
});

describe("menú sin árbol (categorías de Alegra de la vista del CRM)", () => {
  it("una categoría con activo = false no se lista: se filtra en la consulta", async () => {
    await getCategorias("principal", false);
    const c = sinLecturaDelArbol(grabadora.consultas).find((q) => q.sql.includes('from "public"."catalog_categories_shop"'));
    const m = c?.sql.match(/"catalog_categories_shop"\."activo" = \$(\d+)/);
    expect(m, c?.sql).not.toBeNull();
    expect(c!.params[Number(m![1]) - 1]).toBe(true);
    // ...y sólo si tiene algún producto activo del mismo tenant.
    expect(c!.sql).toContain(`and ${ACTIVO_EN_TIENDA})`);
  });
});
