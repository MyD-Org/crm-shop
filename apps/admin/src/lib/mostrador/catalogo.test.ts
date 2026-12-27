import { describe, expect, it } from "vitest"
import {
  accesosPorUso, alternar, cuantosFiltros, escribirFiltros, leerFiltros, nombreCategoria, opcionesVisibles, rotuloOpcion, SIN_FILTROS,
} from "./catalogo"

const CAT = "11111111-1111-4111-8111-111111111111"

describe("filtros en la dirección", () => {
  it("van y vuelven iguales", () => {
    const f = {
      q: "farol negro", categoria: CAT, exterior: true, conStock: true,
      grupos: { montaje: ["colgante", "aplicar"], tono: ["calido"], color: [], marca: ["Marca & Hijos, S.A."] },
    }
    expect(leerFiltros(new URLSearchParams(escribirFiltros(f).toString()))).toEqual(f)
    expect(cuantosFiltros(f)).toBe(6)
  })
  it("sin filtros no escribe nada", () => {
    expect(escribirFiltros(SIN_FILTROS).toString()).toBe("")
    expect(leerFiltros(new URLSearchParams())).toEqual(SIN_FILTROS)
  })
  it("ignora lo que no entiende", () => {
    const p = new URLSearchParams([["cat", "' OR 1=1"], ["exterior", "si"], ["color", ""], ["color", "x".repeat(200)], ["color", "rojo"], ["color", "rojo"], ["otro", "1"]])
    expect(leerFiltros(p)).toEqual({ ...SIN_FILTROS, grupos: { ...SIN_FILTROS.grupos, color: ["rojo"] } })
  })
  it("alternar agrega y saca sin tocar el original", () => {
    const con = alternar(SIN_FILTROS, "tono", "frio")
    expect(con.grupos.tono).toEqual(["frio"])
    expect(alternar(con, "tono", "frio")).toEqual(SIN_FILTROS)
    expect(SIN_FILTROS.grupos.tono).toEqual([])
  })
})

describe("opcionesVisibles", () => {
  it("una sola opción no filtra nada, salvo que esté elegida", () => {
    const una = [{ valor: "riel", n: 4 }]
    expect(opcionesVisibles(una, [])).toEqual([])
    expect(opcionesVisibles(una, ["riel"])).toEqual(una)
  })
  it("la elegida que quedó sin productos sigue a la vista, en 0", () => {
    expect(opcionesVisibles([{ valor: "negro", n: 2 }], ["rojo"])).toEqual([{ valor: "negro", n: 2 }, { valor: "rojo", n: 0 }])
  })
})

describe("rótulos", () => {
  it("los valores guardados se leen bien", () => {
    expect(rotuloOpcion("montaje", "embutir")).toBe("Para embutir")
    expect(rotuloOpcion("tono", "calido")).toBe("Cálida")
    expect(rotuloOpcion("color", "marron")).toBe("Marrón")
    expect(rotuloOpcion("color", "negro")).toBe("Negro")
    expect(rotuloOpcion("marca", "de la Marca")).toBe("de la Marca")
  })
  it("las categorías en mayúsculas se emparejan", () => {
    expect(nombreCategoria("VENTILADORES Y EXTRACTORES")).toBe("Ventiladores y extractores")
    expect(nombreCategoria("Neones y tiras de LED")).toBe("Neones y tiras de LED")
  })
})

describe("accesosPorUso", () => {
  const principal = (nombre: string) => ({ id: CAT, nombre, n: 1, hijas: [] })
  it("salen de Iluminación, con o sin tilde", () => {
    const [colgantes, exterior] = accesosPorUso({ principales: [principal("Iluminación")] })
    expect(colgantes.filtros).toMatchObject({ categoria: CAT, grupos: { montaje: ["colgante"] } })
    expect(exterior.filtros).toMatchObject({ categoria: CAT, exterior: true })
    expect(accesosPorUso({ principales: [principal("Iluminacion")] })).toHaveLength(5)
  })
  it("sin esa categoría no hay accesos", () => {
    expect(accesosPorUso({ principales: [principal("Herramientas")] })).toEqual([])
  })
})
