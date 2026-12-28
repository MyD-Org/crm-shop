// Las piezas del riel modeladas por sus medidas. Cada una se arma apoyada en el riel: `x` a lo largo,
// `-y` alejándose del techo (o de la pared). Se usan en dos lugares: en el ambiente, livianas y un poco
// engordadas para que se distingan de lejos; y en el visor, finas y a escala, para mirarlas de cerca.
// Un modelo propio (glTF) puede reemplazar a cualquiera: alcanza con devolver el mismo `CuerpoArmado`.

import {
  BoxGeometry, BufferGeometry, CatmullRomCurve3, CircleGeometry, CylinderGeometry, ExtrudeGeometry, Group, InstancedMesh,
  LatheGeometry, Matrix4, Mesh, MeshStandardMaterial, Object3D, Path, Quaternion, Shape, SphereGeometry, TubeGeometry, Vector2, Vector3,
  type Material,
} from "three"
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js"
import type { ColorRiel, Sistema, TipoLuz } from "@/lib/mostrador/riel"

const NUEVE = Math.PI / 2
/** Lo que ocupa el cuerpo que se engancha al riel, y el cuello que sigue. */
const ALTO_ADAPTADOR = 0.0275
const CUELLO = 0.007

export interface CuerpoArmado {
  raiz: Group
  /** De dónde sale la luz; cada una apunta hacia su `-y`. */
  bocas: Object3D[]
  /** Gira sobre el riel y se inclina; quien no se mueve no los tiene. */
  giro?: Object3D
  inclina?: Object3D
  /** Ilumina para todos lados. */
  difusa: boolean
}

export interface Materiales {
  negro: MeshStandardMaterial
  blanco: MeshStandardMaterial
  oscuro: MeshStandardMaterial
  /** Lo que brilla: opal parejo y punto de luz. */
  opal: Material
  punto: Material
  /** La copa facetada que rodea al punto de luz. */
  espejo: Material
}

const pieza = (g: BufferGeometry, m: Material, x = 0, y = 0, z = 0) => {
  const o = new Mesh(g, m)
  o.position.set(x, y, z)
  return o
}

function nodo(padre: Object3D, y: number): Object3D {
  const o = new Object3D()
  o.position.y = y
  padre.add(o)
  return o
}

/** Contorno de lados rectos y puntas redondas. */
function estadio<T extends Path>(forma: T, largo: number, ancho: number): T {
  const r = ancho / 2
  const recto = Math.max(0.0001, largo / 2 - r)
  forma.moveTo(-recto, -r)
  forma.lineTo(recto, -r)
  forma.absarc(recto, 0, r, -NUEVE, NUEVE, false)
  forma.lineTo(-recto, r)
  forma.absarc(-recto, 0, r, NUEVE, NUEVE * 3, false)
  return forma
}

/** Una forma del plano x-z llevada hacia abajo `alto` metros, con el canto apenas redondeado. */
function bajar(forma: Shape, alto: number, canto: number, vueltas: number): BufferGeometry {
  const g = new ExtrudeGeometry(forma, { depth: alto - canto * 2, bevelEnabled: canto > 0, bevelSize: canto, bevelOffset: -canto, bevelThickness: canto, bevelSegments: canto > 0 ? 3 : 1, curveSegments: vueltas })
  g.rotateX(NUEVE)
  g.translate(0, -canto, 0)
  const suave = toCreasedNormals(g, 0.6)
  g.dispose()
  return suave
}

class Armado {
  readonly raiz = new Group()
  /** Las piezas son finas para verse desde el otro lado del ambiente: ahí se engordan un poco. */
  readonly g: number
  readonly n: number

  constructor(readonly tipo: TipoLuz, readonly m: Material, readonly mats: Materiales, readonly fino: boolean) {
    this.g = fino ? 1 : 1.35
    this.n = fino ? 64 : 24
  }

  pastilla(largo: number, ancho: number, alto: number) {
    return bajar(estadio(new Shape(), largo, ancho), alto, this.fino ? 0.0012 : 0, this.fino ? 20 : 7)
  }

  adaptador(largo = this.tipo.ancho, x = 0) {
    const o = pieza(this.pastilla(largo, 0.025 * this.g, ALTO_ADAPTADOR), this.m, x)
    this.raiz.add(o)
    if (this.fino) this.contactos(largo, x)
    return o
  }

