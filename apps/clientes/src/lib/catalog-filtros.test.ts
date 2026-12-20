import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dbGrabadora, sinLecturaDelArbol, type ConsultaGrabada } from "@/db/__fixtures__/db-grabadora";

/**
 * Forma del SQL de los filtros nuevos del catálogo (precio, stock), del rango
 * de precio que alimenta el slider y del orden por defecto. Ejecuta las
 * funciones reales contra un cliente que sólo anota el SQL: no hay base.
 */

let grabadora = dbGrabadora();
vi.mock("@/db", () => ({ getDb: () => grabadora.db }));

import { getFacetas, getPaginaCatalogo } from "./catalog";
import { filtrosDeEstado, leerEstado } from "./catalogo-url";
import { ATRIBUTOS } from "./catalogo-atributos";

/** count(*) = 1 para que la página también dispare la consulta de filas. */
const conConteo = (c: ConsultaGrabada) =>
  c.sql.startsWith("select count(*)::int") ? [[1]] : undefined;

beforeEach(() => {
  vi.stubEnv("SHOP_TENANT_ID", "tenant-test");
  grabadora = dbGrabadora(conConteo);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/**
 * El precio exhibido en SQL termina en `* (1 + coalesce(iva, 0) / 100)`; el
 * predicado de rango compara ESA expresión (no el neto) contra un parámetro.
 */
const PRECIO_MINIMO = /\/ 100\) >= \$\d+/g;
const PRECIO_MAXIMO = /\/ 100\) <= \$\d+/g;
// Disponible: stock de la vista del CRM menos lo reservado por pedidos vivos
// (ver stock-disponible.ts).
const STOCK = /coalesce\("stock_reservado"\."qty", 0\)\) end\) is null or \(case when .*coalesce\("stock_reservado"\."qty", 0\)\) end\) > 0/;
const cuenta = (sql: string, re: RegExp) => sql.match(re)?.length ?? 0;
/** Sin el ORDER BY: "Destacados" ordena por stock, y eso no es un filtro. */
const sinOrden = (sql: string) => sql.split(" order by ")[0];

/** Separa las tres consultas de `getFacetas` por lo que agrupan/calculan. */
function facetas(consultas: ConsultaGrabada[]) {
  // La última: con filtros, el conteo de categorías va precedido del de todo el catálogo.
  const buscar = (pred: (sql: string) => boolean) => {
    const c = consultas.findLast((c) => pred(c.sql));
    if (!c) throw new Error("consulta no encontrada");
    return c;
  };
  return {
    categorias: buscar((s) => s.includes('group by "catalog_categories_shop"."name"')),
    marcas: buscar((s) => s.includes("group by (case when")),
    precio: buscar((s) => s.includes("floor(min(")),
  };
}

describe("filtro por rango de precio (SQL-1)", () => {
  it("con mínimo y máximo, el conteo y la página comparan el precio exhibido con los dos", async () => {
    await getPaginaCatalogo("principal", { soloVisibles: false, filtros: { precioMin: 500, precioMax: 50000 } });
    expect(sinLecturaDelArbol(grabadora.consultas)).toHaveLength(2);
    for (const { sql, params } of sinLecturaDelArbol(grabadora.consultas)) {
      expect(sql).toContain("jsonb_array_elements");
      expect(cuenta(sql, PRECIO_MINIMO)).toBe(1);
      expect(cuenta(sql, PRECIO_MAXIMO)).toBe(1);
      expect(params).toContain(500);
      expect(params).toContain(50000);
    }
  });

  it("sólo con mínimo, hay una sola comparación (>=) y ninguna <=", async () => {
    await getPaginaCatalogo("principal", { soloVisibles: false, filtros: { precioMin: 1000 } });
    for (const { sql, params } of sinLecturaDelArbol(grabadora.consultas)) {
      expect(cuenta(sql, PRECIO_MINIMO)).toBe(1);
      expect(cuenta(sql, PRECIO_MAXIMO)).toBe(0);
      expect(params).toContain(1000);
    }
  });

  it("sin filtros nuevos, el WHERE no menciona stock ni rango (misma forma que hoy)", async () => {
    await getPaginaCatalogo("principal", { soloVisibles: false, filtros: { categorias: ["ILUMINACION"] } });
    for (const { sql } of sinLecturaDelArbol(grabadora.consultas)) {
      expect(sinOrden(sql)).not.toMatch(STOCK);
      expect(cuenta(sql, PRECIO_MINIMO)).toBe(0);
      expect(cuenta(sql, PRECIO_MAXIMO)).toBe(0);
    }
  });
});

