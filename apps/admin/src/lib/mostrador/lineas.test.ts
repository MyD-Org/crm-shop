import { describe, expect, it } from "vitest"
import { circulo, conMedios, esSlug, fotosDe, problemasDeLinea, productosDeLinea, soloVendibles, varianteMasCercana, type Familia, type Linea, conProductos, resolverProducto } from "./lineas"

const m = (src: string) => ({ src, w: 100, h: 50 })
const spot: Familia = {
  id: "spot", nombre: "Spot", corto: "", texto: "", grupos: ["interior"], datos: [],
  fotos: [m("general.webp"), { ...m("negro.webp"), de: { color: "negro" } }],
  opciones: [
    { id: "color", nombre: "Color", valores: [{ id: "negro", nombre: "Negro" }, { id: "blanco", nombre: "Blanco" }] },
    { id: "w", nombre: "Potencia", valores: [{ id: "5", nombre: "5 W" }, { id: "7", nombre: "7 W" }] },
  ],
  variantes: [
    { producto: "1", valores: { color: "negro", w: "5" } },
    { producto: "2", valores: { color: "negro", w: "7" } },
    { producto: "3", valores: { color: "blanco", w: "5" } },
  ],
}
const linea = (x: Partial<Linea> = {}): Linea => ({
  slug: "prueba", nombre: "Prueba", marca: "Marca", rotuloEscenas: "Obras",
  portada: { titulo: "Título", texto: "", foto: m("p.webp"), foco: [0.5, 0.5] },
  escenas: [{
    id: "casa", nombre: "Casa", texto: "", alt: "Una casa", foto: m("c.webp"), noche: m("n.webp"), mascaras: [m("k.webp")], foco: [0.5, 0.5],
    luces: [{ id: "muro", nombre: "Muro" }], puntos: [{ x: 0.5, y: 0.5, familia: "spot", luz: "muro" }],
  }],
  grupos: [{ id: "interior", nombre: "Interior", escena: "casa" }], familias: [spot], ...x,
})

describe("problemasDeLinea", () => {
  it("un contenido completo se puede guardar", () => expect(problemasDeLinea(linea())).toEqual([]))
  it("una línea sin luces, como la de herramientas, también", () => {
    const [e] = linea().escenas
    expect(problemasDeLinea(linea({ escenas: [{ ...e, luces: [], noche: undefined, mascaras: undefined }] }))).toEqual([])
  })
  it("avisa lo que rompería la pantalla", () => {
    const [e] = linea().escenas
    const p = problemasDeLinea(linea({
      slug: "Con Espacios",
      escenas: [{ ...e, mascaras: [], puntos: [{ x: 2, y: 0, familia: "no-existe" }] }],
      familias: [{ ...spot, grupos: ["otro"], variantes: [{ producto: "9", valores: { color: "rojo", w: "5" } }] }],
    })).join("\n")
    for (const x of ["slug", "máscaras", "no-existe", "fuera de la foto", "«otro»", "«color»"]) expect(p).toContain(x)
  })
  it.each([null, [], "texto", {}])("no se cae con %j", (x) => expect(problemasDeLinea(x).length).toBeGreaterThan(0))
})

describe("soloVendibles", () => {
  it("quita variantes, valores y puntos de lo que ya no se vende", () => {
    const l = soloVendibles(linea(), new Set(["3"]))
    expect(l.familias[0].variantes).toHaveLength(1)
    expect(l.familias[0].opciones.map((o) => o.valores.map((v) => v.id))).toEqual([["blanco"], ["5"]])
    const nada = soloVendibles(linea(), new Set())
    expect([nada.familias, nada.grupos, nada.escenas[0].puntos]).toEqual([[], [], []])
  })
})

describe("variantes y fotos", () => {
  it("la exacta, y si no existe la más parecida que respeta lo recién elegido", () => {
    expect(varianteMasCercana(spot, { color: "negro", w: "7" })?.producto).toBe("2")
    expect(varianteMasCercana(spot, { color: "blanco", w: "7" }, "color")?.producto).toBe("3")
    expect(varianteMasCercana(spot, { color: "blanco", w: "7" }, "w")?.producto).toBe("2")
  })
  it("las fotos del color elegido van primero", () => {
    expect(fotosDe(spot, { color: "negro" }).map((f) => f.src)).toEqual(["negro.webp", "general.webp"])
    expect(fotosDe(spot, { color: "blanco" }).map((f) => f.src)).toEqual(["general.webp"])
  })
})

it("conMedios recorre todo", () => {
  const vistos: string[] = []
  conMedios(linea({ logo: m("l.png") }), (s) => { vistos.push(s); return s })
  expect(vistos.sort()).toEqual(["c.webp", "general.webp", "k.webp", "l.png", "n.webp", "negro.webp", "p.webp"])
})
it("productos sin repetir", () => expect(productosDeLinea(linea())).toEqual(["1", "2", "3"]))
it("círculo iluminado", () => expect(circulo(90, 2)).toBeCloseTo(4))
it.each([["led-premium", true], ["Led", false], ["../x", false], ["a--b", false]])("slug %s", (s, r) => expect(esSlug(s)).toBe(r))

describe("productos por código", () => {
  const vigentes = [
    { id: "10", codigo: "OPT", variante: "frio" }, { id: "11", codigo: "OPT", variante: "calido" },
    { id: "12", codigo: "SOLO", variante: null }, { id: "13", codigo: "DOS", variante: null }, { id: "14", codigo: "DOS", variante: null },
  ]
  it.each([["codigo:OPT#calido", "11"], ["codigo:SOLO", "12"], ["12", "12"], ["99", null], ["codigo:OPT", null], ["codigo:DOS", null], ["codigo:NO", null]])(
    "%s → %s", (p, id) => expect(resolverProducto(p, vigentes)).toBe(id),
  )
  it("conProductos cambia todas las variantes", () => {
    expect(productosDeLinea(conProductos(linea(), (p) => `x${p}`))).toEqual(["x1", "x2", "x3"])
  })
})
