import { describe, expect, it } from "vitest";
import {
  MAX_SUGERENCIAS,
  categoriaSugerida,
  frecuentesQueCompletan,
  hrefBusquedaEnCategoria,
  moverActiva,
  normalizarConsulta,
  coincidenPorNombre,
  opcionesBuscador,
  partirSugerencia,
} from "./buscador-sugerencias";
import { IA_PLAN, estadoDeBusqueda } from "./catalogo-url";

describe("frecuentesQueCompletan", () => {
  const frecuentes = ["reflector led", "Reflector solar", "lámpara led", "reflector", "reflector  LED", "tira led"];

  it("las que empiezan con lo escrito, sin tildes ni mayúsculas, sin repetidas ni la igual a lo escrito", () => {
    expect(frecuentesQueCompletan(frecuentes, "Reflector")).toEqual(["reflector led", "Reflector solar"]);
    expect(frecuentesQueCompletan(frecuentes, "lampara")).toEqual(["lámpara led"]);
    expect(frecuentesQueCompletan(frecuentes, "  REFLECTOR   l")).toEqual(["reflector led"]);
  });

  it("respeta el tope y no sugiere nada sin texto", () => {
    expect(frecuentesQueCompletan(frecuentes, "re", 1)).toEqual(["reflector led"]);
    expect(frecuentesQueCompletan(frecuentes, "   ")).toEqual([]);
  });

  it("no completa con algo que sólo contiene lo escrito en el medio", () => {
    expect(frecuentesQueCompletan(frecuentes, "led")).toEqual([]);
  });
});

describe("partirSugerencia", () => {
  it("lo escrito queda normal y lo agregado aparte (incluido el espacio)", () => {
    expect(partirSugerencia("reflector led", "reflector")).toEqual({ escrito: "reflector", agregado: " led" });
    expect(partirSugerencia("reflector led", "refl")).toEqual({ escrito: "refl", agregado: "ector led" });
  });

  it("corta sobre la sugerencia original aunque lo escrito no tenga tildes", () => {
    expect(partirSugerencia("lámpara led", "lampara")).toEqual({ escrito: "lámpara", agregado: " led" });
    expect(partirSugerencia("Lámpara LED", "LAMP")).toEqual({ escrito: "Lámp", agregado: "ara LED" });
  });

  it("con tildes en NFD (letra + marca) la marca queda con su letra", () => {
    const nfd = "lámpara led";
    expect(partirSugerencia(nfd, "la")).toEqual({ escrito: "lá", agregado: "mpara led" });
  });

  it("si no empieza con lo escrito, todo es agregado", () => {
    expect(partirSugerencia("tira led", "reflector")).toEqual({ escrito: "", agregado: "tira led" });
  });
});

describe("categoriaSugerida", () => {
  const p = (category?: string, categoriaPropiaId?: string) => ({ category, categoriaPropiaId });

  it("sin árbol propio: la categoría de Alegra que más aparece", () => {
    expect(categoriaSugerida([p("ILUMINACION"), p("EXTERIOR"), p("EXTERIOR")], {})).toBe("EXTERIOR");
  });

  it("si ninguna se repite, la del primero que tenga categoría", () => {
    expect(categoriaSugerida([p(), p("ILUMINACION"), p("EXTERIOR")], {})).toBe("ILUMINACION");
  });

  it("empate: la que aparece primero", () => {
    expect(categoriaSugerida([p("A"), p("B"), p("B"), p("A")], {})).toBe("A");
  });

  it("con árbol propio: el nombre de la categoría propia (lo que filtra `?categoria=`), nunca la de Alegra", () => {
    const nombres = { c1: "Reflectores", c2: "Lámparas" };
    expect(categoriaSugerida([p("ILUMINACION", "c2"), p("ILUMINACION", "c1"), p("EXTERIOR", "c1")], nombres)).toBe("Reflectores");
    expect(categoriaSugerida([p("ILUMINACION"), p("ILUMINACION", "c-inactiva")], nombres)).toBeUndefined();
  });

  it("sin los nombres (cargando o con error) no sugiere categoría", () => {
    expect(categoriaSugerida([p("ILUMINACION")], null)).toBeUndefined();
  });
});

