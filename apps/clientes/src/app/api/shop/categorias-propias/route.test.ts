import { beforeEach, describe, expect, it, vi } from "vitest";

const { getArbolCategorias } = vi.hoisted(() => ({ getArbolCategorias: vi.fn() }));
vi.mock("@/lib/catalog", () => ({ getArbolCategorias }));
vi.mock("next/server", async (importar) => ({
  ...(await importar<typeof import("next/server")>()),
  connection: async () => {},
}));

import { GET } from "./route";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("GET /api/shop/categorias-propias", () => {
  it("los nombres de las categorías propias por id", async () => {
    getArbolCategorias.mockResolvedValue([
      { id: "c1", parentId: null, nombre: "Iluminación", orden: 1 },
      { id: "c2", parentId: "c1", nombre: "Reflectores", orden: 1 },
    ]);
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ nombres: { c1: "Iluminación", c2: "Reflectores" } });
  });

  it("sin árbol ⇒ objeto vacío (vale la categoría de Alegra)", async () => {
    getArbolCategorias.mockResolvedValue([]);
    expect(await (await GET()).json()).toEqual({ nombres: {} });
  });

  it("si la base falla ⇒ 502 sin detalles", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    getArbolCategorias.mockRejectedValue(new Error("conexión con datos sensibles"));
    const res = await GET();
    expect(res.status).toBe(502);
    expect(JSON.stringify(await res.json())).not.toContain("sensibles");
  });
});
