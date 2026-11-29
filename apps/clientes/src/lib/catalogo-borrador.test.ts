import { describe, expect, it } from "vitest";
import {
  borradorAlElegirCategoria,
  cambiarBorrador,
  borradorSinBusqueda,
  hrefAlAplicar,
  limpiarBorrador,
  textoAplicar,
  urlVistaPrevia,
} from "./catalogo-borrador";
import { STOCK_SOLO_CON_STOCK, type EstadoCatalogo } from "./catalogo-url";

const base: EstadoCatalogo = {
  query: undefined,
  categorias: [],
  marcas: [],
  atributos: [],
  caracteristicas: [],
  orden: "destacados",
  pagina: 1,
  soloStock: false,
  vista: "grilla",
};

describe("cambiarBorrador", () => {
  it("acumula cambios sin navegar: el borrador es un estado completo", () => {
    let b = cambiarBorrador(base, { marcas: ["GENROD"] });
    b = cambiarBorrador(b, { soloStock: true });
    expect(b).toEqual({ ...base, marcas: ["GENROD"], soloStock: true });
  });

  it("un cambio con undefined borra el valor (quitar el rango de precio)", () => {
    const b = cambiarBorrador(
      { ...base, precioMin: 500, precioMax: 9000 },
      { precioMin: undefined, precioMax: undefined }
    );
    expect(b.precioMin).toBeUndefined();
    expect(b.precioMax).toBeUndefined();
  });

  it("no muta el borrador anterior", () => {
    const antes = { ...base, marcas: ["GENROD"] };
    cambiarBorrador(antes, { marcas: [] });
    expect(antes.marcas).toEqual(["GENROD"]);
  });
});

describe("limpiarBorrador", () => {
  it("vacía los filtros, vuelve a sólo con stock y conserva búsqueda, orden y vista", () => {
    const b = limpiarBorrador({
      ...base,
      query: "led",
      orden: "precio-asc",
      vista: "lista",
      pagina: 4,
      categorias: ["ILUMINACION"],
      marcas: ["GENROD"],
      precioMin: 500,
      soloStock: true,
    });
    expect(b).toEqual({
      ...base,
      query: "led",
      orden: "precio-asc",
      vista: "lista",
      pagina: 4,
      precioMin: undefined,
      precioMax: undefined,
    });
  });
});

describe("hrefAlAplicar", () => {
  it("scenario MOB-2 aplicar: una sola URL con todo el borrador", () => {
    const b = cambiarBorrador(cambiarBorrador(base, { marcas: ["GENROD"] }), {
      soloStock: true,
    });
    expect(hrefAlAplicar(base, b)).toBe(
      `/catalogo?marca=GENROD&stock=${STOCK_SOLO_CON_STOCK}`
    );
  });

  it("vuelve a la página 1 y conserva búsqueda, orden y vista de la URL", () => {
    const estado = { ...base, query: "led", orden: "precio-desc" as const, vista: "lista" as const, pagina: 7 };
    const b = cambiarBorrador(estado, { categorias: ["ILUMINACION"] });
    expect(hrefAlAplicar(estado, b)).toBe(
      "/catalogo?q=led&categoria=ILUMINACION&orden=precio-desc&vista=lista"
    );
  });

  it("sin cambios de filtros devuelve null (cerrar sin navegar)", () => {
    const estado = { ...base, marcas: ["GENROD"], pagina: 3 };
    expect(hrefAlAplicar(estado, { ...estado })).toBeNull();
  });

  it("el orden de los tildados no cuenta como cambio", () => {
    const estado = { ...base, marcas: ["GENROD", "MACROLED"] };
    expect(hrefAlAplicar(estado, { ...estado, marcas: ["MACROLED", "GENROD"] })).toBeNull();
  });

  it("limpiar en el borrador y aplicar borra los filtros de la URL", () => {
    const estado = { ...base, categorias: ["ILUMINACION"], precioMin: 500, soloStock: true };
    expect(hrefAlAplicar(estado, limpiarBorrador(estado))).toBe("/catalogo");
  });

  it("el orden se elige adentro de la hoja y sale del borrador", () => {
    const estado = { ...base, categorias: ["ILUMINACION"] };
    const b = cambiarBorrador(estado, { orden: "precio-desc" });
    expect(hrefAlAplicar(estado, b)).toBe("/catalogo?categoria=ILUMINACION&orden=precio-desc");
  });

  it("cambiar sólo el orden ya es un cambio: no devuelve null", () => {
    const estado = { ...base, marcas: ["GENROD"] };
    expect(hrefAlAplicar(estado, cambiarBorrador(estado, { orden: "precio-asc" }))).toBe(
      "/catalogo?marca=GENROD&orden=precio-asc"
    );
  });

  it("orden y filtros en la misma navegación, con la página de vuelta en 1", () => {
    const estado = { ...base, pagina: 9, orden: "nombre" as const };
    const b = cambiarBorrador(cambiarBorrador(estado, { marcas: ["DCK"] }), {
      orden: "precio-desc",
    });
    expect(hrefAlAplicar(estado, b)).toBe("/catalogo?marca=DCK&orden=precio-desc");
  });

  it("\"Limpiar filtros\" no toca el orden: no es un filtro", () => {
    const estado = { ...base, categorias: ["ILUMINACION"], orden: "precio-desc" as const };
    expect(limpiarBorrador(estado).orden).toBe("precio-desc");
    expect(hrefAlAplicar(estado, limpiarBorrador(estado))).toBe("/catalogo?orden=precio-desc");
  });

  it("volver a sólo con stock desde incluir sin stock quita el parámetro", () => {
    const estado = { ...base, soloStock: true };
    expect(hrefAlAplicar(estado, cambiarBorrador(estado, { soloStock: false }))).toBe(
      "/catalogo"
    );
  });
});

