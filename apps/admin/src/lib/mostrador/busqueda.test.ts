import { describe, expect, it } from "vitest"
import { codigoPlano, interpretarBusqueda, normalizarTexto, plural } from "./busqueda"

const textos = (q: string) => interpretarBusqueda(q)?.tokens.map((t) => t.texto)
// Las expresiones que se mandan a Postgres usan sólo sintaxis que JavaScript interpreta igual.
const coincide = (q: string, texto: string) =>
  interpretarBusqueda(q)!.tokens.every((t) => new RegExp(t.patron).test(normalizarTexto(texto)))
const enCodigo = (q: string, codigo: string) => {
  const [t] = interpretarBusqueda(q)!.tokens
  return t.patronCodigo !== null && new RegExp(t.patronCodigo).test(codigoPlano(codigo))
}

describe("normalizarTexto", () => {
  it("minúsculas, sin tildes, coma decimal como punto y superíndices planos", () => {
    expect(normalizarTexto("Lámpara CÁLIDA 2,5 mm²")).toBe("lampara calida 2.5 mm2")
  })
  it("la coma que no está entre dígitos se conserva", () => {
    expect(normalizarTexto("negro, 3 polos")).toBe("negro, 3 polos")
  })
  it("el código plano deja sólo letras y números", () => {
    expect(codigoPlano("AB-100/x .2")).toBe("ab100x2")
  })
})

describe("plural", () => {
  it.each([
    ["lamparas", "lampara"],
    ["reflectores", "reflector"],
    ["cables", "cabl"],
    ["bases", "base"],
    ["gris", "gris"],
    ["tres", "tres"],
    ["100ks", "100ks"],
  ])("%s → %s", (entrada, salida) => {
    expect(plural(entrada)).toBe(salida)
  })
})

describe("interpretarBusqueda", () => {
  it("parte en palabras y saca la puntuación de los bordes", () => {
    expect(textos("  Cables,  Celeste 2,5. ")).toEqual(["cabl", "celeste", "2.5"])
  })
  it("usa como mucho 8 palabras y no repite", () => {
    expect(textos("a1 b1 c1 d1 e1 f1 g1 h1 i1 j1")).toHaveLength(8)
    expect(textos("led LED")).toEqual(["led"])
  })
  it("menos de 2 caracteres útiles no busca", () => {
    for (const q of ["", " ", "a", " - ", "--"]) expect(interpretarBusqueda(q)).toBeNull()
  })
  it("todas las palabras, en cualquier orden y sin tildes", () => {
    expect(coincide("celeste 2,5 cable", "Cable unipolar celeste 2,5 mm")).toBe(true)
    expect(coincide("calida lampara", "LÁMPARA LED cálida")).toBe(true)
    expect(coincide("celeste negro", "Cable unipolar celeste")).toBe(false)
  })
  it("un número no coincide con el final de otro más largo", () => {
    expect(coincide("10w", "Reflector 110W")).toBe(false)
    expect(coincide("5 mm", "Cable 2.5 mm")).toBe(false)
    expect(coincide("10w", "Reflector 10W")).toBe(true)
    expect(coincide("10w", "REF-10W")).toBe(true)
  })
  it("contra el texto de la base, coma y punto decimal valen lo mismo", () => {
    const sinNormalizar = (q: string, texto: string) =>
      interpretarBusqueda(q)!.tokens.every((t) => new RegExp(t.patron).test(texto))
    expect(sinNormalizar("2.5", "cable 2,5 mm")).toBe(true)
    expect(sinNormalizar("5 mm", "cable 2,5 mm")).toBe(false)
    expect(sinNormalizar("10w", "reflector,10w")).toBe(true)
  })
  it("cómo lo pide el cliente encuentra cómo figura en el catálogo", () => {
    expect(coincide("térmica 20a", "Interruptor termomagnético 2P 20A")).toBe(true)
    expect(coincide("termicas", "Llave térmica bipolar")).toBe(true)
    expect(coincide("disyuntor", "Interruptor diferencial 40A")).toBe(true)
    expect(coincide("foco", "Lámpara bulbo 9W")).toBe(true)
    expect(coincide("disyuntor", "Interruptor termomagnético")).toBe(false)
    expect(coincide("constructor", "Cable")).toBe(false)
  })
  it("una medida vale pegada o separada de su unidad", () => {
    expect(coincide("20a", "Llave 20 A")).toBe(true)
    expect(coincide("2,5mm", "Cable 2,50 mm")).toBe(false)
    expect(coincide("20a", "Cinta 20 amarilla")).toBe(false)
    expect(coincide("20a", "Llave 120 A")).toBe(false)
  })
  it("escapa los caracteres especiales de la expresión", () => {
    expect(coincide("a+b (x)", "kit a+b (x)")).toBe(true)
    expect(coincide("1.5", "cable 135")).toBe(false)
    for (const q of ["((", "a[", "x{2,", "\\d"]) {
      for (const t of interpretarBusqueda(q)?.tokens ?? []) expect(() => new RegExp(t.patron)).not.toThrow()
    }
  })
  it("por código: sin guiones, sin sufijo y sin confundir números", () => {
    expect(enCodigo("ab100", "AB-100-XY")).toBe(true)
    expect(enCodigo("ab-100", "AB100")).toBe(true)
    expect(enCodigo("100x", "AB-100-XY")).toBe(true)
    expect(enCodigo("10w", "REF-110W")).toBe(false)
  })
  it("las palabras muy cortas y los decimales no se buscan en el código sin signos", () => {
    expect(interpretarBusqueda("ab")!.tokens[0].patronCodigo).toBeNull()
    expect(interpretarBusqueda("2,5")!.tokens[0].patronCodigo).toBeNull()
  })
  it("la búsqueda completa sin signos sirve para el código exacto", () => {
    expect(interpretarBusqueda("AB 100-xy")!.plano).toBe("ab100xy")
  })
  it("un código de barras (lector USB) se normaliza como el del espejo", () => {
    expect(interpretarBusqueda("012345678905")!.barras).toBe("0012345678905")
    expect(interpretarBusqueda(" 7791234567898 ")!.barras).toBe("7791234567898")
    expect(interpretarBusqueda("cable celeste")!.barras).toBeNull()
    // Una numeración propia también puede estar asociada a un producto.
    expect(interpretarBusqueda("123456")!.barras).toBe("123456")
  })
  it("recorta una búsqueda desmedida", () => {
    expect(interpretarBusqueda("x".repeat(500))!.tokens[0].texto).toHaveLength(100)
  })
})
