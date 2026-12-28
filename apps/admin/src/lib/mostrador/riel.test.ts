import { describe, expect, it } from "vitest"
import { acomodar, cortes, fuentePara, lugarConCarga, lugarLibre, lugarPara, moverLuz, nombrePieza, piezasDe, potencia, problemasDeRiel, separar, tramosDe, type Armado, type ConfiguradorRiel, type LuzPuesta, type TipoLuz } from "./riel"

const tipo = (id: string, w: number, ancho: number, cuerpo: TipoLuz["cuerpo"] = "difuso"): TipoLuz =>
  ({ id, nombre: id, cuerpo, familia: id, valores: {}, w, ancho, medida: ancho, haz: 90 })
const TIPOS = [tipo("chica", 6, 0.12), tipo("grande", 16, 0.34), tipo("cuelga", 12, 0.12, "colgante-focal")]
const puesta = (t: string, tramo: number, en: number, id = `${t}-${tramo}-${en}`): LuzPuesta => ({ id, tipo: t, tramo, en, color: "negro", giro: 0, inclina: 0 })
const armado = (x: Partial<Armado> = {}): Armado =>
  ({ sistema: "slim", color: "negro", montaje: "aplicar", forma: "recta", a: 3, b: 2, control: "dimerizable", luces: [], ...x })

describe("cortes", () => {
  it.each([[1, [1]], [2, [2]], [4, [3, 1]], [5, [3, 2]], [6, [3, 3]]])("%i m", (m, r) => expect(cortes(m)).toEqual(r))
})

describe("tramos", () => {
  it("el rectángulo cierra", () => {
    const t = tramosDe({ forma: "cuadro", a: 3, b: 2 })
    expect(t).toHaveLength(4)
    const fin = t.map((x) => x.desde.map((v, i) => v + x.hacia[i] * x.largo))
    fin.forEach((p, i) => p.forEach((v, j) => expect(v).toBeCloseTo(t[(i + 1) % 4].desde[j])))
  })
  it("el que baja por la pared sigue desde el techo", () => {
    const [techo, pared] = tramosDe({ forma: "pared", a: 2, b: 1 })
    expect(techo.desde[2] + techo.hacia[2] * techo.largo).toBeCloseTo(pared.desde[2])
    expect(pared.donde).toBe("pared")
  })
})

describe("lugar para una luz", () => {
  const [tramo] = tramosDe({ forma: "recta", a: 1, b: 0 })
  it("queda donde se pide si entra", () => expect(lugarLibre(tramo, [], 0.2, 0.5)).toBe(0.5))
  it("no se sale del riel", () => expect(lugarLibre(tramo, [], 0.2, 5)).toBeCloseTo(0.84))
  it("se corre al costado de la que ya está", () => expect(lugarLibre(tramo, [{ en: 0.5, ancho: 0.2 }], 0.2, 0.55)).toBeCloseTo(0.72))
  it("sin lugar", () => expect(lugarLibre(tramo, [{ en: 0.5, ancho: 0.7 }], 0.3, 0.5)).toBeNull())
})

describe("acomodar", () => {
  it("al acortar el riel las luces vuelven a entrar sin encimarse", () => {
    const r = acomodar(armado({ a: 1, luces: [puesta("grande", 0, 2.5), puesta("grande", 0, 1.5)] }), TIPOS)
    expect(r.luces).toHaveLength(2)
    expect(Math.abs(r.luces[0].en - r.luces[1].en)).toBeGreaterThanOrEqual(0.36 - 1e-9)
  })
  it("las que no entran se van", () => {
    const luces = [0.2, 0.4, 0.6, 0.8].map((x) => puesta("grande", 0, x))
    expect(acomodar(armado({ a: 1, luces }), TIPOS).luces).toHaveLength(2)
  })
  it("una colgante no va en la pared", () => {
    const r = acomodar(armado({ forma: "pared", a: 2, b: 1, luces: [puesta("cuelga", 1, 0.5)] }), TIPOS)
    expect(r.luces[0].tramo).toBe(0)
  })
})

describe("fuente", () => {
  it.each([
    [40, "simple", 50], [41, "simple", 100], [30, "dimerizable", 100], [81, "smart", 200], [190, "simple", 200], [201, "simple", null],
  ] as const)("%i W, %s", (w, control, r) => expect(fuentePara(w, control)).toBe(r))
})

