import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/**
 * GET /api/shop/catalogo/vista-previa: lo que la hoja de filtros de mobile muestra antes de
 * "Aplicar" (total y facetas de la URL del borrador). El armado en sí es el de la página.
 */
const armar = vi.fn();

vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => {},
}));
vi.mock("@/lib/catalogo-armado", () => ({ armarCatalogo: (...a: unknown[]) => armar(...a) }));

import { GET } from "./route";

const pedir = (qs: string) => GET(new NextRequest(`https://tienda.example/api/shop/catalogo/vista-previa?${qs}`));

beforeEach(() => {
  armar.mockReset();
  armar.mockResolvedValue({ pagina: { total: 1104 }, facetasPanel: { categorias: [{ label: "HERRAMIENTAS", count: 1104 }] } });
});

describe("GET /api/shop/catalogo/vista-previa", () => {
  it("devuelve total y facetas del panel, sin caché, pidiendo un solo producto", async () => {
    const r = await pedir("q=taladro&categoria=HERRAMIENTAS");
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await r.json()).toEqual({ total: 1104, facetas: { categorias: [{ label: "HERRAMIENTAS", count: 1104 }] } });
    expect(armar).toHaveBeenCalledWith({ q: "taladro", categoria: "HERRAMIENTAS" }, { porPagina: 1 });
  });

  it("un parámetro repetido llega como lista, igual que en la página", async () => {
    await pedir("marca=KING&marca=MACROLED&categoria=ILUMINACION");
    expect(armar).toHaveBeenCalledWith({ marca: ["KING", "MACROLED"], categoria: "ILUMINACION" }, { porPagina: 1 });
  });

  it("ignora la página pedida: el total no depende de ella", async () => {
    await pedir("pagina=7&q=led");
    expect(armar).toHaveBeenCalledWith({ q: "led" }, { porPagina: 1 });
  });

  it("500 con un mensaje si el armado falla", async () => {
    armar.mockRejectedValue(new Error("base caída"));
    const r = await pedir("q=led");
    expect(r.status).toBe(500);
    expect(await r.json()).toEqual({ error: "No se pudo contar los resultados" });
  });
});
