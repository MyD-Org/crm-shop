import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dbGrabadora, sinOculta, sinLecturaDelArbol } from "@/db/__fixtures__/db-grabadora";

/**
 * Lectura del overlay del CRM en los listados públicos del espejo: join por
 * `alegra_id` para traer nombre y fotos, y el filtro de visibilidad SÓLO con
 * el flag `catalogo-solo-visibles` encendido (fail-closed).
 */

let grabadora = dbGrabadora();
vi.mock("@/db", () => ({ getDb: () => grabadora.db }));

import { getCatalogo, getCategorias, getFacetas, getPaginaCatalogo } from "./catalog";
import { setFlag } from "@/test/flags";

beforeEach(() => {
  vi.stubEnv("SHOP_TENANT_ID", "tenant-test");
  // count(*) = 1 para que la página también dispare la consulta de filas.
  grabadora = dbGrabadora((c) => (c.sql.includes("count(*)") ? [[1]] : []));
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const JOIN_OVERLAY =
  /left join "public"\."catalog_overlay" on \("public"\."catalog_overlay"\."alegra_id" = "catalog_products_shop_cuenta"\."alegra_id" and "public"\."catalog_overlay"\."tenant_id" = \$\d+\)/;

describe("join al overlay", () => {
  it("la página del catálogo trae nombre y fotos del overlay", async () => {
    await getPaginaCatalogo("principal", { soloVisibles: false });
    const [conteo, pagina] = sinLecturaDelArbol(grabadora.consultas);
    expect(conteo.sql).toMatch(JOIN_OVERLAY);
    expect(pagina.sql).toMatch(JOIN_OVERLAY);
    expect(pagina.sql).toContain('"catalog_overlay"."nombre"');
    expect(pagina.sql).toContain('"catalog_overlay"."fotos"');
  });

  it("getCatalogo (home) también", async () => {
    await getCatalogo("principal", { soloVisibles: false, limit: 10 });
    expect(sinLecturaDelArbol(grabadora.consultas)[0].sql).toMatch(JOIN_OVERLAY);
    expect(sinLecturaDelArbol(grabadora.consultas)[0].sql).toContain('"catalog_overlay"."nombre"');
  });

  it("las facetas joinean el overlay (para poder filtrar por visible)", async () => {
    await getFacetas("principal", {}, false);
    for (const c of sinLecturaDelArbol(grabadora.consultas)) expect(c.sql).toMatch(JOIN_OVERLAY);
  });

  it("getCategorias no se toca", async () => {
    await getCategorias("principal", false);
    for (const c of sinLecturaDelArbol(grabadora.consultas)) expect(sinOculta(c.sql)).not.toContain("catalog_overlay");
  });
});

/** `"public"."catalog_overlay"."visible" = $n` con `true` en ese parámetro. */
function exigeVisible(c: { sql: string; params: unknown[] }) {
  const m = c.sql.match(/"public"\."catalog_overlay"\."visible" = \$(\d+)/);
  expect(m, c.sql).not.toBeNull();
  expect(c.params[Number(m![1]) - 1]).toBe(true);
}

describe("soloVisibles (flag catalogo-solo-visibles, lo evalúa quien llama)", () => {
  it("la capa de catálogo no lee el flag: manda el argumento", async () => {
    // El flag se evalúa por request afuera de la caché (flagsPublicos) y viaja
    // en la clave; si catalog.ts lo leyera por su cuenta, una entrada cacheada
    // podría quedar con el valor de otro momento.
    setFlag("catalogo-solo-visibles", true);
    await getPaginaCatalogo("principal", { soloVisibles: false });
    for (const c of sinLecturaDelArbol(grabadora.consultas)) expect(c.sql).not.toContain('"visible"');
  });

  it("apagado (default): ninguna consulta filtra por visible", async () => {
    await getPaginaCatalogo("principal", { soloVisibles: false });
    await getCatalogo("principal", { soloVisibles: false, limit: 10 });
    await getFacetas("principal", {}, false);
    expect(sinLecturaDelArbol(grabadora.consultas)).toHaveLength(7);
    for (const c of sinLecturaDelArbol(grabadora.consultas)) expect(c.sql).not.toContain('"visible"');
  });


  it("encendido: conteo y página exigen visible = true", async () => {
    await getPaginaCatalogo("principal", { soloVisibles: true, filtros: { categorias: ["ILUMINACION"] } });
    expect(sinLecturaDelArbol(grabadora.consultas)).toHaveLength(2);
    for (const c of sinLecturaDelArbol(grabadora.consultas)) exigeVisible(c);
  });

  it("encendido: la lectura de texto sin conteo (autocompletado y chat) exige visible = true", async () => {
    await getPaginaCatalogo("principal", { soloVisibles: true, filtros: { texto: { q: "led" } }, orden: "relevancia", porPagina: 10, sinConteo: true });
    exigeVisible(sinLecturaDelArbol(grabadora.consultas)[0]);
  });

  it("encendido: las facetas exigen visible = true (también el conteo de todo el catálogo)", async () => {
    await getFacetas("principal", { marcas: ["GENROD"] }, true);
    const consultas = sinLecturaDelArbol(grabadora.consultas);
    // Categorías (catálogo entero y filtrado), marcas, precio y atributos.
    expect(consultas).toHaveLength(5);
    for (const c of consultas) exigeVisible(c);
  });

  it("encendido: el predicado de precio positivo se mantiene", async () => {
    await getPaginaCatalogo("principal", { soloVisibles: true });
    for (const c of sinLecturaDelArbol(grabadora.consultas)) {
      expect(c.sql).toMatch(/coalesce\(\s*case when jsonb_typeof[\s\S]*?\)\s*>\s*0/);
    }
  });

  it("encendido: getCategorias sigue sin tocar el overlay", async () => {
    await getCategorias("principal", true);
    for (const c of sinLecturaDelArbol(grabadora.consultas)) expect(sinOculta(c.sql)).not.toContain("catalog_overlay");
  });
});
