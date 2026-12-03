import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Product } from "@/data/products";

/**
 * Lecturas públicas cacheadas del catálogo. Con `next/cache` mockeado se
 * verifica lo que no se ve en el código: tag y perfil de cada entrada, que
 * una lectura fallida nunca se guarde con la vida del catálogo, que el flag
 * viaje como argumento (clave) y que lo de muchos valores (búsqueda, rango de
 * precio) no entre en la caché.
 */
const { cat, cacheTagMock, cacheLifeMock } = vi.hoisted(() => ({
  cat: {
    getCatalogo: vi.fn(),
    getCandidatosCategoria: vi.fn(),
    getCandidatosHermanas: vi.fn(),
    getCategoriaExacta: vi.fn(),
    getCategorias: vi.fn(),
    getFacetas: vi.fn(),
    getFacetaCategorias: vi.fn(),
    getPaginaCatalogo: vi.fn(),
    getProducto: vi.fn(),
    getProductosPorSkus: vi.fn(),
    getProductosPorIds: vi.fn(),
  },
  cacheTagMock: vi.fn(),
  cacheLifeMock: vi.fn(),
}));

vi.mock("./catalog", () => cat);
vi.mock("next/cache", () => ({ cacheTag: cacheTagMock, cacheLife: cacheLifeMock }));

import {
  categoriasNav,
  categoriasTotalesPublicas,
  destacadosHome,
  facetasPublicas,
  filtrosCacheables,
  idsProductosPublicos,
  paginaCatalogoPublica,
  productoPublico,
  productosPromo,
  relacionadosProducto,
} from "./catalogo-publico";

const prod = (id: string, sku: string): Product =>
  ({ id, sku, name: `Producto ${id}`, brand: "M", price: 100, stock: "in" }) as Product;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("filtrosCacheables", () => {
  it("sin búsqueda ni rango de precio: sí", () => {
    expect(filtrosCacheables({})).toBe(true);
    expect(filtrosCacheables({ categorias: ["ILUMINACION"], marcas: ["X"], soloStock: true })).toBe(true);
    expect(filtrosCacheables({ texto: { q: "   " } })).toBe(true);
  });

  it("con búsqueda por texto o rango de precio: no", () => {
    expect(filtrosCacheables({ texto: { q: "led" } })).toBe(false);
    expect(filtrosCacheables({ precioMin: 0 })).toBe(false);
    expect(filtrosCacheables({ precioMax: 5000 })).toBe(false);
    expect(filtrosCacheables({ potenciaMin: 10 })).toBe(false);
    expect(filtrosCacheables({ potenciaMax: 50 })).toBe(false);
  });
});

describe("filtrosCacheables: facetas por tipo (?car=)", () => {
  it("car de lista y el flag: sí (van en la clave de la caché como parte de los filtros)", () => {
    expect(filtrosCacheables({ categorias: ["X"], facetasPorTipo: true, caracteristicas: ["polos:2", "curva:c"] })).toBe(true);
  });

  it("car de rango: no (valores libres, como el precio)", () => {
    expect(filtrosCacheables({ categorias: ["X"], facetasPorTipo: true, caracteristicas: ["flujo_lm:800-1200"] })).toBe(false);
    expect(filtrosCacheables({ caracteristicas: ["polos:2", "largo_m:1-5"] })).toBe(false);
  });
});

describe("filtrosCacheables: ningún texto de búsqueda cae en la Runtime Cache", () => {
  const plan = { consulta: "foco", blandos: { categorias: [], atributos: [], terminos: [{ texto: "foco", peso: 1 }] } };

  it.each([
    ["texto.q", { texto: { q: "foco" } }],
    ["texto.q con espacios alrededor", { texto: { q: "  foco " } }],
    ["texto.plan", { texto: { q: "foco", plan } }],
    ["texto.plan sin q", { texto: { q: "", plan } }],
    ["texto.tolerante", { texto: { q: "lampra", tolerante: true } }],
    ["texto.codigo", { texto: { q: "DL-18W", codigo: true } }],
  ])("%s => false", (_nombre, filtros) => {
    expect(filtrosCacheables(filtros)).toBe(false);
  });

  it("sin texto, o con texto vacío, sí se cachea", () => {
    expect(filtrosCacheables({})).toBe(true);
    expect(filtrosCacheables({ texto: { q: "" } })).toBe(true);
    expect(filtrosCacheables({ texto: { q: "   " }, categorias: ["ILUMINACION"] })).toBe(true);
  });
});

