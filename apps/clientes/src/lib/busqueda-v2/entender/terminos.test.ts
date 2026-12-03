import { describe, expect, it } from "vitest";
import { PESO_CONTEXTO, PESO_MEDIDA, esLugar, terminosDe, terminosDeFrase } from "./terminos";
import { PESO_EXPANSION } from "./sinonimos";

const peso = (q: string, absorbidos: string[] = []) =>
  Object.fromEntries(terminosDe(q, new Set(absorbidos)).map((t) => [t.texto, t.peso]));

describe("términos con peso", () => {
  it("vacías afuera, contexto y medidas sólo ordenan, el resto recupera", () => {
    expect(peso("cable para toma cocina")).toEqual({
      cable: 1,
      toma: 1,
      cocina: PESO_CONTEXTO,
      tomacorriente: PESO_EXPANSION,
    });
    expect(peso("termica 20 amperes")).toMatchObject({ termica: 1, "20": PESO_MEDIDA, amperes: PESO_CONTEXTO });
  });

  it("los absorbidos por un atributo explícito no quedan como texto", () => {
    expect(peso("foco calido e27", ["calido", "e27"])).toEqual({ foco: 1, lampara: PESO_EXPANSION, bulbo: PESO_EXPANSION });
  });

  it("lo que se ilumina o se mira es contexto («iluminar un cartel», «ver la casa»)", () => {
    expect(peso("iluminar un cartel de noche")).toEqual({ iluminar: PESO_CONTEXTO, cartel: PESO_CONTEXTO, noche: PESO_CONTEXTO });
    expect(peso("camara para ver la casa desde el celular")).toMatchObject({ camara: 1, casa: PESO_CONTEXTO, celular: 1 });
  });

  it("los operadores de rango («hasta», «menos de», «desde») son contexto: la medida decide, no recuperan", () => {
    expect(peso("hasta 50w")).toEqual({ hasta: PESO_CONTEXTO, "50w": PESO_MEDIDA });
    expect(peso("lampara de menos de 10w")).toEqual({ lampara: 1, menos: PESO_CONTEXTO, "10w": PESO_MEDIDA });
    expect(peso("reflector de mas de 100w")).toEqual({ reflector: 1, proyector: PESO_EXPANSION, "100w": PESO_MEDIDA });
  });

  it("una frase sólo de contexto no deja nada que recupere", () => {
    expect(Object.values(peso("luz para el patio que no se moje")).every((p) => p < 0.6)).toBe(true);
  });
});

describe("un lugar que también es un producto, sin otra palabra de producto ni de luz", () => {
  it("«escalera» y «escalera chica» buscan la escalera; el tamaño sigue siendo contexto", () => {
    expect(peso("escalera")).toEqual({ escalera: 1 });
    expect(peso("escalera chica")).toEqual({ escalera: 1, chica: PESO_CONTEXTO });
    expect(peso("escaleras")).toEqual({ escaleras: 1 });
    expect(peso("necesito una escalera")).toMatchObject({ escalera: 1, necesito: PESO_CONTEXTO });
  });

  it("con luz o con una palabra de producto, la escalera sigue siendo el lugar", () => {
    expect(peso("luz para la escalera")).toEqual({ luz: PESO_CONTEXTO, escalera: PESO_CONTEXTO });
    expect(peso("iluminar la escalera")).toEqual({ iluminar: PESO_CONTEXTO, escalera: PESO_CONTEXTO });
    expect(peso("algo que se prenda solo en la escalera")).toMatchObject({ escalera: PESO_CONTEXTO });
    expect(peso("aplique para escalera")).toMatchObject({ aplique: 1, escalera: PESO_CONTEXTO });
    expect(peso("lampara para la escalera")).toMatchObject({ lampara: 1, escalera: PESO_CONTEXTO });
  });

  it("los demás lugares no cambian: «patio», «frente», «jardin» solos siguen como contexto", () => {
    expect(peso("patio")).toEqual({ patio: PESO_CONTEXTO });
    expect(peso("frente")).toEqual({ frente: PESO_CONTEXTO });
    expect(peso("algo para el jardin")).toMatchObject({ jardin: PESO_CONTEXTO });
  });
});

describe("palabras que nombran un tipo de producto no son contexto", () => {
  it.each(["escritorio", "mesa", "techo", "pared", "piso"])("«%s» recupera y ordena con peso 1", (palabra) => {
    expect(peso(`lampara de ${palabra}`)).toMatchObject({ lampara: 1, [palabra]: 1 });
  });

  it("los casos del banco que las usan", () => {
    expect(peso("ventilador de techo con luz")).toMatchObject({ ventilador: 1, techo: 1, luz: PESO_CONTEXTO });
    expect(peso("spot para embutir en el techo")).toMatchObject({ spot: 1, embutir: 1, techo: 1 });
    expect(peso("lampara para leer en la mesa de luz")).toMatchObject({ lampara: 1, leer: PESO_CONTEXTO, mesa: 1, luz: PESO_CONTEXTO });
    // «pie» ya era significativo: «lampara de pie» no cambia.
    expect(peso("lampara de pie")).toMatchObject({ lampara: 1, pie: 1 });
  });

  it("los lugares siguen siendo contexto: «luz para el patio» y «iluminar un cartel de noche» no cambian", () => {
    expect(peso("luz para el patio")).toEqual({ luz: PESO_CONTEXTO, patio: PESO_CONTEXTO });
    expect(peso("lampara de jardin")).toMatchObject({ lampara: 1, jardin: PESO_CONTEXTO });
    expect(esLugar("jardines")).toBe(true);
  });

  it("baño, ducha, lavadero y galería son lugares: «luz para la ducha» no busca productos que se llamen «ducha»", () => {
    expect(peso("luz para la ducha")).toEqual({ luz: PESO_CONTEXTO, ducha: PESO_CONTEXTO });
    expect(peso("luz para el lavadero")).toEqual({ luz: PESO_CONTEXTO, lavadero: PESO_CONTEXTO });
    expect(peso("lampara para la galeria")).toMatchObject({ lampara: 1, galeria: PESO_CONTEXTO });
    expect(peso("lampara para el bano")).toMatchObject({ lampara: 1, bano: PESO_CONTEXTO });
    expect(esLugar("escritorio")).toBe(false);
  });
});

