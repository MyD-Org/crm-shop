import { describe, expect, it } from "vitest"
import { heredaDe, validarValoresTipicos, type CategoriaArbol } from "./categoria-datos-envio"

describe("validarValoresTipicos", () => {
  it("acepta los cuatro datos, con coma decimal", () => {
    expect(validarValoresTipicos({ pesoKg: "1,2", altoCm: 10, anchoCm: "20", largoCm: 30 })).toEqual({
      ok: true,
      valores: { pesoKg: 1.2, altoCm: 10, anchoCm: 20, largoCm: 30 },
    })
  })
  it("exige peso y medidas juntos", () => {
    expect(validarValoresTipicos({ pesoKg: 1 })).toMatchObject({ ok: false, campo: "medidas" })
    expect(validarValoresTipicos({ altoCm: 1, anchoCm: 1, largoCm: 1 })).toMatchObject({ ok: false, campo: "pesoKg" })
    expect(validarValoresTipicos({ pesoKg: 0, altoCm: 1, anchoCm: 1, largoCm: 1 })).toMatchObject({ ok: false, campo: "pesoKg" })
    expect(validarValoresTipicos(null)).toMatchObject({ ok: false })
  })
})

describe("heredaDe", () => {
  const c = (id: string, parentId: string | null): [string, CategoriaArbol] => [id, { id, parentId, nombre: id }]
  const arbol = new Map([c("raiz", null), c("media", "raiz"), c("hoja", "media")])

  it("gana la ascendiente más cercana con valores", () => {
    expect(heredaDe("hoja", arbol, new Set(["raiz", "media"]))?.id).toBe("media")
    expect(heredaDe("hoja", arbol, new Set(["raiz"]))?.id).toBe("raiz")
  })
  it("no se hereda de sí misma y sin valores es null", () => {
    expect(heredaDe("hoja", arbol, new Set(["hoja"]))).toBeNull()
    expect(heredaDe("raiz", arbol, new Set())).toBeNull()
  })
  it("un ciclo en el árbol no cuelga", () => {
    expect(heredaDe("a", new Map([c("a", "b"), c("b", "a")]), new Set())).toBeNull()
  })
})