describe("paginaCatalogoPublica / facetasPublicas", () => {
  const pagina = { productos: [prod("1", "A")], total: 1, pagina: 1, paginas: 1 };

  it("cacheable: tag catalogo, perfil catalogo y el flag como argumento", async () => {
    cat.getPaginaCatalogo.mockResolvedValue(pagina);
    cat.getFacetas.mockResolvedValue({ categorias: [], marcas: [], precio: null });
    const args = { filtros: { categorias: ["ILUMINACION"] }, orden: "nombre" as const, pagina: 2, soloVisibles: true };
    expect(await paginaCatalogoPublica(args)).toBe(pagina);
    await facetasPublicas(args.filtros, true);
    expect(cat.getPaginaCatalogo).toHaveBeenCalledWith("principal", args);
    expect(cat.getFacetas).toHaveBeenCalledWith("principal", args.filtros, true);
    expect(cacheTagMock).toHaveBeenCalledTimes(2);
    expect(cacheTagMock).toHaveBeenCalledWith("catalogo");
    expect(cacheLifeMock.mock.calls).toEqual([["catalogo"], ["catalogo"]]);
  });

  it("flag y car de lista viajan en la clave (los filtros son argumento)", async () => {
    cat.getFacetas.mockResolvedValue({ categorias: [], marcas: [], precio: null, porClave: [] });
    const filtros = { categorias: ["X"], facetasPorTipo: true, atributosEstructurados: true, caracteristicas: ["polos:2"] };
    await facetasPublicas(filtros, true);
    expect(cat.getFacetas).toHaveBeenCalledWith("principal", filtros, true);
    expect(cacheLifeMock.mock.calls).toEqual([["catalogo"]]);
  });

  it("facetas por tipo pedidas que no se pudieron calcular: se guardan sólo con el perfil degradado", async () => {
    cat.getFacetas.mockResolvedValue({ categorias: [], marcas: [], precio: null });
    await facetasPublicas({ categorias: ["X"], facetasPorTipo: true }, true);
    expect(cacheLifeMock.mock.calls).toEqual([["degradado"]]);
  });

  it("búsqueda por texto: va directo a la base, sin caché", async () => {
    cat.getPaginaCatalogo.mockResolvedValue(pagina);
    cat.getFacetas.mockResolvedValue({ categorias: [], marcas: [], precio: null });
    const filtros = { texto: { q: "led" } };
    await paginaCatalogoPublica({ filtros, orden: "nombre", pagina: 1, soloVisibles: false });
    await facetasPublicas(filtros, false);
    expect(cat.getPaginaCatalogo).toHaveBeenCalled();
    expect(cacheTagMock).not.toHaveBeenCalled();
    expect(cacheLifeMock).not.toHaveBeenCalled();
  });

  it("si la base falla, el error se propaga (no se cachea un catálogo vacío)", async () => {
    cat.getPaginaCatalogo.mockRejectedValue(new Error("db caída"));
    await expect(
      paginaCatalogoPublica({ filtros: {}, orden: "nombre", pagina: 1, soloVisibles: false }),
    ).rejects.toThrow("db caída");
  });
});

describe("productoPublico", () => {
  it("id de Alegra: lee con el flag y cachea con el tag del catálogo", async () => {
    cat.getProducto.mockResolvedValue(prod("42", "A"));
    expect((await productoPublico("42", true))?.id).toBe("42");
    expect(cat.getProducto).toHaveBeenCalledWith("principal", "42", { soloVisibles: true });
    expect(cacheTagMock).toHaveBeenCalledWith("catalogo");
    expect(cacheLifeMock).toHaveBeenCalledWith("catalogo");
  });

  it("id que no es de Alegra: null sin llegar a la caché ni a la base", async () => {
    expect(await productoPublico("../contacts/1", false)).toBeNull();
    expect(cat.getProducto).not.toHaveBeenCalled();
    expect(cacheTagMock).not.toHaveBeenCalled();
  });
});