describe("lista de materiales", () => {
  it("Slim recto con unión", () => {
    const a = armado({ a: 5, luces: [puesta("grande", 0, 1), puesta("chica", 0, 2)] })
    expect(potencia(a, TIPOS)).toBe(22)
    expect(piezasDe(a, TIPOS)).toEqual({ "slim.negro.riel3": 1, "slim.negro.riel2": 1, "slim.negro.union": 1, "fuente.dimerizable.negro.100": 1 })
  })
  it("Bold en rectángulo, colgado: acople físico y extensor", () => {
    expect(piezasDe(armado({ sistema: "bold", montaje: "colgar", forma: "cuadro", a: 4, b: 2, control: "smart" }), TIPOS)).toEqual({
      "bold.negro.riel3": 2, "bold.negro.riel1": 2, "bold.negro.riel2": 2,
      "bold.negro.union": 2, "bold.negro.esquina": 4, "conductor.negro.recto": 2, "conductor.negro.ele": 3, "bold.colgar": 6,
    })
  })
  it("Slim que baja por la pared", () => {
    expect(piezasDe(armado({ forma: "pared", a: 2, b: 1 }), TIPOS)).toEqual({ "slim.negro.riel2": 1, "slim.negro.riel1": 1, "slim.negro.vertical": 1 })
  })
  it("pasado de potencia no propone fuente", () => {
    const luces = Array.from({ length: 13 }, (_, i) => puesta("grande", 0, i, `g${i}`))
    expect(Object.keys(piezasDe(armado({ luces }), TIPOS)).some((k) => k.startsWith("fuente"))).toBe(false)
  })
})

describe("separar en líneas", () => {
  const cargado = (reparto: [tramo: number, desde: number, cuantas: number][]) =>
    reparto.flatMap(([tramo, desde, n]) => Array.from({ length: n }, (_, i) => puesta("grande", tramo, desde + i * 0.36, `${tramo}-${desde}-${i}`)))
  it("hasta 200 W es una sola línea, con todas las uniones", () => {
    expect(separar(armado({ a: 6, luces: cargado([[0, 0.3, 8]]) }), TIPOS)).toEqual({ lineas: [128], unidas: { recta: 1, esquina: 0, vertical: 0 }, cortadas: { recta: 0, esquina: 0, vertical: 0 }, cortes: [] })
  })
  it("pasado eso corta en la unión recta: dos fuentes y sin el acople que conduce", () => {
    const a = armado({ a: 6, luces: cargado([[0, 0.3, 8], [0, 3.3, 7]]) })
    expect(separar(a, TIPOS)).toMatchObject({ lineas: [128, 112], cortes: [{ tramo: 0, en: 3 }] })
    expect(piezasDe(a, TIPOS)).toEqual({ "slim.negro.riel3": 2, "fuente.dimerizable.negro.200": 2 })
  })
  it("en Bold queda la unión que sujeta y sale la conexión eléctrica", () => {
    const p = piezasDe(armado({ sistema: "bold", a: 6, luces: cargado([[0, 0.3, 8], [0, 3.3, 7]]) }), TIPOS)
    expect(p["bold.negro.union"]).toBe(1)
    expect(p["conductor.negro.recto"]).toBeUndefined()
  })
  it("un rectángulo se corta en dos lugares, y en las uniones rectas si alcanza", () => {
    const s = separar(armado({ forma: "cuadro", a: 4, b: 2, luces: cargado([[0, 0.3, 7], [2, 0.3, 7]]) }), TIPOS)!
    expect(s.lineas).toEqual([112, 112])
    expect(s.cortadas).toEqual({ recta: 2, esquina: 0, vertical: 0 })
    expect(s.unidas).toEqual({ recta: 0, esquina: 4, vertical: 0 })
  })
  it("no pierde vatios, cualquiera sea la forma", () => {
    for (const forma of ["recta", "ele", "cuadro", "pared"] as const) {
      const a = armado({ forma, a: 6, luces: cargado([[0, 0.3, 8], [0, 3.3, 7]]) })
      expect(separar(a, TIPOS)!.lineas.reduce((x, y) => x + y, 0)).toBe(potencia(a, TIPOS))
    }
  })
  it("una luz más va al riel que tiene resto; si no queda ninguno, avisa", () => {
    const pesada = { ...tipo("pesada", 60, 0.12), haz: 90 }
    const tipos = [...TIPOS, pesada]
    const llena = (id: string, en: number): LuzPuesta => ({ ...puesta("chica", 0, en, id), tipo: "pesada" })
    const a = armado({ a: 6, luces: [llena("a", 0.5), llena("b", 1), llena("c", 1.5)] })
    const l = lugarConCarga(a, tipos, pesada, { tramo: 0, en: 1.2 })
    expect(l).toMatchObject({ tramo: 0 })
    expect((l as { en: number }).en).toBeGreaterThan(3)
    expect(lugarConCarga({ ...a, a: 3 }, tipos, pesada)).toBe("carga")
  })
  it("más de 200 W sobre un mismo riel no tiene arreglo", () => {
    expect(separar(armado({ luces: Array.from({ length: 13 }, (_, i) => puesta("grande", 0, i * 0.2, `g${i}`)) }), TIPOS)).toBeNull()
  })
})

