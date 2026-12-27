import { describe, expect, it } from "vitest"
import {
  alternar, CARACTERISTICAS, cuantosFiltros, escribirFiltros, importe, leerFiltros, nombreCategoria, opcionesVisibles, ordenarOpciones, rotuloOpcion, SIN_CATEGORIA, SIN_FILTROS, type FiltrosCatalogo,
} from "./catalogo"

const CAT = "11111111-1111-4111-8111-111111111111"

describe("filtros en la dirección", () => {
  it("van y vuelven iguales", () => {
    const f: FiltrosCatalogo = {
      q: "farol negro", categoria: CAT, exterior: true, conStock: true, desde: 1000, hasta: 150000, orden: "-precio",
      grupos: { ...SIN_FILTROS.grupos, montaje: ["colgante", "aplicar"], tono: ["calido"], caracteristica: ["solar"], marca: ["Marca & Hijos, S.A."] },
    }
    expect(leerFiltros(new URLSearchParams(escribirFiltros(f).toString()))).toEqual(f)
    expect(cuantosFiltros(f)).toBe(8)
    expect(leerFiltros(new URLSearchParams({ cat: SIN_CATEGORIA })).categoria).toBe(SIN_CATEGORIA)
  })
  it("sin filtros no escribe nada", () => {
    expect(escribirFiltros(SIN_FILTROS).toString()).toBe("")
    expect(leerFiltros(new URLSearchParams())).toEqual(SIN_FILTROS)
  })
  it("ignora lo que no entiende", () => {
    const p = new URLSearchParams([["cat", "' OR 1=1"], ["exterior", "si"], ["color", ""], ["color", "x".repeat(200)], ["color", "rojo"], ["color", "rojo"], ["otro", "1"], ["orden", "costo"], ["hastaPrecio", "-"]])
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
    expect(opcionesVisibles("montaje", una, [], 10)).toEqual([])
    expect(opcionesVisibles("montaje", una, ["riel"], 10)).toEqual(una)
  })
  it("un dato que casi ningún producto tiene no se ofrece; una característica, siempre", () => {
    const pocas = [{ valor: "12", n: 2 }, { valor: "220", n: 1 }]
    expect(opcionesVisibles("tension", pocas, [], 100)).toEqual([])
    expect(opcionesVisibles("tension", pocas, [], 40)).toEqual(pocas)
    expect(opcionesVisibles("caracteristica", [{ valor: "solar", n: 1 }], [], 5000)).toHaveLength(1)
  })
  it("la elegida que quedó sin productos sigue a la vista, en 0", () => {
    expect(opcionesVisibles("color", [{ valor: "negro", n: 2 }], ["rojo"], 2)).toEqual([{ valor: "negro", n: 2 }, { valor: "rojo", n: 0 }])
  })
  it("los números van de menor a mayor y los tramos en su orden", () => {
    const valores = (g: "corriente" | "potencia", vs: string[]) => ordenarOpciones(g, vs.map((valor) => ({ valor, n: 1 }))).map((o) => o.valor)
    expect(valores("corriente", ["100", "6", "2.5", "20"])).toEqual(["2.5", "6", "20", "100"])
    expect(valores("potencia", ["mas", "100", "5"])).toEqual(["5", "100", "mas"])
  })
})

describe("características por el nombre", () => {
  const de = (nombre: string) => CARACTERISTICAS.filter((c) => new RegExp(c.patron).test(nombre)).map((c) => c.id)
  it.each([
    ["estaca solar 2w rgb", ["solar"]],
    ["estaca solaris 3000k", []],
    ["artefacto solar de pared con sensor de movimiento", ["solar", "sensor"]],
    ["cable para sensores y actuadores", []],
    ["riel magnetico negro", ["magnetico"]],
    ["int. termomagnetico 20a", []],
    ["cerradura electromagnetica", []],
    ["velador tactil recargable usb dimerizable", ["dimerizable", "recargable", "tactil", "usb"]],
    ["cargador de baterias", []],
    ["tecla smart wi-fi", ["smart"]],
    ["cabezal regulable gu10", []],
  ])("%s", (nombre, esperadas) => expect(de(nombre)).toEqual(esperadas))
})

it("los importes se leen como se escriben", () => {
  expect(["150.000", "$ 150000", "1.500,50", "", "abc", "0"].map(importe)).toEqual([150000, 150000, 1500, null, null, null])
})

describe("rótulos", () => {
  it("los valores guardados se leen bien", () => {
    expect(rotuloOpcion("montaje", "embutir")).toBe("Para embutir")
    expect(rotuloOpcion("tono", "calido")).toBe("Cálida")
    expect(rotuloOpcion("color", "marron")).toBe("Marrón")
    expect(rotuloOpcion("color", "negro")).toBe("Negro")
    expect(rotuloOpcion("corriente", "2.5")).toBe("2,5 A")
    expect(rotuloOpcion("ip", "0")).toBe("IP00")
    expect(rotuloOpcion("zocalo", "gu10")).toBe("GU10")
    expect(rotuloOpcion("potencia", "20")).toBe("11 a 20 W")
    expect(rotuloOpcion("marca", "de la Marca")).toBe("de la Marca")
  })
  it("las categorías en mayúsculas se emparejan", () => {
    expect(nombreCategoria("VENTILADORES Y EXTRACTORES")).toBe("Ventiladores y extractores")
    expect(nombreCategoria("Neones y tiras de LED")).toBe("Neones y tiras de LED")
  })
})
