import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/**
 * GET /api/shop/catalogo/tanda: la tanda siguiente del scroll infinito del celular. El armado en sí
 * es el de la página (`armarTanda`, simulado acá).
 */
const armar = vi.fn();

vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => {},
}));
vi.mock("@/lib/catalogo-armado", () => ({ armarTanda: (...a: unknown[]) => armar(...a) }));
let registro: "usted" | "vos" = "usted";
vi.mock("@/lib/marca", () => ({ getMarca: async () => ({ registro }) }));

import { GET } from "./route";

const pedir = (qs: string) => GET(new NextRequest(`https://tienda.example/api/shop/catalogo/tanda?${qs}`));

const productos = [{ id: "P1", name: "Producto 1", price: 100 }];

beforeEach(() => {
  registro = "usted";
  armar.mockReset();
  armar.mockResolvedValue({ productos, pagina: 2, paginas: 5, total: 110 });
});

describe("GET /api/shop/catalogo/tanda", () => {
  it("devuelve sólo lo de la grilla (productos, página, páginas, total), sin caché", async () => {
    const r = await pedir("q=led&categoria=ILUMINACION&pagina=2");
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await r.json()).toEqual({ productos, pagina: 2, paginas: 5, total: 110 });
    expect(armar).toHaveBeenCalledWith({ q: "led", categoria: "ILUMINACION", pagina: "2" }, 2);
  });

  it("un parámetro repetido llega como lista, igual que en la página", async () => {
    await pedir("marca=KING&marca=MACROLED&pagina=3");
    expect(armar).toHaveBeenCalledWith({ marca: ["KING", "MACROLED"], pagina: "3" }, 3);
  });

  it("ignora hasta: es de la página, no de una tanda", async () => {
    await pedir("pagina=4&hasta=9");
    expect(armar).toHaveBeenCalledWith({ pagina: "4" }, 4);
  });

  it("una página basura cae a la 1", async () => {
    await pedir("pagina=abc");
    expect(armar).toHaveBeenCalledWith({ pagina: "abc" }, 1);
  });

  it("500 con un mensaje en usted si el armado falla", async () => {
    armar.mockRejectedValue(new Error("base caída"));
    const r = await pedir("pagina=2");
    expect(r.status).toBe(500);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await r.json()).toEqual({ error: "No se pudieron cargar más productos. Inténtelo de nuevo." });
  });

  it("500 de vos en una marca que trata de vos", async () => {
    registro = "vos";
    armar.mockRejectedValue(new Error("base caída"));
    expect(await (await pedir("pagina=2")).json()).toEqual({ error: "No se pudieron cargar más productos. Probá de nuevo." });
  });
});