describe("categoriasNav", () => {
  it("con la base: perfil catalogo", async () => {
    cat.getCategorias.mockResolvedValue(["ILUMINACION"]);
    expect(await categoriasNav(false)).toEqual(["ILUMINACION"]);
    expect(cat.getCategorias).toHaveBeenCalledWith("principal", false);
    expect(cacheLifeMock).toHaveBeenCalledWith("catalogo");
  });

  it("base caída: vacío con el perfil degradado, nunca la vida del catálogo", async () => {
    cat.getCategorias.mockRejectedValue(new Error("db caída"));
    expect(await categoriasNav(true)).toEqual([]);
    expect(cacheLifeMock).toHaveBeenCalledWith("degradado");
    expect(cacheLifeMock).not.toHaveBeenCalledWith("catalogo");
  });
});

describe("destacadosHome", () => {
  it("curados primero, completa con Iluminación; perfil catalogo", async () => {
    cat.getPaginaCatalogo.mockResolvedValue({ productos: [prod("1", "A"), prod("2", "B")] });
    cat.getProductosPorSkus.mockResolvedValue([prod("9", "Z")]);
    const out = await destacadosHome({ skus: ["Z"], cantidad: 2, soloVisibles: true });
    expect(out.map((p) => p.id)).toEqual(["9", "1"]);
    expect(cat.getPaginaCatalogo).toHaveBeenCalledWith("principal", {
      filtros: { categorias: ["ILUMINACION"] },
      orden: "destacados",
      pagina: 1,
      soloVisibles: true,
    });
    expect(cat.getProductosPorSkus).toHaveBeenCalledWith("principal", ["Z"], { soloVisibles: true });
    expect(cacheTagMock).toHaveBeenCalledWith("catalogo");
    expect(cacheLifeMock.mock.calls).toEqual([["catalogo"]]);
  });

  it("con `base` completa con esos filtros en vez de Iluminación (páginas de marca)", async () => {
    cat.getPaginaCatalogo.mockResolvedValue({ productos: [prod("1", "A")] });
    cat.getProductosPorSkus.mockResolvedValue([]);
    await destacadosHome({ skus: [], cantidad: 3, soloVisibles: true, base: { marcasPropias: ["ACME"] } });
    expect(cat.getPaginaCatalogo).toHaveBeenCalledWith("principal", {
      filtros: { marcasPropias: ["ACME"] },
      orden: "destacados",
      pagina: 1,
      soloVisibles: true,
    });
  });

  it("sin SKUs curados no consulta por código", async () => {
    cat.getPaginaCatalogo.mockResolvedValue({ productos: [prod("1", "A")] });
    await destacadosHome({ skus: [], cantidad: 4, soloVisibles: false });
    expect(cat.getProductosPorSkus).not.toHaveBeenCalled();
  });

  it("una lectura que falla: degrada a lo que hay y se guarda con el perfil degradado", async () => {
    cat.getPaginaCatalogo.mockRejectedValue(new Error("db caída"));
    cat.getProductosPorSkus.mockResolvedValue([prod("9", "Z")]);
    const out = await destacadosHome({ skus: ["Z"], cantidad: 4, soloVisibles: false });
    expect(out.map((p) => p.id)).toEqual(["9"]);
    expect(cacheLifeMock.mock.calls).toEqual([["degradado"]]);
  });
});

