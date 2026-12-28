import { describe, expect, it } from "vitest"
import { acortar, adentro, aristas, dudosa, enPlano, enTopes, huella, lugarInicial, marcasIniciales, proyectar, queHay, resolver, trazo, tramosEnFoto, type Camara, type Marcas, type P2, type P3, type Tamano } from "./foto"

const apaisada: Tamano = { w: 1600, h: 900 }
const parada: Tamano = { w: 1200, h: 1600 }
const camara = (c: Partial<Camara> = {}): Camara => ({ f: 0.72, pos: [1.2, 1.55, 5], giro: [-0.2, -0.06, 0.01], ancho: 3.6, alto: 2.6, error: 0, ...c })
/** Las marcas que haría alguien sin equivocarse. */
const marcasDe = (c: Camara, t: Tamano): Marcas => {
  const ver = (x: number, y: number, z: number) => proyectar(c, [x, y, z], t)
  return { techoIzq: ver(0, c.alto, 0), techoDer: ver(c.ancho, c.alto, 0), pisoDer: ver(c.ancho, 0, 0), pisoIzq: ver(0, 0, 0), bordeIzq: ver(0, c.alto, 1.5), bordeDer: ver(c.ancho, c.alto, 1.5) }
}

describe("la cámara de la foto", () => {
  it.each([
    ["de costado", camara(), apaisada], ["desde el otro lado", camara({ giro: [0.35, -0.1, 0], pos: [3, 1.7, 5.5], ancho: 4.5 }), apaisada],
    ["casi de frente", camara({ giro: [0.05, 0, 0], pos: [1.9, 1.5, 6] }), apaisada], ["parada", camara({ pos: [1.5, 1.6, 6] }), parada],
    ["gran angular", camara({ f: 0.55, pos: [0.6, 1.7, 6.2], giro: [-0.4, -0.08, 0.01] }), apaisada],
  ])("se despeja de las marcas: %s", (_, c, t) => {
    const r = resolver(marcasDe(c, t), t, c.alto)
    expect(r.error).toBeLessThan(2)
    expect(Math.abs(r.ancho - c.ancho)).toBeLessThan(0.25)
    expect(dudosa(r)).toBe(false)
  })
  it("con una altura mayor todo crece en proporción", () => {
    const m = marcasDe(camara(), apaisada)
    expect(resolver(m, apaisada, 5.2).ancho / resolver(m, apaisada, 2.6).ancho).toBeCloseTo(2, 1)
  })
  it("un pulso flojo no la descoloca", () => {
    const m = marcasDe(camara(), apaisada)
    const corrida = { ...m, techoIzq: [m.techoIzq[0] + 5, m.techoIzq[1] - 4] as P2 }
    expect(Math.abs(resolver(corrida, apaisada, 2.6).ancho - 3.6)).toBeLessThan(0.5)
  })
  it("avisa cuando lo marcado no es un ambiente", () => {
    const m = marcasIniciales(apaisada)
    expect(dudosa(resolver({ ...m, techoIzq: m.pisoDer, pisoDer: m.techoIzq }, apaisada, 2.6))).toBe(true)
  })
  it("las marcas de arranque ya son un ambiente posible", () => {
    for (const t of [apaisada, parada]) expect(dudosa(resolver(marcasIniciales(t), t, 2.6))).toBe(false)
  })
  it("ida y vuelta: un punto del piso se ve donde está", () => {
    const [c, p] = [camara(), [1, 0, 2] as P3]
    enPlano(c, proyectar(c, p, apaisada), apaisada, 1, 0)!.forEach((x, i) => expect(x).toBeCloseTo(p[i], 6))
  })
  it("las aristas salen de las esquinas marcadas", () => {
    const c = camara()
    expect(aristas(c, apaisada)[0]).toEqual([marcasDe(c, apaisada).techoIzq, marcasDe(c, apaisada).techoDer])
  })
})