  /** Los imanes y el contacto que asoman arriba. */
  contactos(largo: number, x = 0) {
    const lejos = largo / 2 - 0.024
    for (const s of [-1, 1]) for (const d of [-0.005, 0.005]) {
      for (const z of [-0.007, 0.007]) this.raiz.add(pieza(new BoxGeometry(0.006, 0.002, 0.004), this.m, x + s * lejos + d, 0.001, z))
    }
    this.raiz.add(pieza(new CylinderGeometry(0.0022, 0.0022, 0.004, 16), this.mats.espejo, x + lejos * 0.45, 0.002, 0.004))
    this.raiz.add(pieza(new CylinderGeometry(0.0022, 0.0022, 0.004, 16), this.mats.espejo, x + lejos * 0.45, 0.002, -0.004))
  }

  cuello(y: number, alto: number, padre: Object3D, x = 0) {
    const r = 0.0055 * this.g
    padre.add(pieza(new CylinderGeometry(r, r, alto, this.n / 2), this.m, x, y - alto / 2))
    if (this.fino) padre.add(pieza(new CylinderGeometry(r * 1.5, r * 1.5, 0.0012, this.n / 2), this.m, x, y - 0.0006))
  }

  torno(puntos: [r: number, y: number][], m: Material, padre: Object3D, lados = this.n, x = 0, y = 0) {
    padre.add(pieza(new LatheGeometry(puntos.map(([a, b]) => new Vector2(a, b)), lados), m, x, y))
  }

  punto(r: number, y: number, padre: Object3D) {
    const o = pieza(new CircleGeometry(r, this.n / 2), this.mats.punto, 0, y)
    o.rotation.x = NUEVE
    padre.add(o)
  }

  boca(padre: Object3D, y: number): Object3D {
    return nodo(padre, y)
  }

  /** La óptica hundida: borde negro, copa facetada y punto de luz. `y` es donde está el borde. */
  optica(r: number, y: number, hondo: number, padre: Object3D) {
    if (!this.fino) {
      padre.add(pieza(new CylinderGeometry(r * 0.96, r * 0.96, 0.004, this.n), this.mats.oscuro, 0, y + 0.0005))
      return this.punto(r * 0.76, y - 0.003, padre)
    }
    const dentro = r * 0.8
    // Aros finos: es lo que corta el encandilamiento.
    const aros: [number, number][] = []
    const vueltas = 9
    for (let i = 0; i <= vueltas; i++) {
      const t = i / vueltas
      const radio = r * 0.955 + (dentro - r * 0.955) * t
      aros.push([radio, y + hondo * 0.55 * t], [radio - 0.0004, y + hondo * 0.55 * t + 0.0004])
    }
    this.torno(aros, this.mats.oscuro, padre)
    const copa: [number, number][] = []
    for (let i = 0; i <= 5; i++) { const t = i / 5; copa.push([dentro * (1 - t * 0.68), y + hondo * (0.55 + 0.45 * t ** 0.62)]) }
    this.torno(copa, this.mats.espejo, padre, 22)
    this.punto(dentro * 0.34, y + hondo * 0.985, padre)
  }

  /** Cilindro con la espalda redondeada: cuelga del origen hacia `-y`. */
  canon(r: number, largo: number, padre: Object3D, recto = false) {
    const c = recto ? 0.0015 : Math.min(r * 0.8, 0.016)
    const lomo: [number, number][] = [[0, 0]]
    for (let i = 0; i <= 8; i++) { const t = (i / 8) * NUEVE; lomo.push([r - c + Math.sin(t) * c, -c + Math.cos(t) * c]) }
    this.torno([[r * 0.955, -largo + 0.0004], [r * 0.985, -largo], [r, -largo + 0.0008], ...lomo.reverse()], this.m, padre)
    this.optica(r, -largo, Math.min(largo * 0.4, r * 1.7), padre)
  }

  /** Barra con hueco para lo que alumbra. */
  modulo(huecos: Path[], hondo: number) {
    const { medida } = this.tipo
    const ancho = 0.025 * this.g
    if (!this.fino) return void this.raiz.add(pieza(this.pastilla(medida, ancho, ALTO_ADAPTADOR), this.m))
    this.contactos(medida)
    this.raiz.add(pieza(this.pastilla(medida, ancho, ALTO_ADAPTADOR - hondo), this.m))
    const cara = estadio(new Shape(), medida, ancho)
    cara.holes.push(...huecos)
    this.raiz.add(pieza(bajar(cara, hondo, 0, 20), this.m, 0, -(ALTO_ADAPTADOR - hondo)))
  }