describe("con `disp` (flag disponibilidad-sucursal): la sucursal viaja como argumento", () => {
  const disp = { zona: "sede-a", activas: ["sede-a", "sede-b"], contarEn: ["sede-a", "sede-b"], stockHeredado: "sede-a" };
  const pagina = { productos: [], total: 0, pagina: 1, paginas: 1 };

  it("página, facetas, ficha y nav lo pasan a la lectura", async () => {
    cat.getPaginaCatalogo.mockResolvedValue(pagina);
    cat.getFacetas.mockResolvedValue({ categorias: [], marcas: [], precio: null });
    cat.getProducto.mockResolvedValue(prod("42", "A"));
    cat.getCategorias.mockResolvedValue([]);
    const args = { filtros: {}, orden: "nombre" as const, pagina: 1, soloVisibles: false, disp };
    await paginaCatalogoPublica(args);
    await facetasPublicas({}, false, disp);
    await productoPublico("42", false, disp);
    await categoriasNav(false, disp);
    expect(cat.getPaginaCatalogo).toHaveBeenCalledWith("principal", args);
    expect(cat.getFacetas).toHaveBeenCalledWith("principal", {}, false, disp);
    expect(cat.getProducto).toHaveBeenCalledWith("principal", "42", { soloVisibles: false, disp });
    expect(cat.getCategorias).toHaveBeenCalledWith("principal", false, disp);
  });
});

describe("con `agrupar` (flag variantes-selector): viaja como argumento; apagado, las llamadas son las de siempre", () => {
  const pagina = { productos: [], total: 0, pagina: 1, paginas: 1 };

  it("página, facetas, ficha, nav y totales lo pasan a la lectura", async () => {
    cat.getPaginaCatalogo.mockResolvedValue(pagina);
    cat.getFacetas.mockResolvedValue({ categorias: [], marcas: [], precio: null });
    cat.getProducto.mockResolvedValue(prod("42", "A"));
    cat.getCategorias.mockResolvedValue([]);
    cat.getFacetaCategorias.mockResolvedValue([]);
    const args = { filtros: {}, orden: "nombre" as const, pagina: 1, soloVisibles: false, agrupar: true };
    await paginaCatalogoPublica(args);
    await facetasPublicas({}, false, undefined, true);
    await productoPublico("42", false, undefined, false, [], null, [], true);
    await categoriasNav(false, undefined, true);
    await categoriasTotalesPublicas(false, undefined, true);
    expect(cat.getPaginaCatalogo).toHaveBeenCalledWith("principal", args);
    expect(cat.getFacetas).toHaveBeenCalledWith("principal", {}, false, undefined, true);
    expect(cat.getProducto).toHaveBeenCalledWith("principal", "42", { soloVisibles: false, agrupar: true });
    expect(cat.getCategorias).toHaveBeenCalledWith("principal", false, undefined, true);
    expect(cat.getFacetaCategorias).toHaveBeenCalledWith("principal", { soloStock: false }, false, undefined, true);
  });

  it("los destacados lo pasan a la página y a los SKUs; el sitemap, al catálogo", async () => {
    cat.getPaginaCatalogo.mockResolvedValue({ productos: [prod("1", "A")], total: 1, pagina: 1, paginas: 1 });
    cat.getProductosPorSkus.mockResolvedValue([prod("2", "B")]);
    cat.getCatalogo.mockResolvedValue([prod("1", "A")]);
    await destacadosHome({ skus: ["B"], cantidad: 4, soloVisibles: false, agrupar: true });
    expect(cat.getProductosPorSkus).toHaveBeenCalledWith("principal", ["B"], { soloVisibles: false, agrupar: true });
    expect(cat.getPaginaCatalogo.mock.calls[0][1]).toMatchObject({ agrupar: true });
    await idsProductosPublicos(false, true);
    expect(cat.getCatalogo).toHaveBeenCalledWith("principal", { soloVisibles: false, agrupar: true });
  });

  it("apagado no se manda nada nuevo a la capa de consultas", async () => {
    cat.getProducto.mockResolvedValue(prod("42", "A"));
    cat.getCatalogo.mockResolvedValue([]);
    await productoPublico("42", false, undefined, false, [], null, [], false);
    await idsProductosPublicos(false);
    expect(cat.getProducto).toHaveBeenCalledWith("principal", "42", { soloVisibles: false });
    expect(cat.getCatalogo).toHaveBeenCalledWith("principal", { soloVisibles: false });
  });
});