describe('filtro "solo con stock" (SQL-1)', () => {
  it("exige stock nulo (no inventariable) o positivo", async () => {
    await getPaginaCatalogo("principal", { soloVisibles: false, filtros: { soloStock: true } });
    expect(sinLecturaDelArbol(grabadora.consultas)).toHaveLength(2);
    for (const { sql } of sinLecturaDelArbol(grabadora.consultas)) expect(sql).toMatch(STOCK);
  });


  it("el estado por defecto de la URL (sin parámetros) no filtra por stock: lo usa para ordenar", async () => {
    await getPaginaCatalogo("principal", { soloVisibles: false, filtros: filtrosDeEstado(leerEstado({})) });
    const [conteo, pagina] = sinLecturaDelArbol(grabadora.consultas);
    expect(conteo.sql).not.toMatch(STOCK);
    const orden = pagina.sql.slice(pagina.sql.indexOf(" order by "));
    expect(pagina.sql.slice(0, pagina.sql.indexOf(" order by "))).not.toMatch(STOCK);
    expect(orden).toMatch(/^ order by \(case when /);
  });


  it("el ?stock=todos de los links viejos cae en el default: no agrega el predicado", async () => {
    await getPaginaCatalogo("principal", {
      soloVisibles: false,
      filtros: filtrosDeEstado(leerEstado({ stock: "todos" })),
    });
    for (const { sql } of sinLecturaDelArbol(grabadora.consultas)) expect(sinOrden(sql)).not.toMatch(STOCK);
  });
});

describe("facetas con precio y stock (SQL-2, SQL-3)", () => {
  it("son cuatro consultas: categorías, marcas, rango de precio y atributos", async () => {
    await getFacetas("principal", {}, false);
    expect(sinLecturaDelArbol(grabadora.consultas)).toHaveLength(4);
    const { categorias, marcas, precio } = facetas(sinLecturaDelArbol(grabadora.consultas));
    expect(categorias.sql).toContain('"catalog_categories_shop"."name"');
    // Sin marca en la vista, cuenta bajo el nombre de su categoría de Alegra
    // (p. ej. "Iluminación"), con la categoría del mismo tenant.
    expect(marcas.sql).toContain(
      'group by (case when "public"."catalog_overlay"."mostrar_marca" is false then null\n  else coalesce(nullif("catalog_products_shop_cuenta"."brand", \'\'), "catalog_categories_shop"."name") end)',
    );
    expect(marcas.sql).toMatch(/"catalog_categories_shop"\."tenant_id" = \$\d+\)/);
    // E5: el rango no cuenta los productos fuera de la cuenta de precios (sin precio).
    expect(precio.sql).toMatch(/floor\(min\([\s\S]*\/ 100\)\) filter \(where "catalog_products_shop_cuenta"\."en_cuenta"\)\)::int/);
    expect(precio.sql).toMatch(/ceil\(max\([\s\S]*\/ 100\)\) filter \(where "catalog_products_shop_cuenta"\."en_cuenta"\)\)::int/);
  });

  it("cada grupo aplica el rango de precio salvo el propio rango", async () => {
    await getFacetas("principal", { precioMin: 500, marcas: ["X"] }, false);
    const { categorias, marcas, precio } = facetas(sinLecturaDelArbol(grabadora.consultas));

    expect(cuenta(categorias.sql, PRECIO_MINIMO)).toBe(1);
    expect(categorias.sql).toContain("in ($");
    expect(categorias.params).toContain("X");

    expect(cuenta(marcas.sql, PRECIO_MINIMO)).toBe(1);
    expect(marcas.params).not.toContain("X");

    expect(cuenta(precio.sql, PRECIO_MINIMO)).toBe(0);
    expect(cuenta(precio.sql, PRECIO_MAXIMO)).toBe(0);
    expect(precio.params).toContain("X");
  });

  it("las marcas se cuentan con el stock filtrado y sin el filtro de marcas", async () => {
    await getFacetas("principal", { soloStock: true, marcas: ["GENROD"] }, false);
    const { categorias, marcas, precio } = facetas(sinLecturaDelArbol(grabadora.consultas));
    expect(marcas.sql).toMatch(STOCK);
    expect(marcas.params).not.toContain("GENROD");
    expect(categorias.sql).toMatch(STOCK);
    expect(categorias.params).toContain("GENROD");
    expect(precio.sql).toMatch(STOCK);
  });

  it("devuelve el rango como enteros a partir de la fila min/max", async () => {
    grabadora = dbGrabadora((c) =>
      c.sql.includes("floor(min(") ? [[500, 50000]] : undefined
    );
    const { precio } = await getFacetas("principal", {}, false);
    expect(precio).toEqual({ min: 500, max: 50000 });
  });

  it("sin productos que cumplan, el rango es null", async () => {
    grabadora = dbGrabadora((c) =>
      c.sql.includes("floor(min(") ? [[null, null]] : undefined
    );
    expect((await getFacetas("principal", {}, false)).precio).toBeNull();

    grabadora = dbGrabadora(() => []);
    expect((await getFacetas("principal", {}, false)).precio).toBeNull();
  });
});

