import { beforeEach, describe, expect, it, vi } from "vitest";
import { dbGrabadora } from "@/db/__fixtures__/db-grabadora";

/**
 * La búsqueda sin tildes usa una función SQL propia. Desde que las tablas del
 * Shop viven en el esquema `shop` de la base del CRM, la función también: tiene
 * que llamarse calificada, porque el `search_path` de la conexión no es algo de
 * lo que se pueda depender (por el pooler, el del rol puede no aplicarse).
 */

let grabadora = dbGrabadora();
vi.mock("@/db", () => ({ getDb: () => grabadora.db }));

import { getPaginaCatalogo } from "./catalog";

/** La lectura de texto del autocompletar, el chat y el selector del admin: una página sin conteo. */
const buscar = (q: string, texto: { tolerante?: boolean } = {}) =>
  getPaginaCatalogo("principal", { soloVisibles: false, filtros: { texto: { q, ...texto } }, orden: "relevancia", porPagina: 8, sinConteo: true });

beforeEach(() => {
  vi.stubEnv("SHOP_TENANT_ID", "tenant-test");
  grabadora = dbGrabadora();
});

describe("búsqueda del catálogo", () => {
  it('llama a "shop".immutable_unaccent, nunca a la función sin calificar', async () => {
    await buscar("lampara");

    const { sql, params } = grabadora.consultas[0];
    expect(sql).toContain('"shop".immutable_unaccent(');
    // Toda aparición del nombre viene precedida por el esquema.
    const total = sql.match(/immutable_unaccent\(/g)?.length ?? 0;
    const calificadas = sql.match(/"shop"\.immutable_unaccent\(/g)?.length ?? 0;
    expect(total).toBeGreaterThan(0);
    expect(calificadas).toBe(total);
    expect(params).toContain("%lampara%");
  });


  it("busca sobre la vista del CRM, en nombre curado, nombre, código, descripción, marca y categoría", async () => {
    await buscar("lampara");
    const { sql } = grabadora.consultas[0];
    expect(sql).toContain('from "public"."catalog_products_shop_cuenta"');
    expect(sql).toContain(
      `"shop".immutable_unaccent(lower(concat_ws(' ', "public"."catalog_overlay"."nombre", "catalog_products_shop_cuenta"."name", "catalog_products_shop_cuenta"."code", "catalog_products_shop_cuenta"."description", "catalog_products_shop_cuenta"."brand", "catalog_categories_shop"."name"))) LIKE $`,
    );
    expect(sql).not.toContain('"shop"."catalog_products"');
    expect(sql).not.toContain('"public"."catalog_products"');
    expect(sql).not.toMatch(/from "catalog_products"/);
  });

  it("cada término es su propia condición (en cualquier orden), con plurales reducidos", async () => {
    await buscar("Lámparas LED");
    const { sql, params } = grabadora.consultas[0];
    expect(params).toContain("%lampara%");
    expect(params).toContain("%led%");
    expect(params).not.toContain("%lámparas led%");
    expect(sql.match(/\) LIKE \$/g)?.length).toBeGreaterThanOrEqual(2);
    expect(sql).not.toContain("word_similarity");
  });

  it("un plural busca también el término tal cual: \"luces\" sigue encontrando \"50 LUCES\"", async () => {
    await buscar("luces");
    const { params } = grabadora.consultas[0];
    expect(params).toContain("%luces%");
    expect(params).toContain("%luz%");
  });

  it("con búsqueda ordena por relevancia (y desempata por stock, después por nombre)", async () => {
    await buscar("foco");
    const { sql } = grabadora.consultas[0];
    const orden = sql.slice(sql.indexOf(" order by "));
    expect(orden).toMatch(/^ order by \(case when /);
    expect(orden).toContain("then 4 when");
    expect(orden).toContain("then 20 else 0 end");
    expect(orden).toMatch(/ desc, \(case when \(not "catalog_products_shop_cuenta"\."en_cuenta"\) then 0 when "catalog_products_shop_cuenta"\."stock" is null then null else .+ end\) desc nulls last, "catalog_products_shop_cuenta"\."name" asc/);
  });

  it("la búsqueda tolerante suma el parecido por trigramas, calificado en public", async () => {
    await buscar("lampra", { tolerante: true });
    const { sql } = grabadora.consultas[0];
    const total = sql.match(/word_similarity\(/g)?.length ?? 0;
    const calificadas = sql.match(/public\.word_similarity\(/g)?.length ?? 0;
    expect(total).toBeGreaterThan(0);
    expect(calificadas).toBe(total);
  });

  it("sin términos útiles no filtra por texto", async () => {
    await buscar(" ,, ");
    const { sql } = grabadora.consultas[0];
    expect(sql).not.toContain(" LIKE ");
  });
  it("en la tolerante, empezar con las primeras 4 letras cuenta como prefijo", async () => {
    await buscar("lamparita", { tolerante: true });
    expect(grabadora.consultas[0].params).toContain("lamp%");
  });
});