  esfera(r: number, focal: boolean, padre: Object3D) {
    const n = this.n
    if (focal) {
      const corte = 0.72
      padre.add(pieza(new SphereGeometry(r, n, n, 0, Math.PI * 2, 0, Math.PI - corte), this.m, 0, -r))
      const y = -r - r * Math.cos(corte)
      const boca = r * Math.sin(corte)
      this.torno([[boca, y], [r * 0.34, y + r * 0.42]], this.mats.oscuro, padre)
      if (this.fino) this.torno([[r * 0.34, y + r * 0.42], [r * 0.3, y + r * 0.48], [r * 0.2, y + r * 0.54]], this.mats.espejo, padre, 22)
      return this.punto(r * (this.fino ? 0.2 : 0.33), y + r * (this.fino ? 0.538 : 0.41), padre)
    }
    const media = new Object3D()
    media.position.y = -r
    media.rotation.z = -0.7
    media.add(
      pieza(new SphereGeometry(r, n, n / 2, 0, Math.PI * 2, 0, NUEVE), this.m),
      pieza(new SphereGeometry(r * 0.985, n, n / 2, 0, Math.PI * 2, NUEVE, NUEVE), this.mats.opal),
    )
    padre.add(media)
  }

  /** Repite una forma en varios lugares con una sola llamada a la placa. */
  repetir(g: BufferGeometry, m: Material, lugares: [x: number, y: number, z: number][]) {
    const o = new InstancedMesh(g, m, lugares.length)
    const mat = new Matrix4()
    lugares.forEach(([x, y, z], i) => o.setMatrixAt(i, mat.makeTranslation(x, y, z)))
    this.raiz.add(o)
  }
}

const enCara = (g: BufferGeometry) => g.rotateX(NUEVE)

function armarModulo(k: Armado) {
  const { medida, cuerpo } = k.tipo
  const ancho = 0.025 * k.g
  const abajo = -ALTO_ADAPTADOR
  const panal = cuerpo === "panal"
  if (cuerpo === "difuso") {
    k.modulo([estadio(new Path(), medida - 0.004, ancho - 0.004)], 0.004)
    k.raiz.add(pieza(k.pastilla(medida - 0.004, ancho - 0.004, 0.004), k.mats.opal, 0, abajo + (k.fino ? 0.0038 : 0.0008)))
    return
  }
  const cada = panal ? 0.0083 : 0.0222
  const r = (panal ? 0.0036 : 0.0089) * k.g
  const largo = medida - (panal ? 0.018 : 0.022)
  const n = Math.max(1, Math.floor(largo / cada) + 1)
  const lugares: [number, number][] = []
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * cada
    if (!panal) lugares.push([x, 0])
    else {
      lugares.push([x, 0])
      if (i < n - 1) for (const s of [-1, 1]) lugares.push([x + cada / 2, s * 0.0072 * k.g])
    }
  }
  const lados = panal ? 6 : k.fino ? 28 : 14
  const hondo = panal ? 0.007 : 0.012
  k.modulo(lugares.map(([x, z]) => {
    const h = new Path()
    for (let i = 0; i <= lados; i++) { const a = (i / lados) * Math.PI * 2 + NUEVE / 3; h[i ? "lineTo" : "moveTo"](x + Math.cos(a) * r, z + Math.sin(a) * r) }
    return h
  }), hondo)
  if (!k.fino) {
    k.raiz.add(pieza(k.pastilla(medida - 0.004, ancho * 0.9, 0.002), k.mats.oscuro, 0, abajo + 0.0005))
    k.repetir(enCara(new CircleGeometry(r * 0.95, lados)), k.mats.punto, lugares.map(([x, z]) => [x, abajo - 0.002, z]))
    return
  }
  if (panal) {
    k.repetir(new CylinderGeometry(r * 1.02, r * 1.02, hondo, 6, 1, true).rotateY(NUEVE / 3), k.mats.oscuro, lugares.map(([x, z]) => [x, abajo + hondo / 2, z]))
    k.repetir(enCara(new CircleGeometry(r, 6)), k.mats.punto, lugares.map(([x, z]) => [x, abajo + hondo - 0.0004, z]))
    return
  }
  const copa = new LatheGeometry([[r * 1.01, 0], [r * 0.86, 0.004], [r * 0.6, 0.0085], [r * 0.34, 0.0112]].map(([a, b]) => new Vector2(a, b)), 18)
  k.repetir(copa, k.mats.espejo, lugares.map(([x, z]) => [x, abajo + 0.0004, z]))
  k.repetir(enCara(new CircleGeometry(r * 0.36, 20)), k.mats.punto, lugares.map(([x, z]) => [x, abajo + 0.0112, z]))
}

