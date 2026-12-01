import { describe, expect, it } from "vitest";
import { PRODUCTOS_POR_PAGINA } from "@/lib/catalog";
import { estadoDeBusqueda, filtrosDesfasados, hrefCanonico, hrefCatalogo, hrefCon, leerEstado } from "@/lib/catalogo-url";
import { indexable } from "@/lib/catalogo-vista";
import {
  POR_TANDA,
  TOPE_PAGINAS_JUNTAS,
  acumular,
  aplicarTanda,
  claveTandas,
  debePedir,
  hayMas,
  hrefTanda,
  juntarPaginas,
  leerHasta,
  paginasExtra,
  posicionEnPagina,
  textoMostrando,
  urlConHasta,
  type Tandas,
} from "@/lib/catalogo-infinito";

const p = (id: string) => ({ id });
const ids = (xs: { id: string }[]) => xs.map((x) => x.id);

describe("hasta no es parte del estado del catálogo", () => {
  const qs = "categoria=ILUMINACION&categoria=CABLES&marca=KING&orden=precio-asc&pagina=2";
  const sin = new URLSearchParams(qs);
  const con = new URLSearchParams(`${qs}&hasta=5`);

  it("leer el estado con o sin hasta da lo mismo (canonical, indexable y href)", () => {
    expect(estadoDeBusqueda(con)).toEqual(estadoDeBusqueda(sin));
    expect(hrefCanonico(estadoDeBusqueda(con))).toBe(hrefCanonico(estadoDeBusqueda(sin)));
    expect(hrefCanonico(estadoDeBusqueda(con))).not.toContain("hasta");
    expect(hrefCatalogo(estadoDeBusqueda(con))).not.toContain("hasta");
  });

  it("una URL de categoría con hasta sigue siendo indexable, igual que sin él", () => {
    const estado = estadoDeBusqueda(new URLSearchParams("categoria=ILUMINACION&hasta=3"));
    expect(indexable(estado)).toBe(true);
    expect(hrefCanonico(estado)).toBe("/catalogo?categoria=ILUMINACION");
  });

  it("escribir hasta con replaceState no desfasa la grilla (no dispara router.refresh)", () => {
    const estado = estadoDeBusqueda(sin);
    expect(filtrosDesfasados(estado, con)).toBe(false);
    expect(filtrosDesfasados(estado, new URLSearchParams(urlConHasta("/catalogo", `?${qs}`, 9).split("?")[1]))).toBe(false);
  });

  it("los enlaces armados desde el estado (filtros, paginación) no arrastran hasta", () => {
    const estado = estadoDeBusqueda(con);
    expect(hrefCon(estado, { marcas: [] })).not.toContain("hasta");
    expect(hrefCon(estado, { pagina: 3 })).not.toContain("hasta");
  });
});

describe("leerHasta y paginasExtra", () => {
  it("sólo vale un entero mayor que la página", () => {
    expect(leerHasta("3", 1)).toBe(3);
    expect(leerHasta("3.9", 1)).toBe(3);
    expect(leerHasta(["4", "9"], 1)).toBe(4);
    expect(leerHasta("1", 1)).toBeUndefined();
    expect(leerHasta("2", 3)).toBeUndefined();
    expect(leerHasta("abc", 1)).toBeUndefined();
    expect(leerHasta(undefined, 1)).toBeUndefined();
  });

  it("recorta al tope de páginas juntas contando desde la página de inicio", () => {
    expect(leerHasta("50", 1)).toBe(TOPE_PAGINAS_JUNTAS);
    expect(leerHasta("50", 3)).toBe(3 + TOPE_PAGINAS_JUNTAS - 1);
  });

  it("las páginas extra van de pagina+1 a hasta", () => {
    expect(paginasExtra(1, "4")).toEqual([2, 3, 4]);
    expect(paginasExtra(2, "4")).toEqual([3, 4]);
    expect(paginasExtra(1, undefined)).toEqual([]);
    expect(paginasExtra(1, "99")).toHaveLength(TOPE_PAGINAS_JUNTAS - 1);
  });
});

describe("juntarPaginas (recarga con ?hasta=)", () => {
  const pag = (pagina: number, ...xs: string[]) => ({ pagina, productos: xs.map(p) });

  it("junta pagina..hasta en orden", () => {
    const r = juntarPaginas(pag(1, "a", "b"), [2, 3], [pag(2, "c"), pag(3, "d")]);
    expect(ids(r.productos)).toEqual(["a", "b", "c", "d"]);
    expect(r.hasta).toBe(3);
  });

  it("sin páginas extra queda la pedida", () => {
    expect(juntarPaginas(pag(4, "a"), [], [])).toEqual({ productos: [p("a")], hasta: 4 });
  });

  it("la primera recortada (la URL pedía una página que ya no existe) no suma las extra", () => {
    const r = juntarPaginas(pag(12, "z"), [100, 101], [pag(12, "z"), pag(12, "z")]);
    expect(ids(r.productos)).toEqual(["z"]);
    expect(r.hasta).toBe(12);
  });

  it("corta en la primera extra que falla: lo de después no se junta salteado", () => {
    const r = juntarPaginas(pag(1, "a"), [2, 3, 4], [pag(2, "b"), null, pag(4, "d")]);
    expect(ids(r.productos)).toEqual(["a", "b"]);
    expect(r.hasta).toBe(2);
  });

  it("corta en una extra recortada a otra página (el catálogo tiene menos)", () => {
    const r = juntarPaginas(pag(1, "a"), [2, 3, 4], [pag(2, "b"), pag(2, "b"), pag(2, "b")]);
    expect(ids(r.productos)).toEqual(["a", "b"]);
    expect(r.hasta).toBe(2);
  });

  it("no repite productos que se corrieron de una página a la otra", () => {
    const r = juntarPaginas(pag(1, "a", "b"), [2], [pag(2, "b", "c")]);
    expect(ids(r.productos)).toEqual(["a", "b", "c"]);
  });
});