describe("terminosDeFrase", () => {
  const frase = (q: string) => terminosDeFrase(terminosDe(q));

  it("las significativas y los lugares, en el orden de la consulta", () => {
    expect(frase("lampara de escritorio")).toEqual(["lampara", "escritorio"]);
    expect(frase("lampara de jardin")).toEqual(["lampara", "jardin"]);
  });

  it("no cuenta el contexto de pedido, las medidas ni las expansiones", () => {
    expect(frase("quiero una lampara")).toEqual(["lampara"]);
    expect(frase("lampara led 20")).toEqual(["lampara"]);
    // Lo que tomó un atributo explícito tampoco forma parte de la frase.
    expect(terminosDeFrase(terminosDe("foco calido e27", new Set(["calido", "e27"])))).toEqual(["foco"]);
  });
});

describe("frases que resuelven un sustantivo ambiguo", () => {
  const peso = (q: string, texto: string) => terminosDe(q).find((t) => t.texto === texto)?.peso;

  it("«llave térmica»: la llave es contexto, la térmica y su sinónimo buscan", () => {
    expect(peso("llave termica", "llave")).toBe(PESO_CONTEXTO);
    expect(peso("llave termica", "termica")).toBe(1);
    expect(peso("llave termica", "termomagnet")).toBe(PESO_EXPANSION);
    expect(peso("llaves termicas 2x20", "llaves")).toBe(PESO_CONTEXTO);
  });

  it("sin la frase la llave sigue siendo el producto", () => {
    expect(peso("llave", "llave")).toBe(1);
    expect(peso("llave de luz", "llave")).toBe(1);
    expect(peso("termica llave", "llave")).toBe(1);
  });

  it("campana industrial: la palabra que acompaña resuelve «campana» hacia la galponera", () => {
    for (const q of ["campana led", "campana industrial", "campana ufo", "campanas para galpon", "campana de galpon"]) {
      expect(peso(q, "campana") ?? peso(q, "campanas")).toBe(PESO_CONTEXTO);
      expect(peso(q, "galponera")).toBe(PESO_EXPANSION);
    }
    expect(peso("campana ufo", "ufo")).toBe(1);
  });

  it("«campana» sola, de cocina o colgante sigue siendo campana (sin galponeras)", () => {
    for (const q of ["campana", "campana extractora", "colgante campana", "campana de cocina"]) {
      expect(peso(q, "campana")).toBe(1);
      expect(peso(q, "galponera")).toBeUndefined();
    }
  });

  it("«doble rayo» es el aplique bidireccional: «doble» no arrastra tomas ni teclas dobles", () => {
    for (const q of ["doble rayo", "aplique doble rayo", "apliques doble rayo"]) {
      expect(peso(q, "doble")).toBe(PESO_CONTEXTO);
      expect(peso(q, "rayo")).toBe(1);
      expect(peso(q, "bidireccional")).toBe(PESO_EXPANSION);
    }
    expect(peso("tomacorriente doble", "doble")).toBe(1);
    expect(peso("aplique bidireccional", "doble rayo")).toBe(PESO_EXPANSION);
  });

  it("«campana industrial»: tampoco «industrial» busca por su cuenta", () => {
    expect(peso("campana industrial", "industrial")).toBe(PESO_CONTEXTO);
  });

  it("base de carga: busca cargadores y la frase entera, no «base» ni «carga» sueltas", () => {
    for (const q of ["base de carga", "bases de carga", "base de carga 20v"]) {
      expect(peso(q, "cargador")).toBe(PESO_EXPANSION);
      expect(peso(q, "base de carga")).toBe(PESO_EXPANSION);
      expect(peso(q, "base") ?? peso(q, "bases")).toBe(PESO_CONTEXTO);
      expect(peso(q, "carga")).toBe(PESO_CONTEXTO);
    }
    expect(peso("cargador", "cargador")).toBe(1);
    expect(peso("cargadores", "base de carga")).toBe(PESO_EXPANSION);
    expect(peso("descargador", "base de carga")).toBeUndefined();
    expect(peso("base cargador", "base")).toBe(PESO_CONTEXTO);
    expect(peso("base cargador", "cargador")).toBe(1);
    expect(peso("base fusible", "base")).toBe(1);
    expect(peso("base fusible", "cargador")).toBeUndefined();
    expect(peso("velador con base de carga", "velador")).toBe(1);
  });

  it("el formato de panel solo es un único término, con o sin espacios", () => {
    for (const q of ["600x600", "600 x 600", "600 x 600 mm"]) expect(terminosDe(q)).toEqual([{ texto: "600x600", peso: PESO_MEDIDA }]);
    expect(terminosDe("60 x 60")).toEqual([{ texto: "60x60", peso: PESO_MEDIDA }]);
  });

  it("luz de galpón: el galpón sigue siendo lugar pero suma galponeras", () => {
    for (const q of ["luz de galpon", "luces para el galpon", "iluminacion para galpones"]) {
      expect(peso(q, "galponera")).toBe(PESO_EXPANSION);
      expect(peso(q, "galpon") ?? peso(q, "galpones")).toBe(PESO_CONTEXTO);
    }
    expect(peso("tablero para galpon", "galponera")).toBeUndefined();
  });
});