/** `fino`: a escala y con detalle, para mirarla de cerca. */
export function armarCuerpo(tipo: TipoLuz, color: ColorRiel, mats: Materiales, fino = false): CuerpoArmado {
  const k = new Armado(tipo, mats[color], mats, fino)
  const { raiz } = k
  const { medida } = tipo
  switch (tipo.cuerpo) {
    case "difuso": case "panal": case "focal":
      armarModulo(k)
      return { raiz, bocas: [k.boca(raiz, -ALTO_ADAPTADOR - 0.004)], difusa: false }
    case "spot": case "doble": {
      const largo = Math.max(0.05, (tipo.alto ?? 0.145) - ALTO_ADAPTADOR - CUELLO)
      const r = (medida / 2) * k.g
      k.adaptador()
      const lados = tipo.cuerpo === "spot" ? [0] : [-Math.max(r * 1.3, tipo.ancho * 0.27), Math.max(r * 1.3, tipo.ancho * 0.27)]
      // Cada foco gira sobre su propio cuello; se mueven a la par.
      const giro = nodo(raiz, -ALTO_ADAPTADOR - CUELLO)
      const inclina = nodo(giro, -r * 0.55)
      const bocas = lados.map((x) => {
        k.cuello(-ALTO_ADAPTADOR, CUELLO + r * 0.55, raiz, x)
        const uno = nodo(inclina, 0)
        uno.position.x = x
        k.canon(r, largo, nodo(uno, r * 0.55))
        return k.boca(uno, r * 0.55 - largo - 0.004)
      })
      return tipo.cuerpo === "spot" ? { raiz, bocas, giro, inclina, difusa: false } : { raiz, bocas, inclina, difusa: false }
    }
    case "colgante-opal": case "colgante-focal": case "colgante-cilindro": {
      // De cerca se acorta el cable: si no, la pieza quedaría diminuta.
      const cable = fino ? 0.2 : 0.88
      k.adaptador()
      k.cuello(-ALTO_ADAPTADOR, 0.008, raiz)
      raiz.add(pieza(new CylinderGeometry(0.0011 * k.g * (fino ? 1 : 1.8), 0.0011 * k.g * (fino ? 1 : 1.8), cable, 8), mats[color], 0, -ALTO_ADAPTADOR - cable / 2))
      raiz.add(pieza(new CylinderGeometry(0.003 * k.g, 0.0055 * k.g, 0.016, k.n / 2), mats[color], 0, -ALTO_ADAPTADOR - cable - 0.006))
      const abajo = nodo(raiz, -ALTO_ADAPTADOR - cable - 0.013)
      if (tipo.cuerpo === "colgante-cilindro") {
        k.canon((medida / 2) * k.g, 0.3, abajo, true)
        return { raiz, bocas: [k.boca(abajo, -0.306)], difusa: false }
      }
      const giro = nodo(abajo, 0)
      k.esfera((medida / 2) * (fino ? 1 : 1.15), tipo.cuerpo === "colgante-focal", giro)
      return { raiz, bocas: [k.boca(giro, -medida * 1.12)], giro, difusa: tipo.cuerpo === "colgante-opal" }
    }
    case "esfera-opal": case "esfera-focal": {
      k.adaptador()
      k.cuello(-ALTO_ADAPTADOR, 0.008, raiz)
      const r = (medida / 2) * (fino ? 1 : 1.1)
      const giro = nodo(raiz, -ALTO_ADAPTADOR - 0.003 - r)
      const inclina = nodo(giro, 0)
      k.esfera(r, tipo.cuerpo === "esfera-focal", nodo(inclina, r))
      return { raiz, bocas: [k.boca(inclina, -r * 1.05)], giro, inclina, difusa: tipo.cuerpo === "esfera-opal" }
    }
    case "tubo": {
      k.adaptador()
      k.torno([[0.0105, -0.032], [0.011, -0.022], [0.0085, -0.012], [0.0075, 0]].map(([a, b]) => [a * k.g, b]), mats[color], raiz, k.n, 0, -ALTO_ADAPTADOR)
      const giro = nodo(raiz, -0.0696)
      const r = 0.014 * k.g
      giro.add(pieza(new CylinderGeometry(r, r, medida - 0.008, k.n, 1, true).rotateZ(NUEVE), mats.opal))
      for (const s of [-1, 1]) giro.add(pieza(new CylinderGeometry(r * 1.03, r * 1.03, 0.008, k.n).rotateZ(NUEVE), mats[color], s * (medida / 2 - 0.004)))
      return { raiz, bocas: [k.boca(giro, -0.03)], giro, difusa: true }
    }
    case "flexible": {
      // Medio arco: el largo del tubo es fijo, lo que se abre define cuánto cae.
      const media = tipo.ancho / 2 - 0.057
      const caida = Math.max(0.12, (medida - Math.PI * media) / 2)
      const p: Vector3[] = [new Vector3(-media, -0.045, 0), new Vector3(-media, -0.03 - caida, 0)]
      for (let i = 1; i < 12; i++) { const t = Math.PI + (Math.PI * i) / 12; p.push(new Vector3(Math.cos(t) * media, -0.03 - caida + Math.sin(t) * media, 0)) }
      p.push(new Vector3(media, -0.03 - caida, 0), new Vector3(media, -0.045, 0))
      raiz.add(pieza(new TubeGeometry(new CatmullRomCurve3(p, false, "centripetal"), 96, 0.011 * (fino ? 1 : 1.15), fino ? 28 : 12), mats.opal))
      for (const x of [-media, media]) {
        k.adaptador(0.1145, x)
        raiz.add(pieza(new CylinderGeometry(0.0122 * k.g, 0.0122 * k.g, 0.024, k.n / 2), mats[color], x, -ALTO_ADAPTADOR - 0.012))
      }
      return { raiz, bocas: [k.boca(raiz, -0.03 - caida - media * 0.6)], difusa: true }
    }
  }
}