describe("hrefBusquedaEnCategoria", () => {
  it("al catálogo con la búsqueda y la categoría, y se lee de vuelta igual", () => {
    const href = hrefBusquedaEnCategoria(" reflector ", "Iluminación");
    expect(href).toBe("/catalogo?q=reflector&categoria=Iluminaci%C3%B3n");
    const estado = estadoDeBusqueda(new URL(href, "https://tienda.example").searchParams);
    expect(estado.query).toBe("reflector");
    expect(estado.categorias).toEqual(["Iluminación"]);
    expect(estado.orden).toBe("relevancia");
    expect(estado.ia).toBeUndefined();
  });

  it("con el flag `busqueda-ia` lleva `ia=1` (la página usa el plan, como el desplegable)", () => {
    const href = hrefBusquedaEnCategoria("luz para el patio", "Exterior", true);
    expect(href).toBe("/catalogo?q=luz+para+el+patio&categoria=Exterior&ia=1");
    expect(estadoDeBusqueda(new URL(href, "https://tienda.example").searchParams).ia).toBe(IA_PLAN);
  });
});

describe("opcionesBuscador", () => {
  const base = {
    texto: "reflector",
    textoProductos: "reflector",
    completas: ["reflector led", "reflector solar", "reflector 50w", "reflector exterior", "tira led"],
    categoria: "Iluminación",
    productos: [{ id: "1" }, { id: "2" }, { id: "3" }, { id: "4" }],
    busquedaIa: false,
    conVerTodos: true,
  };

  it("orden: «Ver todos», sugerencias (la categoría al final, hasta 4 en total) y 3 productos", () => {
    const o = opcionesBuscador(base);
    expect(o.map((x) => x.tipo)).toEqual(["todos", "sugerencia", "sugerencia", "sugerencia", "categoria", "producto", "producto", "producto"]);
    expect(o.filter((x) => x.tipo === "sugerencia" || x.tipo === "categoria")).toHaveLength(MAX_SUGERENCIAS);
    expect(o.map((x) => x.id)).toEqual([
      "todos",
      "sugerencia:reflector led",
      "sugerencia:reflector solar",
      "sugerencia:reflector 50w",
      "categoria",
      "producto:1",
      "producto:2",
      "producto:3",
    ]);
  });

  it("cada fila lleva a lo que dice: la sugerencia busca la sugerencia, «Ver todos» es el Enter", () => {
    const o = opcionesBuscador(base);
    const sug = o[1];
    expect(sug).toMatchObject({ texto: "reflector led", escrito: "reflector", agregado: " led", href: "/catalogo?q=reflector%20led" });
    expect(o[4]).toMatchObject({ tipo: "categoria", texto: "reflector", categoria: "Iluminación", href: "/catalogo?q=reflector&categoria=Iluminaci%C3%B3n" });
    expect(o[0]).toMatchObject({ tipo: "todos", href: "/catalogo?q=reflector" });
    expect(o[5]).toMatchObject({ tipo: "producto", href: "/producto/1" });
  });

  it("con el flag `busqueda-ia` las búsquedas pasan por /buscar; la categoría va al catálogo con el plan (`ia=1`)", () => {
    const o = opcionesBuscador({ ...base, busquedaIa: true });
    expect(o[1].href).toBe("/buscar?q=reflector+led");
    expect(o.find((x) => x.tipo === "todos")?.href).toBe("/buscar?q=reflector");
    expect(o.find((x) => x.tipo === "categoria")?.href).toBe("/catalogo?q=reflector&categoria=Iluminaci%C3%B3n&ia=1");
  });

  it("sin búsquedas que completen: «Ver todos» y la categoría arriba", () => {
    const o = opcionesBuscador({ ...base, completas: null });
    expect(o.map((x) => x.tipo)).toEqual(["todos", "categoria", "producto", "producto", "producto"]);
  });

  it("sin categoría las frecuentes usan los 4 lugares", () => {
    const o = opcionesBuscador({ ...base, categoria: undefined });
    expect(o.filter((x) => x.tipo === "sugerencia")).toHaveLength(4);
  });

  it("sin productos y la búsqueda terminada: ni «Ver todos» ni productos", () => {
    const o = opcionesBuscador({ ...base, completas: [], categoria: undefined, productos: [], conVerTodos: false });
    expect(o).toEqual([]);
  });

  it("categorías y marcas por nombre van después de las sugerencias y filtran el catálogo", () => {
    const o = opcionesBuscador({ ...base, completas: [], porNombre: { categorias: ["Reflectores"], marcas: ["MACROLED"] } });
    expect(o.map((x) => x.id)).toEqual([
      "todos",
      "filtro:categoria:reflectores",
      "filtro:marca:macroled",
      "producto:1",
      "producto:2",
      "producto:3",
    ]);
    expect(o[1]).toMatchObject({ clase: "categoria", href: "/catalogo?categoria=Reflectores" });
    expect(o[2]).toMatchObject({ clase: "marca", href: "/catalogo?marca=MACROLED" });
  });

  it("si lo escrito es una marca, no va «x en Categoría»", () => {
    const o = opcionesBuscador({ ...base, completas: [], porNombre: { categorias: [], marcas: ["MACROLED"] } });
    expect(o.map((x) => x.tipo)).toEqual(["todos", "filtro", "producto", "producto", "producto"]);
  });

  it("la categoría de los productos no se repite si ya aparece por nombre", () => {
    const o = opcionesBuscador({ ...base, completas: [], categoria: "Reflectores", porNombre: { categorias: ["Reflectores"], marcas: [] } });
    expect(o.filter((x) => x.tipo === "categoria")).toHaveLength(0);
    expect(o.filter((x) => x.tipo === "filtro")).toHaveLength(1);
  });

  it("sin texto no hay opciones", () => {
    expect(opcionesBuscador({ ...base, texto: "  " })).toEqual([]);
  });
});