describe("categoriasTotalesPublicas (total fijo de cada categoría del panel)", () => {
  it("sale de la caché compartida (tag catalogo) con el default de stock y sin otro filtro", async () => {
    cat.getFacetaCategorias.mockResolvedValue([{ label: "ILUMINACION", count: 7, nivel: 1 }]);
    expect(await categoriasTotalesPublicas(true)).toEqual([{ label: "ILUMINACION", count: 7, nivel: 1 }]);
    expect(cat.getFacetaCategorias).toHaveBeenCalledWith("principal", { soloStock: false }, true);
    expect(cacheTagMock).toHaveBeenCalledWith("catalogo");
    expect(cacheLifeMock).toHaveBeenCalledWith("catalogo");
  });
});

describe("relacionadosProducto: venta sin stock", () => {
  const M = { id: "00000000-0000-4000-8000-000000000001", texto: "A pedido", plazoDias: null, flujo: "a_confirmar" as const };
  const conStock = { ...prod("1", "S1"), stock: "in" } as Product;
  const aPedido = { ...prod("2", "S2"), stock: "out", ventaSinStock: M } as Product;
  const agotado = { ...prod("3", "S3"), stock: "out" } as Product;
  const propio = { ...prod("9", "S9"), stock: "in" } as Product;

  it("relacionados incluye a pedido y excluye agotados sin modalidad", async () => {
    cat.getPaginaCatalogo.mockResolvedValue({ productos: [propio, conStock, aPedido, agotado] });
    const r = await relacionadosProducto({ categoria: "Rubro", excluirId: "9", cantidad: 4, soloVisibles: false });
    expect(r?.productos.map((p) => p.id)).toEqual(["1", "2"]);
  });

  it("por categoría exacta, el mismo criterio", async () => {
    cat.getCategoriaExacta.mockResolvedValue({ nombre: "Rubro", productos: [aPedido, agotado, conStock] });
    const r = await relacionadosProducto({
      categoriaPropiaId: "00000000-0000-4000-8000-0000000000aa",
      excluirId: "9",
      cantidad: 4,
      soloVisibles: false,
    });
    expect(r?.productos.map((p) => p.id)).toEqual(["2", "1"]);
  });
});

describe("productosPromo", () => {
  it("sólo los SKUs pedidos, en su orden, sin relleno; perfil catalogo", async () => {
    cat.getProductosPorSkus.mockResolvedValue([prod("1", "A"), prod("3", "C"), prod("4", "D")]);
    const out = await productosPromo({ skus: ["C", "A", "NO-EXISTE"], soloVisibles: true });
    expect(out.map((p) => p.sku)).toEqual(["C", "A"]);
    expect(cat.getPaginaCatalogo).not.toHaveBeenCalled();
    expect(cacheTagMock).toHaveBeenCalledWith("catalogo");
  });

  it("sin SKUs no consulta", async () => {
    expect(await productosPromo({ skus: [], soloVisibles: true })).toEqual([]);
    expect(cat.getProductosPorSkus).not.toHaveBeenCalled();
  });
});

describe("campañas de precios activas (parte de la clave de la caché)", () => {
  const BF = { id: "c1", nombre: "Black Friday", etiqueta: "BF", fin: "2026-12-01T03:00:00.000Z" };

  it("la página las pasa a la lectura dentro de mediosPrecio", async () => {
    cat.getPaginaCatalogo.mockResolvedValue({ productos: [] });
    await paginaCatalogoPublica({ filtros: {}, orden: "nombre", pagina: 1, soloVisibles: false, campanias: [BF] });
    expect(cat.getPaginaCatalogo).toHaveBeenCalledWith("principal", expect.objectContaining({ mediosPrecio: expect.objectContaining({ campanias: [BF] }) }),
    );
  });

  it("la ficha las pasa a getProducto; sin campañas, la llamada de siempre", async () => {
    cat.getProducto.mockResolvedValue(prod("42", "A"));
    await productoPublico("42", true, undefined, false, [], null, [], false, [BF]);
    expect(cat.getProducto).toHaveBeenLastCalledWith("principal", "42",
      expect.objectContaining({ mediosPrecio: expect.objectContaining({ campanias: [BF] }) }),
    );
    await productoPublico("42", true);
    expect(cat.getProducto).toHaveBeenLastCalledWith("principal", "42", { soloVisibles: true, disp: undefined });
  });

  it("los destacados las pasan a la página y a los SKUs", async () => {
    cat.getPaginaCatalogo.mockResolvedValue({ productos: [] });
    cat.getProductosPorSkus.mockResolvedValue([]);
    await destacadosHome({ skus: ["Z"], cantidad: 2, soloVisibles: true, campanias: [BF] });
    const conCampanias = expect.objectContaining({ mediosPrecio: expect.objectContaining({ campanias: [BF] }) });
    expect(cat.getPaginaCatalogo).toHaveBeenCalledWith("principal", conCampanias);
    expect(cat.getProductosPorSkus).toHaveBeenCalledWith("principal", ["Z"], conCampanias);
  });
});