describe("atributos en la hoja", () => {
  it("un atributo tildado en el borrador viaja al aplicar; sin cambios no navega", () => {
    const b = cambiarBorrador(base, { atributos: ["tono-calido"] });
    expect(hrefAlAplicar(base, b)).toBe("/catalogo?atr=tono-calido");
    const conAtr = { ...base, atributos: ["zocalo-e27", "tono-frio"] };
    expect(hrefAlAplicar(conAtr, { ...conAtr, atributos: ["tono-frio", "zocalo-e27"] })).toBeNull();
    expect(limpiarBorrador(conAtr).atributos).toEqual([]);
  });
});

describe("medidas (ids dinámicos de atributo) en la hoja (R6.11)", () => {
  it("el id dinámico activo se conserva al aplicar otros cambios y no agrega parámetros nuevos", () => {
    const conMedida = { ...base, atributos: ["corriente_a:20", "polos:2"] };
    const b = cambiarBorrador(conMedida, { marcas: ["GENROD"] });
    expect(hrefAlAplicar(conMedida, b)).toBe("/catalogo?marca=GENROD&atr=corriente_a%3A20&atr=polos%3A2");
  });

  it("el orden en que se tildó no cuenta como cambio; quitar uno navega con el resto", () => {
    const conMedida = { ...base, atributos: ["corriente_a:20", "polos:2"] };
    expect(hrefAlAplicar(conMedida, { ...conMedida, atributos: ["polos:2", "corriente_a:20"] })).toBeNull();
    expect(hrefAlAplicar(conMedida, cambiarBorrador(conMedida, { atributos: ["polos:2"] }))).toBe("/catalogo?atr=polos%3A2");
  });

  it("limpiar el borrador saca también las medidas", () => {
    expect(limpiarBorrador({ ...base, atributos: ["corriente_a:20", "tono-frio"] }).atributos).toEqual([]);
  });
});

