// La foto del cliente como ambiente (puro): con las cuatro esquinas del fondo, un punto en cada borde del
// techo y la altura, se despeja desde dónde se sacó, con qué lente y cuánto mide el ambiente. Con eso el riel
// y la luz caen donde corresponde. Medidas en metros: x hacia la derecha, y hacia arriba, z hacia quien saca
// la foto; la esquina de abajo a la izquierda del fondo es el cero. Los puntos de la foto van en píxeles.

import { LARGO_B, tramosDe, type Armado, type Tramo } from "./riel"

export type P2 = [number, number]
export type P3 = [number, number, number]
export interface Tamano { w: number; h: number }

export const MARCAS = ["techoIzq", "techoDer", "pisoDer", "pisoIzq", "bordeIzq", "bordeDer"] as const
export type Marca = (typeof MARCAS)[number]
export type Marcas = Record<Marca, P2>
export const NOMBRE_MARCA: Record<Marca, string> = {
  techoIzq: "Esquina del techo, izquierda", techoDer: "Esquina del techo, derecha",
  pisoDer: "Esquina del piso, derecha", pisoIzq: "Esquina del piso, izquierda",
  bordeIzq: "Borde del techo, a la izquierda", bordeDer: "Borde del techo, a la derecha",
}
/** Los bordes se marcan en cualquier lugar de la unión entre el techo y la pared del costado. */
export const marcasIniciales = ({ w, h }: Tamano): Marcas => ({
  techoIzq: [w * 0.25, h * 0.25], techoDer: [w * 0.75, h * 0.25], pisoDer: [w * 0.75, h * 0.72], pisoIzq: [w * 0.25, h * 0.72],
  bordeIzq: [w * 0.06, h * 0.05], bordeDer: [w * 0.94, h * 0.05],
})
/** Cuánto se puede sacar un punto afuera de la foto: una esquina que quedó cortada también se marca. */
export const MARGEN = 0.25

export const TECHO = { min: 2, max: 5, usual: 2.6 }

export interface Camara {
  /** Distancia focal, en lados largos de la foto. */
  f: number
  pos: P3
  /** Giro a los costados, inclinación y ladeo, en radianes. */
  giro: P3
  ancho: number
  alto: number
  /** Cuánto se apartan las esquinas marcadas de las calculadas, en milésimos del lado largo. */
  error: number
}

const largo = ({ w, h }: Tamano) => Math.max(w, h)

/** Hacia dónde queda la derecha, el arriba y el atrás de la cámara. */
export function ejes([a, b, c]: P3): [P3, P3, P3] {
  const [sa, ca, sb, cb, sc, cc] = [Math.sin(a), Math.cos(a), Math.sin(b), Math.cos(b), Math.sin(c), Math.cos(c)]
  return [[ca * cc + sa * sb * sc, cb * sc, -sa * cc + ca * sb * sc], [-ca * sc + sa * sb * cc, cb * cc, sa * sc + ca * sb * cc], [sa * cb, -sb, ca * cb]]
}

/** Dónde se ve en la foto un punto del ambiente. */
export function proyectar(c: Pick<Camara, "f" | "pos" | "giro">, p: P3, t: Tamano): P2 {
  const d = p.map((x, i) => x - c.pos[i])
  const [x, y, z] = ejes(c.giro).map((e) => e[0] * d[0] + e[1] * d[1] + e[2] * d[2])
  const [f, atras] = [c.f * largo(t), Math.min(-0.05, z)]
  return [t.w / 2 - (f * x) / atras, t.h / 2 + (f * y) / atras]
}

/** Hacia dónde mira ese punto de la foto. */
function rumbo(c: Camara, p: P2, t: Tamano): P3 {
  const [der, arr, atr] = ejes(c.giro)
  const [x, y] = [(p[0] - t.w / 2) / (c.f * largo(t)), (t.h / 2 - p[1]) / (c.f * largo(t))]
  return [0, 1, 2].map((i) => der[i] * x + arr[i] * y - atr[i]) as P3
}