describe("orden por defecto (SQL-5): destacados", () => {
  it("sin orden explícito: stock, foto, accesorio, ronda por subcategoría, árbol, nombre y alegra_id", async () => {
    await getPaginaCatalogo("principal", { soloVisibles: false });
    // Lee el árbol de categorías para el preorden y las categorías de accesorios.
    expect(grabadora.consultas.some((c) => c.sql.includes('"public"."shop_categories"'))).toBe(true);
    const pagina = sinLecturaDelArbol(grabadora.consultas)[1];
    const orden = pagina.sql.slice(pagina.sql.indexOf(" order by "));
    expect(orden).toContain("row_number() over");
    expect(orden).toContain("array_position(");
    expect(orden).toContain("jsonb_array_length(");
    expect(orden).toMatch(/"catalog_products_shop_cuenta"\."name" asc, "catalog_products_shop_cuenta"\."alegra_id" asc limit/);
    // Con stock primero, incluso antes de los destacados del admin (`catalog_overlay.orden`), que
    // van antes que todo lo automático.
    expect(orden).toMatch(/^ order by \(case when .* end\) asc, \("public"\."catalog_overlay"\."orden" is null\) asc, "public"\."catalog_overlay"\."orden" asc, first_value\(/);
  });

  it("los destacados manuales sólo se leen con orden=destacados", async () => {
    await getPaginaCatalogo("principal", { soloVisibles: false, orden: "nombre" });
    expect(grabadora.consultas[1].sql).not.toContain('"catalog_overlay"."orden"');
    await getPaginaCatalogo("principal", { soloVisibles: false, orden: "precio-asc" });
    for (const c of sinLecturaDelArbol(grabadora.consultas).slice(-2)) expect(c.sql).not.toMatch(/"catalog_overlay"\."orden"/);
  });

  it("orden=nombre sigue siendo el alfabético, sin leer el árbol", async () => {
    await getPaginaCatalogo("principal", { soloVisibles: false, orden: "nombre" });
    expect(grabadora.consultas).toHaveLength(2);
    expect(grabadora.consultas[1].sql).toMatch(/order by \(case when .* end\) asc, "catalog_products_shop_cuenta"\."name" asc limit/);
  });

  it("con stock primero en todos los órdenes; con 'Solo con stock' prendido la clave sobra", async () => {
    for (const orden of ["nombre", "precio-asc", "precio-desc", "relevancia", "destacados"] as const) {
      grabadora.consultas.length = 0;
      await getPaginaCatalogo("principal", { soloVisibles: false, orden });
      const pagina = sinLecturaDelArbol(grabadora.consultas)[1];
      expect(pagina.sql.slice(pagina.sql.indexOf(" order by "))).toMatch(/^ order by \(case when .* then 0 else 1 end\) asc, /);
    }
    grabadora.consultas.length = 0;
    await getPaginaCatalogo("principal", { soloVisibles: false, orden: "nombre", filtros: { soloStock: true } });
    expect(grabadora.consultas[1].sql).toMatch(/order by "catalog_products_shop_cuenta"\."name" asc limit/);
  });

  it("por precio conserva el desempate por nombre", async () => {
    await getPaginaCatalogo("principal", { soloVisibles: false, orden: "precio-asc" });
    const pagina = sinLecturaDelArbol(grabadora.consultas)[1];
    expect(pagina.sql).toMatch(/\/ 100\) asc, "catalog_products_shop_cuenta"\."name" asc limit/);
  });

  it('ninguna consulta menciona "ventas"', async () => {
    await getPaginaCatalogo("principal", { soloVisibles: false });
    await getFacetas("principal", {}, false);
    for (const { sql, params } of sinLecturaDelArbol(grabadora.consultas)) {
      expect(sql).not.toContain("ventas");
      expect(params).not.toContain("ventas");
    }
  });
});