describe("poner y mover luces", () => {
  it("la primera va al medio y la siguiente al lado", () => {
    const a = armado({ a: 2 })
    expect(lugarPara(a, TIPOS, TIPOS[0])).toEqual({ tramo: 0, en: 1 })
    const b = { ...a, luces: [puesta("chica", 0, 1, "x")] }
    expect(Math.abs(lugarPara(b, TIPOS, TIPOS[0], { tramo: 0, en: 1 })!.en - 1)).toBeCloseTo(0.14)
  })
  it("si un tramo está lleno pasa al otro; una colgante nunca va a la pared", () => {
    const a = armado({ forma: "pared", a: 1, b: 1, luces: [puesta("grande", 0, 0.3), puesta("grande", 0, 0.7)] })
    expect(lugarPara(a, TIPOS, TIPOS[1])?.tramo).toBe(1)
    expect(lugarPara(a, TIPOS, { ...TIPOS[2], ancho: 0.34 })).toBeNull()
  })
  it("arrastrar no encima ni se sale", () => {
    const a = armado({ a: 2, luces: [puesta("grande", 0, 0.5, "x"), puesta("grande", 0, 1.5, "y")] })
    const r = moverLuz(a, TIPOS, "x", 0, 1.45).luces[0].en
    expect(Math.abs(r - 1.5)).toBeGreaterThanOrEqual(0.36 - 1e-6)
    expect(moverLuz(a, TIPOS, "x", 0, 0.5)).toBe(a)
  })
})

describe("nombres de las piezas", () => {
  it.each([
    ["slim.negro.riel3", "Riel de 3 m Slim, negro"], ["conductor.blanco.ele", "Conexión eléctrica de esquina, blanco"],
    ["bold.colgar", "Kit para colgar"], ["bold.negro.esquina", "Esquina Bold, negro"], ["fuente.dimerizable.negro.100", "Fuente dimerizable de 100 W, negro"],
  ])("%s", (clave, nombre) => expect(nombrePieza(clave)).toBe(nombre))
})

describe("problemasDeRiel", () => {
  const tipo: TipoLuz = { id: "t", nombre: "7 W", cuerpo: "spot", familia: "spot", valores: {}, w: 7, ancho: 0.12, medida: 0.03, haz: 24 }
  const piezas = Object.fromEntries(
    ["slim.negro.riel1", "slim.negro.riel2", "slim.negro.riel3", "slim.negro.union", "fuente.simple.negro.50", "fuente.dimerizable.negro.100"].map((k) => [k, "1"]),
  )
  const conf: ConfiguradorRiel = {
    titulo: "Armar", sistemas: [{ id: "slim", nombre: "Slim", texto: "", colores: ["negro"], formas: ["recta"] }], luces: [tipo], piezas,
    ejemplos: [{ id: "e", nombre: "E", ambiente: "living", armado: { sistema: "slim", color: "negro", montaje: "aplicar", forma: "recta", a: 2, b: 0, control: "simple", luces: [{ tipo: "t", tramo: 0, en: 1, color: "negro", giro: 0, inclina: 0 }] } }],
  }
  it("acepta un armador completo", () => {
    expect(problemasDeRiel(conf, new Set(["spot"]))).toEqual([])
  })
  it("avisa la pieza, la familia y la luz que faltan", () => {
    const sinUnion = Object.fromEntries(Object.entries(piezas).filter(([k]) => k !== "slim.negro.union"))
    const p = problemasDeRiel({ ...conf, piezas: sinUnion, luces: [{ ...tipo, id: "otra" }] }, new Set()).join("\n")
    expect(p).toContain("slim.negro.union")
    expect(p).toContain("que no existe")
    expect(p).toContain("usa la luz «t»")
  })
})