describe("qué hay en un punto de la foto", () => {
  const c = camara()
  const ver = (p: P3) => proyectar(c, p, apaisada)
  it.each([["la pared del fondo", [1.5, 1.2, 0]], ["la pared derecha", [3.6, 1, 1.5]], ["el piso", [2, 0, 1.5]], ["el techo", [2, 2.6, 1.5]]] as [string, P3][])("%s", (_, p) => {
    queHay(c, ver(p), apaisada, [])!.forEach((x, i) => expect(x).toBeCloseTo(p[i], 5))
  })
  it("sobre un mueble, su altura y no el piso", () => {
    const [x, y] = ver([1.8, 0.45, 2])
    const m = { id: "m", alto: 0.45, oscuro: 0, borde: [[x - 50, y - 50], [x + 50, y - 50], [x + 50, y + 50], [x - 50, y + 50]] as P2[] }
    expect(queHay(c, [x, y], apaisada, [m])![1]).toBe(0.45)
    expect(adentro([x + 60, y], m.borde)).toBe(false)
  })
  it("un toque no es un mueble; un trazo cerrado sí, con menos puntos", () => {
    expect(trazo([[10, 10], [11, 11], [12, 10]], apaisada)).toBeNull()
    const vuelta = Array.from({ length: 400 }, (_, i): P2 => [500 + 120 * Math.cos((i / 400) * 6.283), 500 + 120 * Math.sin((i / 400) * 6.283)])
    expect(trazo(vuelta, apaisada)!.length).toBeLessThan(100)
  })
})

describe("el riel en la foto", () => {
  const c = camara()
  const puntas = (t: ReturnType<typeof tramosEnFoto>) => t.flatMap((x) => [x.desde, x.desde.map((v, i) => v + x.hacia[i] * x.largo)])
  it.each([[{ forma: "recta", a: 3, b: 0 }, false], [{ forma: "ele", a: 2, b: 2 }, false], [{ forma: "ele", a: 2, b: 1 }, true], [{ forma: "cuadro", a: 3, b: 2 }, true]] as const)("queda centrado donde se lo pone %#", (a, girado) => {
    const p = puntas(tramosEnFoto(a, c, { x: 1.8, z: 2, girado }))
    const red = (x: number) => +x.toFixed(6)
    const rango = (i: number) => [red(Math.min(...p.map((q) => q[i]))), red(Math.max(...p.map((q) => q[i])))]
    const h = huella(a, girado)
    expect(rango(0)).toEqual([red(1.8 - h.ancho / 2), red(1.8 + h.ancho / 2)])
    expect(rango(2)).toEqual([red(2 - h.fondo / 2), red(2 + h.fondo / 2)])
    expect(p.every((q) => q[1] === 2.6)).toBe(true)
  })
  it("el de techo y pared baja por el fondo", () => {
    const [techo, pared] = tramosEnFoto({ forma: "pared", a: 2, b: 1 }, c, { x: 1, z: 9, girado: false })
    expect([techo.desde, pared.desde, pared.normal]).toEqual([[1, 2.6, 2], [1, 2.6, 0], [0, 0, 1]])
  })
  it("no se sale por los costados ni por el fondo", () => {
    const l = enTopes({ x: 0, z: 0, girado: false }, { forma: "cuadro", a: 3, b: 2 }, c)
    expect([l.x, l.z]).toEqual([1.55, 1.05])
    expect(lugarInicial({ forma: "recta", a: 3, b: 0 }, c).x).toBe(1.8)
  })
  it("si es más ancho que el ambiente propone largos que entran", () => {
    expect(acortar({ forma: "cuadro", a: 5, b: 2 }, c, false)).toEqual({ a: 3, b: 2 })
    expect(acortar({ forma: "cuadro", a: 5, b: 4 }, c, true)).toEqual({ a: 5, b: 3 })
    expect(acortar({ forma: "recta", a: 3, b: 0 }, c, false)).toBeNull()
    expect(acortar({ forma: "recta", a: 6, b: 0 }, c, true)).toBeNull()
  })
})