describe("relacionadosProducto: por parecido (con `origen`)", () => {
  const origen = { id: "g1", name: "Generador naftero 2800W", brand: "M", price: 850_000 };
  const cand = (id: string, name: string, price: number) => ({ id, name, brand: "M", price });

  it("ordena por parecido, deja afuera los accesorios baratos y lee sólo esos productos", async () => {
    cat.getCandidatosCategoria.mockResolvedValue({
      nombre: "Herramientas",
      candidatos: [
        cand("a1", "Abrazadera de manguera", 133),
        cand("g2", "Generador naftero 5500W", 1_900_000),
        cand("m1", "Motobomba naftera", 700_000),
      ],
    });
    cat.getProductosPorIds.mockResolvedValue(new Map([["g2", prod("g2", "G2")], ["m1", prod("m1", "M1")]]));
    const r = await relacionadosProducto({ categoriaPropiaId: "cat-1", origen, excluirId: "g1", cantidad: 8, soloVisibles: false });
    expect(r?.productos.map((p) => p.id)).toEqual(["g2", "m1"]);
    expect(cat.getProductosPorIds.mock.calls[0][1]).toEqual(["g2", "m1"]);
    expect(cat.getCategoriaExacta).not.toHaveBeenCalled();
  });

  it("sin nada parecido, no muestra productos (no rellena con irrelevantes)", async () => {
    cat.getCandidatosCategoria.mockResolvedValue({ nombre: "Herramientas", candidatos: [cand("a1", "Abrazadera", 133)] });
    const r = await relacionadosProducto({ categoriaPropiaId: "cat-1", origen, excluirId: "g1", cantidad: 8, soloVisibles: false });
    expect(r?.productos).toEqual([]);
    expect(cat.getProductosPorIds).not.toHaveBeenCalled();
  });

  it("si la lectura de candidatos falla, cae al orden de siempre", async () => {
    cat.getCandidatosCategoria.mockRejectedValue(new Error("db"));
    cat.getCategoriaExacta.mockResolvedValue({ nombre: "Herramientas", productos: [prod("x1", "X1")] });
    const r = await relacionadosProducto({ categoriaPropiaId: "cat-1", origen, excluirId: "g1", cantidad: 8, soloVisibles: false });
    expect(r?.productos.map((p) => p.id)).toEqual(["x1"]);
  });
});

