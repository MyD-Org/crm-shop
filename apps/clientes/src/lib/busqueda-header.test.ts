import { describe, expect, it } from "vitest";
import { busquedaAplicada, hrefSinBusqueda } from "./busqueda-header";

const sp = (q: string) => new URLSearchParams(q);

describe("busquedaAplicada", () => {
  it("en el catálogo, la búsqueda de la URL", () => {
    expect(busquedaAplicada("/catalogo", sp("q=tira%20led&cat=ILUMINACION"))).toBe("tira led");
  });

  it("en el catálogo sin búsqueda, vacío", () => {
    expect(busquedaAplicada("/catalogo", sp("cat=ILUMINACION"))).toBe("");
  });

  it("fuera del catálogo, vacío aunque la URL traiga q", () => {
    expect(busquedaAplicada("/", sp(""))).toBe("");
    expect(busquedaAplicada("/producto/123", sp(""))).toBe("");
    expect(busquedaAplicada("/marcas/led-premium", sp("q=panel"))).toBe("");
  });

  it("sin ruta todavía, vacío", () => {
    expect(busquedaAplicada(null, sp("q=panel"))).toBe("");
  });
});

describe("hrefSinBusqueda", () => {
  it("saca la búsqueda y su plan, conserva los demás filtros y vuelve a la página 1", () => {
    expect(hrefSinBusqueda("/catalogo", sp("q=doble%20rayo&ia=1&marca=MACROLED&categoria=Tomas&categoria=Llaves&pagina=3&hasta=4"))).toBe(
      "/catalogo?categoria=Tomas&categoria=Llaves&marca=MACROLED",
    );
  });

  it("«Relevancia» pasa al orden por defecto; otro orden se conserva", () => {
    expect(hrefSinBusqueda("/catalogo", sp("q=panel&orden=relevancia"))).toBe("/catalogo");
    expect(hrefSinBusqueda("/catalogo", sp("q=panel&orden=precio-asc"))).toBe("/catalogo?orden=precio-asc");
  });

  it("sin búsqueda aplicada (o fuera del catálogo), null", () => {
    expect(hrefSinBusqueda("/catalogo", sp("marca=MACROLED"))).toBeNull();
    expect(hrefSinBusqueda("/marcas/led-premium", sp("q=panel"))).toBeNull();
    expect(hrefSinBusqueda(null, sp("q=panel"))).toBeNull();
  });
});