describe("filtro y facetas de atributos (`atr`)", () => {
  const patron = (id: string) => ATRIBUTOS.find((a) => a.id === id)!.patron;
  const REGEX = /"shop"\.immutable_unaccent\(lower\(concat_ws\(.*?\)\)\) ~\* \$\d+/g;

  it("AND entre grupos, OR dentro del grupo, con el patrón como parámetro", async () => {
    await getPaginaCatalogo("principal", {
      soloVisibles: false,
      filtros: { atributos: ["tono-calido", "tono-frio", "apto-exterior"] },
    });
    for (const { sql, params } of sinLecturaDelArbol(grabadora.consultas)) {
      expect(cuenta(sql, REGEX)).toBe(3);
      expect(sql).toMatch(/\(.* ~\* \$\d+ or .* ~\* \$\d+\) and .* ~\* \$\d+/);
      expect(params).toContain(patron("tono-calido"));
      expect(params).toContain(patron("tono-frio"));
      expect(params).toContain(patron("apto-exterior"));
    }
  });

  it("ids desconocidos no filtran; sin atributos el WHERE no tiene `~*`", async () => {
    await getPaginaCatalogo("principal", { soloVisibles: false, filtros: { atributos: ["inventado"] } });
    await getPaginaCatalogo("principal", { soloVisibles: false, filtros: { categorias: ["ILUMINACION"] } });
    for (const { sql } of sinLecturaDelArbol(grabadora.consultas)) expect(sql).not.toContain("~*");
  });

  it("una sola consulta de facetas cuenta cada atributo con los filtros de los OTROS grupos", async () => {
    await getFacetas("principal", { atributos: ["tono-calido", "zocalo-e27"] }, false);
    const atributos = sinLecturaDelArbol(grabadora.consultas).find((c) => c.sql.includes("count(*) filter"));
    expect(atributos).toBeDefined();
    const { sql, params } = atributos!;
    expect(cuenta(sql, /count\(\*\) filter/g)).toBe(ATRIBUTOS.length);
    // El WHERE de la consulta no lleva atributos: sólo los `filter` de cada columna.
    expect(sql.split(" where ").at(-1)).not.toContain("~*");
    // "Luz fría" se cuenta con la rosca E27 aplicada pero sin "Luz cálida".
    const iFrio = params.indexOf(patron("tono-frio"));
    expect(iFrio).toBeGreaterThan(-1);
    expect(params[iFrio - 1]).toBe(patron("zocalo-e27"));
    // Las demás facetas sí filtran por los atributos tildados.
    const marcas = sinLecturaDelArbol(grabadora.consultas).find((c) => c.sql.includes("group by (case when"));
    expect(marcas!.params).toContain(patron("tono-calido"));
  });
});

describe("faceta de atributos con el flag busqueda-ia apagado", () => {
  it("sinFacetaAtributos: no se consulta y sale vacía", async () => {
    const f = await getFacetas("principal", { sinFacetaAtributos: true }, false);
    expect(f.atributos).toEqual([]);
    expect(sinLecturaDelArbol(grabadora.consultas)).toHaveLength(3);
    for (const { sql } of sinLecturaDelArbol(grabadora.consultas)) expect(sql).not.toContain("count(*) filter");
  });
});