/** Un corte del riel, para mirar el perfil. */
export function armarPerfil(sistema: Sistema, color: ColorRiel, mats: Materiales, largo = 0.34): Group {
  const raiz = new Group()
  // Medio perfil (la otra mitad es el espejo): x hacia el costado, y desde el techo hacia abajo, en mm.
  const MEDIO: Record<Sistema, [number, number][]> = {
    slim: [[0, 0], [12.5, 0], [12.5, -5.5], [11.3, -5.5], [11.3, -1.6], [0, -1.6]],
    embutir: [[0, 0], [15.5, 0], [15.5, -28.5], [32.5, -28.5], [32.5, -30], [14, -30], [14, -1.6], [0, -1.6]],
    bold: [[0, 0], [15, 0], [15, -80], [13.4, -80], [13.4, -46], [12.6, -46], [12.6, -44.6], [0, -44.6], [0, -43], [13.4, -43], [13.4, -1.6], [0, -1.6]],
  }
  const base = sistema === "bold" ? -44.6 : -1.6
  for (const s of [-1, 1]) {
    const forma = new Shape(MEDIO[sistema].map(([x, y]) => new Vector2((x * s) / 1000, y / 1000)))
    const g = new ExtrudeGeometry(forma, { depth: largo, bevelEnabled: false })
    g.translate(0, 0, -largo / 2)
    g.rotateY(NUEVE)
    raiz.add(pieza(g, mats[color]))
    // Las pistas de cobre.
    const pista = pieza(new BoxGeometry(largo, 0.0006, 0.0018), mats.punto, 0, base / 1000 - 0.0008, s * 0.0052)
    raiz.add(pista)
  }
  raiz.add(pieza(new BoxGeometry(largo, 0.0005, 0.0145), mats.oscuro, 0, base / 1000 - 0.0004))
  return raiz
}

const LARGO_FUENTE: Record<string, number> = { 50: 0.245, 100: 0.29, 200: 0.34 }

export function armarFuente(w: string, color: ColorRiel, mats: Materiales): Group {
  const largo = LARGO_FUENTE[w] ?? 0.29
  const tipo: TipoLuz = { id: "", nombre: "", cuerpo: "difuso", familia: "", valores: {}, w: 0, ancho: largo, medida: largo, haz: 0 }
  const k = new Armado(tipo, mats[color], mats, true)
  k.adaptador(largo)
  const cable = new CatmullRomCurve3([[-0.012, -0.004, 0], [-0.03, 0.004, 0], [-0.055, 0.03, 0.01], [-0.05, 0.07, 0.02], [-0.075, 0.1, 0.02]].map(([x, y, z]) => new Vector3(x - largo / 2 + 0.012, y, z)))
  k.raiz.add(pieza(new TubeGeometry(cable, 40, 0.0028, 14), mats.negro))
  return k.raiz
}

/** Lleva el riel de pie: `x` a lo largo y `-y` alejándose de donde está apoyado. */
export function orientacion(hacia: Vector3, normal: Vector3): Quaternion {
  const y = normal.clone().negate()
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(hacia, y, hacia.clone().cross(y)))
}

export const caja = (x: number, y: number, z: number) => new BoxGeometry(x, y, z)