describe("coincidenPorNombre", () => {
  const nombres = ["Reflectores", "Reflectores solares", "Tiras LED", "Paneles LED", "Iluminación", "Lámparas LED"];
  it("cada palabra escrita es el comienzo de una palabra del nombre (sin tildes)", () => {
    expect(coincidenPorNombre(nombres, "refl")).toEqual(["Reflectores", "Reflectores solares"]);
    expect(coincidenPorNombre(nombres, "lampara")).toEqual(["Lámparas LED"]);
    expect(coincidenPorNombre(nombres, "tira led")).toEqual(["Tiras LED"]);
  });
  it("primero los que arrancan con lo escrito, después los más cortos; tope", () => {
    expect(coincidenPorNombre(nombres, "led", 3)).toEqual(["Tiras LED", "Paneles LED", "Lámparas LED"]);
    expect(coincidenPorNombre(nombres, "led")).toHaveLength(2);
  });
  it("una letra o nada coincide: vacío", () => {
    expect(coincidenPorNombre(nombres, "r")).toEqual([]);
    expect(coincidenPorNombre(nombres, "bidireccional")).toEqual([]);
  });
});

describe("moverActiva", () => {
  const o = [{ id: "a" }, { id: "b" }, { id: "c" }];

  it("↓ desde el campo va a la primera y avanza hasta la última sin dar la vuelta", () => {
    expect(moverActiva(o, null, "ArrowDown")).toBe("a");
    expect(moverActiva(o, "a", "ArrowDown")).toBe("b");
    expect(moverActiva(o, "c", "ArrowDown")).toBe("c");
  });

  it("↑ desde la primera vuelve al campo; desde el campo va a la última", () => {
    expect(moverActiva(o, "b", "ArrowUp")).toBe("a");
    expect(moverActiva(o, "a", "ArrowUp")).toBeNull();
    expect(moverActiva(o, null, "ArrowUp")).toBe("c");
  });

  it("una activa que ya no está (cambiaron las opciones) cuenta como el campo", () => {
    expect(moverActiva(o, "vieja", "ArrowDown")).toBe("a");
    expect(moverActiva([], "a", "ArrowDown")).toBeNull();
  });
});

describe("normalizarConsulta", () => {
  it("minúsculas, sin tildes y espacios colapsados", () => {
    expect(normalizarConsulta("  Lámpara   LED ")).toBe("lampara led");
  });
});