describe("relacionadosProducto: completar con categorías hermanas", () => {
  const origen = { id: "a1", name: "Aspersor oscilante 15 boquillas", brand: "M", price: 40_000 };
  const cand = (id: string, name: string, price: number) => ({ id, name, brand: "M", price });

  it("si su categoría da menos de 4 parecidos, suma los de las hermanas hasta 4", async () => {
    cat.getCandidatosCategoria.mockResolvedValue({ nombre: "Jardinería", candidatos: [cand("a2", "Aspersor giratorio", 35_000)] });
    cat.getCandidatosHermanas.mockResolvedValue({
      candidatos: [
        cand("h1", "Manguera de riego 15m", 38_000),
        cand("h2", "Pico regador de jardín", 30_000),
        cand("h3", "Pistola de riego de jardín", 36_000),
        cand("h4", "Motosierra a nafta", 900_000),
      ],
    });
    cat.getProductosPorIds.mockImplementation(async (_cuenta: string, ids: string[]) => new Map(ids.map((id) => [id, prod(id, id)])));
    const r = await relacionadosProducto({ categoriaPropiaId: "cat-1", origen, excluirId: "a1", cantidad: 8, soloVisibles: false });
    expect(cat.getProductosPorIds.mock.calls[0][1].length).toBe(4);
    expect(cat.getProductosPorIds.mock.calls[0][1][0]).toBe("a2");
    expect(cat.getProductosPorIds.mock.calls[0][1]).not.toContain("h4"); // 900.000 está fuera de la banda de precio
    expect(r?.productos).toHaveLength(4);
  });

  it("si su categoría ya da 4 o más, no lee las hermanas", async () => {
    cat.getCandidatosCategoria.mockResolvedValue({
      nombre: "Jardinería",
      candidatos: ["Aspersor A", "Aspersor B", "Aspersor C", "Aspersor D"].map((n, i) => cand(`b${i}`, n, 40_000)),
    });
    cat.getProductosPorIds.mockImplementation(async (_cuenta: string, ids: string[]) => new Map(ids.map((id) => [id, prod(id, id)])));
    await relacionadosProducto({ categoriaPropiaId: "cat-1", origen, excluirId: "a1", cantidad: 8, soloVisibles: false });
    expect(cat.getCandidatosHermanas).not.toHaveBeenCalled();
  });

  it("si falla la lectura de las hermanas, se queda con los de su categoría", async () => {
    cat.getCandidatosCategoria.mockResolvedValue({ nombre: "Jardinería", candidatos: [cand("a2", "Aspersor giratorio", 35_000)] });
    cat.getCandidatosHermanas.mockRejectedValue(new Error("db"));
    cat.getProductosPorIds.mockImplementation(async (_cuenta: string, ids: string[]) => new Map(ids.map((id) => [id, prod(id, id)])));
    const r = await relacionadosProducto({ categoriaPropiaId: "cat-1", origen, excluirId: "a1", cantidad: 8, soloVisibles: false });
    expect(r?.productos.map((p) => p.id)).toEqual(["a2"]);
  });
});

describe("cuenta de precios del despliegue (parte de la clave de la caché)", () => {
  const pagina = { productos: [prod("1", "A")], total: 1, pagina: 1, paginas: 1 };
  const args = { filtros: { categorias: ["ILUMINACION"] }, orden: "nombre" as const, pagina: 1, soloVisibles: true };

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("la cuenta del entorno viaja como primer argumento: con otra cuenta, otra clave", async () => {
    cat.getPaginaCatalogo.mockResolvedValue(pagina);
    cat.getProducto.mockResolvedValue(prod("42", "A"));
    cat.getCategorias.mockResolvedValue([]);
    vi.stubEnv("SHOP_CUENTA_ALEGRA", "mdp");
    await paginaCatalogoPublica(args);
    await productoPublico("42", true);
    await categoriasNav(true);
    vi.stubEnv("SHOP_CUENTA_ALEGRA", "principal");
    await paginaCatalogoPublica(args);
    expect(cat.getPaginaCatalogo.mock.calls.map((c) => c[0])).toEqual(["mdp", "principal"]);
    // Mismos filtros, distinta cuenta: los argumentos (la clave) difieren sólo en la cuenta.
    expect(cat.getPaginaCatalogo.mock.calls[0].slice(1)).toEqual(cat.getPaginaCatalogo.mock.calls[1].slice(1));
    expect(cat.getProducto.mock.calls[0][0]).toBe("mdp");
    expect(cat.getCategorias.mock.calls[0][0]).toBe("mdp");
  });

  it("en producción o preview sin SHOP_CUENTA_ALEGRA no lee el catálogo (falla cerrado)", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("SHOP_CUENTA_ALEGRA", "");
    await expect((async () => paginaCatalogoPublica(args))()).rejects.toThrow(/SHOP_CUENTA_ALEGRA/);
    vi.stubEnv("VERCEL_ENV", "preview");
    await expect((async () => paginaCatalogoPublica(args))()).rejects.toThrow(/SHOP_CUENTA_ALEGRA/);
    expect(cat.getPaginaCatalogo).not.toHaveBeenCalled();
  });
});