describe("fase 2: atributos estructurados (`catalog_atributos`)", () => {
  const TABLA = '"public"."catalog_atributos"';

  it("sin `atributosEstructurados` ninguna consulta nombra la tabla (idéntico a la fase 1)", async () => {
    await getPaginaCatalogo("principal", { soloVisibles: false, filtros: { atributos: ["tono-calido"], potenciaMin: 10 } });
    await getFacetas("principal", { atributos: ["tono-calido"], potenciaMax: 50 }, false);
    for (const { sql } of sinLecturaDelArbol(grabadora.consultas)) {
      expect(sql).not.toContain("catalog_atributos");
      expect(sql).not.toContain("potencia_w");
    }
  });

  /** Un EXISTS contra la PK de catalog_atributos, con el tenant y el producto de la fila. */
  const EXISTS = /exists \(select 1 from "public"\."catalog_atributos"\s+where "public"\."catalog_atributos"\."tenant_id" = \$\d+ and "public"\."catalog_atributos"\."alegra_id" = "catalog_products_shop_cuenta"\."alegra_id"\s+and "public"\."catalog_atributos"\."clave" = \$\d+/g;

  it("con estructurados: (EXISTS estructurado OR patrón) por atributo, un solo EXISTS cada uno", async () => {
    await getPaginaCatalogo("principal", {
      soloVisibles: false,
      filtros: { atributos: ["tono-calido", "tension-220v"], atributosEstructurados: true, soloStock: false },
    });
    const [conteo, pagina] = sinLecturaDelArbol(grabadora.consultas);
    for (const { sql, params } of [conteo, pagina]) {
      expect(sql).toContain(TABLA);
      // Dos atributos ⇒ exactamente dos EXISTS en el WHERE (sin subconsultas repetidas).
      expect(cuenta(sql.split(" where (").slice(1).join(" where ("), EXISTS)).toBe(2);
      // OR con el patrón: el estructurado sólo suma productos.
      expect(sql).toMatch(/"valor_texto" in \(\$\d+, \$\d+\)\) or "shop"\.immutable_unaccent\(lower\(concat_ws\([\s\S]*?\)\)\) ~\* \$\d+\)/);
      expect(sinOrden(sql)).not.toMatch(/coalesce\(\(case when/);
      expect(params).toContain("tenant-test");
      expect(params).toEqual(expect.arrayContaining(["tono", "calido", "cct", "tension_v", 220, 230]));
      expect(params).toContain(ATRIBUTOS.find((a) => a.id === "tono-calido")!.patron);
    }
    // El jsonb por producto sólo aparece en las columnas de la página (Características), no en el WHERE.
    expect(conteo.sql).not.toContain("jsonb_object_agg");
    expect(pagina.sql.split(" where (")[0]).toContain("jsonb_object_agg");
  });

  it("potencia: los dos extremos en UN solo EXISTS sobre potencia_w, sólo con estructurados", async () => {
    await getPaginaCatalogo("principal", { soloVisibles: false, filtros: { atributosEstructurados: true, potenciaMin: 10, potenciaMax: 50, soloStock: false } });
    const [conteo] = sinLecturaDelArbol(grabadora.consultas);
    expect(cuenta(conteo.sql, EXISTS)).toBe(1);
    expect(conteo.sql).toMatch(/"valor_num" >= \$\d+ and "public"\."catalog_atributos"\."valor_num" <= \$\d+\)\)/);
    expect(conteo.params).toEqual(expect.arrayContaining(["potencia_w", 10, 50]));
  });

  it("facetas: el conteo lee el jsonb una vez por fila y usa (estructurado OR patrón)", async () => {
    await getFacetas("principal", { atributosEstructurados: true }, false);
    const conteo = sinLecturaDelArbol(grabadora.consultas).find((c) => c.sql.includes("count(*) filter"))!;
    expect(cuenta(conteo.sql, /jsonb_object_agg/g)).toBe(1);
    expect(conteo.sql).toMatch(/count\(\*\) filter \(where \(coalesce\(\(\("filas_atributos"\."attrs" -> 'tono'\) ->> 't'\) in \(\$\d+\), false\) or "texto" ~\* \$\d+\)\)/);
  });

  it("con sinFacetaAtributos no corre el conteo de atributos aunque la tabla exista", async () => {
    await getFacetas("principal", { atributosEstructurados: true, sinFacetaAtributos: true }, false);
    expect(sinLecturaDelArbol(grabadora.consultas)).toHaveLength(3);
  });
});