/** Dónde ese punto de la foto toca un plano perpendicular a un eje; null si queda detrás de la cámara. */
export function enPlano(c: Camara, p: P2, t: Tamano, eje: 0 | 1 | 2, valor: number): P3 | null {
  const d = rumbo(c, p, t)
  const k = (valor - c.pos[eje]) / d[eje]
  return k > 0 && k < 100 ? (d.map((x, i) => (i === eje ? valor : c.pos[i] + x * k)) as P3) : null
}

const aLinea = (p: P2, a: P2, b: P2) => {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
  return ((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / (Math.hypot(dx, dy) || 1)
}

// Arranques distintos, porque de uno solo a veces no se llega: de frente, desde cada costado y de lejos.
const ARRANQUES = [[0.6, 2, 1.5, 5, 0, 0, 0, 4], [0.75, 2, 1.5, 6, 0.4, 0, 0, 4], [0.75, 2, 1.5, 6, -0.4, 0, 0, 4], [1, 3, 1.5, 8, 0, 0, 0, 5]]
/** El lente de casi cualquier celular; sólo desempata cuando las marcas no alcanzan para saberlo. */
const LENTE = 0.72

/** Despeja la cámara y el ancho del ambiente por mínimos cuadrados (Levenberg-Marquardt). */
export function resolver(m: Marcas, t: Tamano, alto: number): Camara {
  const s = 1000 / largo(t)
  const camara = (v: number[]): Camara => ({ f: v[0], pos: [v[1], v[2], v[3]], giro: [v[4], v[5], v[6]], ancho: v[7], alto, error: 0 })
  const resta = (v: number[]) => {
    const c = camara(v)
    const ver = (x: number, y: number, z: number) => proyectar(c, [x, y, z], t)
    const par = (a: P2, b: P2) => [(a[0] - b[0]) * s, (a[1] - b[1]) * s]
    const [ti, td] = [ver(0, alto, 0), ver(c.ancho, alto, 0)]
    return [
      ...par(ti, m.techoIzq), ...par(td, m.techoDer), ...par(ver(c.ancho, 0, 0), m.pisoDer), ...par(ver(0, 0, 0), m.pisoIzq),
      aLinea(m.bordeIzq, ti, ver(0, alto, 1)) * s, aLinea(m.bordeDer, td, ver(c.ancho, alto, 1)) * s, (v[0] - LENTE) * 6,
    ]
  }
  const total = (r: number[]) => r.reduce((a, x) => a + x * x, 0)
  let mejor = { v: ARRANQUES[0], e: Infinity }
  for (const inicio of ARRANQUES) {
    let v = inicio
    let r = resta(v)
    let e = total(r)
    let freno = 1
    for (let vuelta = 0; vuelta < 200 && freno < 1e9; vuelta++) {
      const J = v.map((x, i) => {
        const d = 1e-5 * Math.max(1, Math.abs(x))
        return resta(v.map((y, j) => (j === i ? y + d : y))).map((y, j) => (y - r[j]) / d)
      })
      const A = v.map((_, i) => [...v.map((__, j) => J[i].reduce((a, x, k) => a + x * J[j][k], 0) * (i === j ? 1 + freno : 1)), -J[i].reduce((a, x, k) => a + x * r[k], 0)])
      const paso = despejar(A)
      const otro = v.map((x, i) => x + paso[i])
      const rOtro = resta(otro)
      const eOtro = total(rOtro)
      if (!(eOtro < e) || otro[0] < 0.25 || otro[0] > 3 || otro[3] < 0.3 || otro[7] < 0.5) { freno *= 4; continue }
      const llego = e - eOtro < 1e-9
      ;[v, r, e, freno] = [otro, rOtro, eOtro, Math.max(1e-7, freno / 3)]
      if (llego) break
    }
    if (e < mejor.e) mejor = { v, e }
  }
  return { ...camara(mejor.v), error: Math.sqrt(mejor.e / 10) }
}

/** Gauss-Jordan con pivote sobre la matriz ampliada. */
function despejar(A: number[][]): number[] {
  const n = A.length
  for (let i = 0; i < n; i++) {
    let p = i
    for (let j = i + 1; j < n; j++) if (Math.abs(A[j][i]) > Math.abs(A[p][i])) p = j
    ;[A[i], A[p]] = [A[p], A[i]]
    for (let j = 0; j < n; j++) {
      if (j === i) continue
      const q = A[j][i] / (A[i][i] || 1e-12)
      for (let k = i; k <= n; k++) A[j][k] -= q * A[i][k]
    }
  }
  return A.map((f, i) => f[n] / (f[i] || 1e-12))
}

/** Si lo marcado no puede ser un ambiente visto en perspectiva. */
export const dudosa = (c: Camara) => c.error > 9 || c.ancho > 14 || c.ancho < 1.2

/** Las aristas del ambiente, como se ven en la foto. */
export function aristas(c: Camara, t: Tamano): [P2, P2][] {
  const [w, h] = [c.ancho, c.alto]
  const cerca = Math.max(0.2, c.pos[2] - 0.6)
  const pares: [P3, P3][] = [
    [[0, h, 0], [w, h, 0]], [[0, 0, 0], [w, 0, 0]], [[0, 0, 0], [0, h, 0]], [[w, 0, 0], [w, h, 0]],
    [[0, h, 0], [0, h, cerca]], [[w, h, 0], [w, h, cerca]], [[0, 0, 0], [0, 0, cerca]], [[w, 0, 0], [w, 0, cerca]],
  ]
  return pares.map(([a, b]) => [proyectar(c, a, t), proyectar(c, b, t)])
}

// ── Muebles ───────────────────────────────────────────────────────────────────

/** Lo que se marcó con el dedo: la luz le cae a su altura y no en el piso de atrás. */
export interface Mueble {
  id: string
  borde: P2[]
  alto: number
  /** De 0 a 1: en una foto, un mueble oscuro casi no muestra la luz que recibe. */
  oscuro: number
}
export const ALTO_MUEBLE = { min: 0.2, max: 2, usual: 0.45 }

export function adentro([x, y]: P2, borde: P2[]): boolean {
  let r = false
  borde.forEach(([x1, y1], i) => {
    const [x2, y2] = borde[(i + 1) % borde.length]
    if (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) r = !r
  })
  return r
}

/** Un trazo del dedo con los puntos que hacen falta; null si es muy chico para ser un mueble. */
export function trazo(puntos: P2[], t: Tamano): P2[] | null {
  const salto = largo(t) * 0.006
  const r: P2[] = []
  for (const p of puntos) if (r.length === 0 || Math.hypot(p[0] - r[r.length - 1][0], p[1] - r[r.length - 1][1]) >= salto) r.push([Math.round(p[0]), Math.round(p[1])])
  const area = Math.abs(r.reduce((s, [x, y], i) => { const [x2, y2] = r[(i + 1) % r.length]; return s + x * y2 - x2 * y }, 0)) / 2
  return area > t.w * t.h * 0.0008 ? r : null
}

/** Qué hay en ese punto de la foto: un mueble o la primera cara del ambiente. */
export function queHay(c: Camara, p: P2, t: Tamano, muebles: Mueble[]): P3 | null {
  const m = muebles.findLast((x) => adentro(p, x.borde))
  if (m) {
    const encima = enPlano(c, p, t, 1, m.alto)
    if (encima) return encima
  }
  const caras: [0 | 1 | 2, number][] = [[0, 0], [0, c.ancho], [1, 0], [1, c.alto], [2, 0]]
  const lejos = (q: P3) => Math.hypot(...q.map((x, i) => x - c.pos[i]))
  return caras.flatMap(([eje, valor]) => { const q = enPlano(c, p, t, eje, valor); return q ? [q] : [] }).sort((a, b) => lejos(a) - lejos(b))[0] ?? null
}

// ── El riel en ese ambiente ───────────────────────────────────────────────────

/** Dónde va el centro del recorrido y si está girado un cuarto de vuelta. */
export interface Lugar { x: number; z: number; girado: boolean }
export type Sala = Pick<Camara, "ancho" | "alto">

/** Cuánto ocupa el recorrido en el techo: de lado a lado y hacia el fondo. */
export function huella({ forma, a, b }: Pick<Armado, "forma" | "a" | "b">, girado: boolean): { ancho: number; fondo: number } {
  if (forma === "pared") return { ancho: 0, fondo: a }
  const fondo = forma === "recta" ? 0 : b
  return girado ? { ancho: fondo, fondo: a } : { ancho: a, fondo }
}

/** Los tramos del armado, llevados al ambiente de la foto. */
export function tramosEnFoto(a: Pick<Armado, "forma" | "a" | "b">, sala: Sala, l: Lugar): Tramo[] {
  const base = tramosDe(a)
  if (a.forma === "pared") return base.map((t) => ({ ...t, desde: [l.x, sala.alto, t.desde[2]] }))
  const puntas = base.flatMap((t) => [t.desde, t.desde.map((x, i) => x + t.hacia[i] * t.largo)])
  const medio = (i: number) => (Math.min(...puntas.map((p) => p[i])) + Math.max(...puntas.map((p) => p[i]))) / 2
  const [cx, cz] = [medio(0), medio(2)]
  const girar = (x: number, z: number): [number, number] => (l.girado ? [-z, x] : [x, z])
  return base.map((t) => {
    const [x, z] = girar(t.desde[0] - cx, t.desde[2] - cz)
    const [hx, hz] = girar(t.hacia[0], t.hacia[2])
    return { ...t, desde: [l.x + x, sala.alto, l.z + z], hacia: [hx, 0, hz] }
  })
}

/** Hasta dónde se puede llevar el centro sin salirse por los costados ni por el fondo. */
export function topesLugar(a: Pick<Armado, "forma" | "a" | "b">, c: Pick<Camara, "ancho" | "pos">, girado: boolean) {
  const h = huella(a, girado)
  const lado = Math.min(c.ancho / 2, h.ancho / 2 + 0.05)
  const zMin = h.fondo / 2 + 0.05
  return { x: [lado, c.ancho - lado] as P2, z: [zMin, Math.max(zMin, c.pos[2] + 1)] as P2 }
}
export function enTopes(l: Lugar, a: Pick<Armado, "forma" | "a" | "b">, c: Pick<Camara, "ancho" | "pos">): Lugar {
  const { x, z } = topesLugar(a, c, l.girado)
  const entre = (n: number, [min, max]: P2) => Math.round(Math.min(max, Math.max(min, n)) * 100) / 100
  return { ...l, x: entre(l.x, x), z: entre(l.z, z) }
}
/** Centrado y a una distancia del fondo donde se ve entero. */
export const lugarInicial = (a: Pick<Armado, "forma" | "a" | "b">, c: Pick<Camara, "ancho" | "pos">): Lugar => enTopes({ x: c.ancho / 2, z: c.pos[2] * 0.3, girado: false }, a, c)

/** Largos con los que el recorrido entra en el ambiente; null si ya entra. Los rieles vienen por metro. */
export function acortar(a: Pick<Armado, "forma" | "a" | "b">, sala: Sala, girado: boolean): Pick<Armado, "a" | "b"> | null {
  const entra = Math.max(1, Math.floor(sala.ancho))
  const r = { a: a.a, b: a.b }
  if (a.forma === "pared") r.b = Math.min(a.b, Math.max(1, Math.floor(sala.alto)))
  else if (!girado) r.a = Math.min(a.a, entra)
  else if (a.forma !== "recta") r.b = Math.min(a.b, Math.max(LARGO_B[a.forma].min, entra))
  return r.a === a.a && r.b === a.b ? null : r
}