describe("características por tipo en la hoja", () => {
  const conCategoria = { ...base, categorias: ["TERMICAS"] };

  it("las características del borrador viajan al aplicar", () => {
    const b = cambiarBorrador(conCategoria, { caracteristicas: ["polos:2"] });
    expect(hrefAlAplicar(conCategoria, b)).toBe("/catalogo?categoria=TERMICAS&car=polos%3A2");
  });

  it("cambiar sólo una característica ya es un cambio", () => {
    expect(hrefAlAplicar(conCategoria, cambiarBorrador(conCategoria, { caracteristicas: ["polos:2"] }))).not.toBeNull();
  });

  it("al elegir otra categoría, las características de la anterior no viajan", () => {
    const estado = { ...conCategoria, caracteristicas: ["polos:2"] };
    expect(hrefAlAplicar(estado, borradorAlElegirCategoria(estado, ["LLAVES"]))).toBe("/catalogo?categoria=LLAVES");
  });

  it("las características tildadas DESPUÉS de cambiar la categoría sí viajan (las trae la vista previa)", () => {
    const estado = { ...conCategoria, caracteristicas: ["polos:2"] };
    const b = cambiarBorrador(borradorAlElegirCategoria(estado, ["LLAVES"]), { caracteristicas: ["polos:4"] });
    expect(hrefAlAplicar(estado, b)).toBe("/catalogo?categoria=LLAVES&car=polos%3A4");
    expect(urlVistaPrevia(estado, b)).toBe("/api/shop/catalogo/vista-previa?categoria=LLAVES&car=polos%3A4");
  });

  it("limpiar en el borrador y aplicar borra las características de la URL", () => {
    const estado = { ...conCategoria, caracteristicas: ["polos:2"] };
    expect(hrefAlAplicar(estado, limpiarBorrador(estado))).toBe("/catalogo");
  });
});

describe("potencia en la hoja", () => {
  it("el rango de potencia del borrador viaja al aplicar", () => {
    const b = cambiarBorrador(base, { potenciaMin: 10, potenciaMax: 50 });
    expect(hrefAlAplicar(base, b)).toBe("/catalogo?potencia_min=10&potencia_max=50");
  });

  it("cambiar sólo la potencia ya es un cambio: no devuelve null", () => {
    expect(hrefAlAplicar(base, cambiarBorrador(base, { potenciaMax: 100 }))).not.toBeNull();
  });

  it("limpiar en el borrador y aplicar borra la potencia de la URL", () => {
    const conPotencia = { ...base, potenciaMin: 10, potenciaMax: 50 };
    expect(hrefAlAplicar(conPotencia, limpiarBorrador(conPotencia))).toBe("/catalogo");
  });
});

describe("categoría en el borrador (ya no navega al tocarla)", () => {
  const estado: EstadoCatalogo = {
    ...base,
    marcas: ["GENROD"],
    caracteristicas: ["polos:2"],
    categorias: ["TERMICAS"],
    orden: "precio-asc",
    pagina: 3,
  };

  it("borradorAlElegirCategoria cambia la categoría, descarta las características y conserva el resto", () => {
    const b = cambiarBorrador(estado, { precioMin: 500, soloStock: true });
    expect(borradorAlElegirCategoria(b, ["LLAVES"])).toEqual({
      ...b,
      categorias: ["LLAVES"],
      caracteristicas: [],
    });
  });

  it("no muta el borrador anterior", () => {
    const antes = { ...estado };
    borradorAlElegirCategoria(estado, ["LLAVES"]);
    expect(estado).toEqual(antes);
  });

  it("al aplicar: una URL con la categoría nueva y sin car", () => {
    expect(hrefAlAplicar(estado, borradorAlElegirCategoria(estado, ["LLAVES"]))).toBe(
      "/catalogo?categoria=LLAVES&marca=GENROD&orden=precio-asc"
    );
  });

  it("categoría y el resto del borrador viajan juntos", () => {
    const sinCategoria = { ...base };
    const b = cambiarBorrador(cambiarBorrador(sinCategoria, { precioMin: 500, precioMax: 9000 }), {
      marcas: ["DCK"],
    });
    expect(hrefAlAplicar(sinCategoria, borradorAlElegirCategoria(b, ["TERMICAS"]))).toBe(
      "/catalogo?categoria=TERMICAS&marca=DCK&precio_min=500&precio_max=9000"
    );
  });

  it("quitar la última categoría también espera a aplicar", () => {
    expect(hrefAlAplicar(estado, borradorAlElegirCategoria(estado, []))).toBe("/catalogo?marca=GENROD&orden=precio-asc");
  });

  it("la misma categoría y el resto igual a la URL no navega", () => {
    const sinCar = { ...estado, caracteristicas: [] };
    expect(hrefAlAplicar(sinCar, borradorAlElegirCategoria(sinCar, ["TERMICAS"]))).toBeNull();
  });

  it("\"Limpiar filtros\" de la hoja también limpia las características", () => {
    expect(limpiarBorrador(estado).caracteristicas).toEqual([]);
  });
});