describe("URLs", () => {
  it("urlConHasta pone o quita hasta sin tocar el resto", () => {
    expect(urlConHasta("/catalogo", "", 3)).toBe("/catalogo?hasta=3");
    expect(urlConHasta("/catalogo", "?q=led&marca=A&marca=B&hasta=2", 4)).toBe("/catalogo?q=led&marca=A&marca=B&hasta=4");
    expect(urlConHasta("/catalogo", "?utm_source=x&hasta=2", null)).toBe("/catalogo?utm_source=x");
    expect(urlConHasta("/catalogo", "?hasta=2", null)).toBe("/catalogo");
  });

  it("hrefTanda pide la página al endpoint con los mismos parámetros que el catálogo", () => {
    const estado = leerEstado({ q: "led", categoria: ["A", "B"], ia: "1" });
    expect(hrefTanda(estado, 3)).toBe("/api/shop/catalogo/tanda?q=led&categoria=A&categoria=B&pagina=3&ia=1");
    expect(hrefTanda(leerEstado({}), 2)).toBe("/api/shop/catalogo/tanda?pagina=2");
  });

  it("la clave cambia con el estado, con lo que renderizó el servidor y con una entrada nueva", () => {
    const e = leerEstado({ categoria: "A" });
    const base = claveTandas(e, 1, "_b_1_");
    expect(claveTandas(leerEstado({ categoria: "A" }), 1, "_b_1_")).toBe(base);
    expect(claveTandas(leerEstado({ categoria: "B" }), 1, "_b_1_")).not.toBe(base);
    expect(claveTandas(leerEstado({ categoria: "A", vista: "lista" }), 1, "_b_1_")).not.toBe(base);
    expect(claveTandas(e, 3, "_b_1_")).not.toBe(base);
    expect(claveTandas(e, 1, "_b_2_")).not.toBe(base);
  });
});

describe("acumular y aplicarTanda", () => {
  it("acumula en orden y sin duplicados", () => {
    expect(ids(acumular([p("a"), p("b")], [p("b"), p("c"), p("c"), p("d")]))).toEqual(["a", "b", "c", "d"]);
  });

  const t0: Tandas<{ id: string }> = { clave: "k", extras: [], hasta: 1, fin: false };
  const base = [p("a"), p("b")];

  it("suma la página pedida y avanza hasta", () => {
    const t = aplicarTanda(t0, base, 2, { productos: [p("c"), p("d")], pagina: 2, paginas: 5, total: 10 });
    expect(ids(t.extras)).toEqual(["c", "d"]);
    expect(t.hasta).toBe(2);
    expect(t.fin).toBe(false);
  });

  it("la última página termina", () => {
    const t = aplicarTanda(t0, base, 2, { productos: [p("c")], pagina: 2, paginas: 2, total: 3 });
    expect(t.fin).toBe(true);
    expect(hayMas(t.hasta, 2, t.fin)).toBe(false);
  });

  it("si la ruta recortó la página (el catálogo se achicó) termina sin sumar", () => {
    const t = aplicarTanda(t0, base, 3, { productos: [p("x")], pagina: 2, paginas: 2, total: 30 });
    expect(t.extras).toEqual([]);
    expect(t.fin).toBe(true);
  });

  it("si no llega nada nuevo termina: nunca vuelve a pedir lo mismo", () => {
    const t = aplicarTanda(t0, base, 2, { productos: [p("a"), p("b")], pagina: 2, paginas: 9, total: 200 });
    expect(t.extras).toEqual([]);
    expect(t.fin).toBe(true);
  });
});

describe("debePedir", () => {
  const listo = { activo: true, visible: true, enVuelo: false, error: false, hasta: 2, paginas: 5, fin: false };

  it("pide con el final a la vista y algo por traer", () => {
    expect(debePedir(listo)).toBe(true);
  });

  it.each([
    ["en desktop", { activo: false }],
    ["con el final fuera de la vista", { visible: false }],
    ["con otro pedido en vuelo", { enVuelo: true }],
    ["con un error pendiente (se reintenta a mano)", { error: true }],
    ["en la última página", { hasta: 5 }],
    ["terminado", { fin: true }],
  ])("no pide %s", (_, cambio) => {
    expect(debePedir({ ...listo, ...cambio })).toBe(false);
  });
});

describe("textos", () => {
  it("Mostrando N de total, con separador de miles es-AR", () => {
    expect(textoMostrando(48, 8016)).toBe("Mostrando 48 de 8.016");
    expect(textoMostrando(48, 8016, true)).toBe("Mostrando 48 de 8.016 · cargando más…");
    expect(textoMostrando(30, 20)).toBe("Mostrando 20 de 20");
  });

  it("posición del clic: página e índice dentro de ella", () => {
    expect(posicionEnPagina(1, 0)).toEqual({ pagina: 1, indice: 0 });
    expect(posicionEnPagina(1, 25)).toEqual({ pagina: 2, indice: 1 });
    expect(posicionEnPagina(3, 48)).toEqual({ pagina: 5, indice: 0 });
  });

  it("la tanda es una página del catálogo", () => {
    expect(POR_TANDA).toBe(PRODUCTOS_POR_PAGINA);
  });
});
