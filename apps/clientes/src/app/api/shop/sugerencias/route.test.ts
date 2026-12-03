import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const m = vi.hoisted(() => ({
  busquedaIaHabilitada: vi.fn(),
  busquedasQueCompletan: vi.fn(),
  getArbolCategorias: vi.fn(),
  categoriasTotalesPublicas: vi.fn(),
  marcasDelCatalogoPublicas: vi.fn(),
  frasesDelCatalogoPublicas: vi.fn(),
  flagsPublicos: vi.fn(),
  dispCatalogo: vi.fn(),
}));
vi.mock("next/server", async (importar) => ({
  ...(await importar<typeof import("next/server")>()),
  connection: async () => {},
}));
vi.mock("@/lib/busqueda-ia-flag", () => ({ busquedaIaHabilitada: m.busquedaIaHabilitada }));
vi.mock("@/lib/busqueda-inteligente/cache", () => ({ busquedasQueCompletan: m.busquedasQueCompletan }));
vi.mock("@/lib/catalog", () => ({ getArbolCategorias: m.getArbolCategorias }));
vi.mock("@/lib/catalogo-publico", () => ({
  categoriasTotalesPublicas: m.categoriasTotalesPublicas,
  marcasDelCatalogoPublicas: m.marcasDelCatalogoPublicas,
  frasesDelCatalogoPublicas: m.frasesDelCatalogoPublicas,
}));
vi.mock("@/lib/flags-publicos", () => ({ flagsPublicos: m.flagsPublicos }));
vi.mock("@/lib/zona-servidor", () => ({ dispCatalogo: m.dispCatalogo }));
vi.mock("@/lib/tenant", () => ({ shopTenantId: () => "tienda" }));

import { GET } from "./route";

const pedir = (q: string) => GET(new NextRequest(`http://tienda.example/api/shop/sugerencias?q=${encodeURIComponent(q)}`));

beforeEach(() => {
  vi.clearAllMocks();
  m.busquedaIaHabilitada.mockResolvedValue(true);
  m.flagsPublicos.mockResolvedValue({ soloVisibles: true, variantes: false });
  m.dispCatalogo.mockResolvedValue(undefined);
  m.getArbolCategorias.mockResolvedValue([{ id: "c1", parentId: null, nombre: "Reflectores", orden: 1 }]);
  m.busquedasQueCompletan.mockResolvedValue(["reflector", "reflectores", "reflectores 50w", "reflector zzzqq"]);
  m.categoriasTotalesPublicas.mockResolvedValue([
    { label: "Reflectores", count: 40 },
    { label: "Reflectores solares", count: 0 },
    { label: "Tiras LED", count: 12 },
  ]);
  m.marcasDelCatalogoPublicas.mockResolvedValue([{ label: "MACROLED", count: 300 }]);
  m.frasesDelCatalogoPublicas.mockResolvedValue([]);
});

describe("GET /api/shop/sugerencias", () => {
  it("búsquedas que completan (publicables, sin repetir lo escrito) y categorías con productos por nombre", async () => {
    const res = await pedir("Reflector");
    expect(res.headers.get("Cache-Control")).toBe("private, max-age=60");
    const cuerpo = await res.json();
    expect(m.busquedasQueCompletan).toHaveBeenCalledWith("tienda", "reflector");
    expect(cuerpo.busquedas).not.toContain("reflector");
    expect(cuerpo.busquedas).not.toContain("reflector zzzqq");
    expect(cuerpo.categorias).toEqual(["Reflectores"]);
    expect(cuerpo.marcas).toEqual([]);
  });

  it("marcas por nombre", async () => {
    expect((await (await pedir("macro")).json()).marcas).toEqual(["MACROLED"]);
  });

  it("sin el flag `busqueda-ia` no lee la caché de búsquedas", async () => {
    m.busquedaIaHabilitada.mockResolvedValue(false);
    const cuerpo = await (await pedir("refl")).json();
    expect(m.busquedasQueCompletan).not.toHaveBeenCalled();
    expect(cuerpo.busquedas).toEqual([]);
    expect(cuerpo.categorias).toEqual(["Reflectores"]);
  });

  it("las frases del catálogo completan los lugares que dejan las búsquedas frecuentes, sin repetir", async () => {
    m.busquedasQueCompletan.mockResolvedValue(["reflector led"]);
    m.frasesDelCatalogoPublicas.mockResolvedValue([
      { texto: "reflector led", productos: 9 },
      { texto: "reflector solar", productos: 4 },
      { texto: "tira led", productos: 7 },
      { texto: "reflector de área", productos: 2 },
      { texto: "reflector negro", productos: 1 },
    ]);
    const cuerpo = await (await pedir("refl")).json();
    expect(cuerpo.busquedas).toEqual(["reflector led", "reflector solar", "reflector de área", "reflector negro"]);
  });

  it("sin el flag `busqueda-ia` igual sugiere las frases del catálogo", async () => {
    m.busquedaIaHabilitada.mockResolvedValue(false);
    m.frasesDelCatalogoPublicas.mockResolvedValue([{ texto: "reflector solar", productos: 4 }]);
    expect((await (await pedir("refl")).json()).busquedas).toEqual(["reflector solar"]);
  });

  it("si fallan las frases, quedan las búsquedas frecuentes", async () => {
    m.busquedasQueCompletan.mockResolvedValue(["reflector led"]);
    m.frasesDelCatalogoPublicas.mockRejectedValue(new Error("caída"));
    const cuerpo = await (await pedir("refl")).json();
    expect(cuerpo.busquedas).toEqual(["reflector led"]);
    expect(cuerpo.categorias).toEqual(["Reflectores"]);
  });

  it("menos de 2 letras: vacío y sin consultas", async () => {
    expect(await (await pedir("r")).json()).toEqual({ busquedas: [], categorias: [], marcas: [] });
    expect(m.flagsPublicos).not.toHaveBeenCalled();
  });

  it("si algo falla, vacío (el desplegable sigue con los productos)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.flagsPublicos.mockRejectedValue(new Error("caída"));
    const res = await pedir("refl");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ busquedas: [], categorias: [], marcas: [] });
  });
});