describe("stock en el borrador", () => {
  it("prender 'Solo con stock' viaja al aplicar", () => {
    expect(hrefAlAplicar(base, cambiarBorrador(base, { soloStock: true }))).toBe(`/catalogo?stock=${STOCK_SOLO_CON_STOCK}`);
  });

  it("con lo que ya se había tocado", () => {
    const b = cambiarBorrador(cambiarBorrador(base, { marcas: ["DCK"] }), { soloStock: true });
    expect(hrefAlAplicar(base, b)).toBe(`/catalogo?marca=DCK&stock=${STOCK_SOLO_CON_STOCK}`);
  });

  it("elegir un local viaja con el local", () => {
    expect(hrefAlAplicar(base, cambiarBorrador(base, { retiroEn: "igz", soloStock: false }))).toBe("/catalogo?retiro=igz");
  });
});

describe("quitar la búsqueda en el borrador (la X de la búsqueda en la hoja)", () => {
  const conBusqueda: EstadoCatalogo = { ...base, query: "luz cálida para el living", ia: "1", orden: "relevancia" };

  it("quita el texto y el plan, y el orden vuelve al default sin búsqueda", () => {
    expect(hrefAlAplicar(conBusqueda, borradorSinBusqueda(conBusqueda))).toBe("/catalogo");
  });

  it("lleva lo que ya se había tocado en la hoja", () => {
    const b = borradorSinBusqueda(cambiarBorrador(conBusqueda, { marcas: ["DCK"] }));
    expect(hrefAlAplicar(conBusqueda, b)).toBe("/catalogo?marca=DCK");
  });

  it("respeta un orden elegido en la hoja", () => {
    const b = borradorSinBusqueda(cambiarBorrador(conBusqueda, { orden: "precio-asc" }));
    expect(hrefAlAplicar(conBusqueda, b)).toBe("/catalogo?orden=precio-asc");
  });

  it("el selector de orden deja «Relevancia» (sin búsqueda no existe)", () => {
    expect(borradorSinBusqueda(conBusqueda).orden).not.toBe("relevancia");
  });

  it("con la búsqueda intacta, aplicar la conserva", () => {
    expect(hrefAlAplicar(conBusqueda, cambiarBorrador(conBusqueda, { marcas: ["DCK"] }))).toContain("q=");
  });
});

describe("urlVistaPrevia", () => {
  it("la URL del borrador, en la ruta de la vista previa", () => {
    const estado = { ...base, categorias: ["TERMICAS"], marcas: ["GENROD"] };
    expect(urlVistaPrevia(estado, borradorAlElegirCategoria(estado, ["LLAVES"]))).toBe(
      "/api/shop/catalogo/vista-previa?categoria=LLAVES&marca=GENROD"
    );
  });

  it("sin cambios no hay nada que contar", () => {
    expect(urlVistaPrevia(base, base)).toBeNull();
  });

  it("todos los filtros limpios cuentan el catálogo entero", () => {
    const estado = { ...base, marcas: ["DCK"] };
    expect(urlVistaPrevia(estado, limpiarBorrador(estado))).toBe("/api/shop/catalogo/vista-previa");
  });
});

describe("textoAplicar", () => {
  it.each([
    [undefined, "Aplicar"],
    [0, "Sin resultados"],
    [1, "Ver 1 resultado"],
    [24, "Ver 24 resultados"],
    [1104, "Ver 1.104 resultados"],
  ])("%s → %s", (total, texto) => {
    expect(textoAplicar(total)).toBe(texto);
  });
});
