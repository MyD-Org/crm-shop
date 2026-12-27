// Las luminarias del riel modeladas por sus medidas. Cada una se arma apoyada en el riel: `x` a lo
// largo, `-y` alejándose del techo (o de la pared). Un modelo 3D propio (glTF) puede reemplazar a
// cualquiera de estas: alcanza con devolver el mismo `CuerpoArmado`.

import {
  BoxGeometry, BufferGeometry, CapsuleGeometry, CatmullRomCurve3, CircleGeometry, CylinderGeometry, Group,
  InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Object3D, Quaternion, SphereGeometry, TubeGeometry, Vector3, type Material,
} from "three"
import type { ColorRiel, TipoLuz } from "@/lib/mostrador/riel"

/** Las piezas son finas para verse desde el otro lado del ambiente: se engordan un poco. */
const G = 1.35
const NUEVE = Math.PI / 2

export interface CuerpoArmado {
  raiz: Group
  /** De dónde sale la luz; apunta hacia su `-y`. */
  boca: Object3D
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
}

const pieza = (g: BufferGeometry, m: Material, x = 0, y = 0, z = 0) => {
  const o = new Mesh(g, m)
  o.position.set(x, y, z)
  o.castShadow = false
  return o
}

/** Barra con las puntas redondas, como los módulos: acostada sobre `x`. */
function barra(largo: number, ancho: number, alto: number): BufferGeometry {
  const g = new CapsuleGeometry(ancho / 2, Math.max(0.001, largo - ancho), 1, 14)
  g.rotateZ(NUEVE)
  g.scale(1, alto / ancho, 1)
  return g
}
function pastilla(largo: number, ancho: number, alto: number): BufferGeometry {
  // Lados rectos y puntas redondas: dos medios cilindros y una caja en una sola instancia.
  const n = 12
  const r = ancho / 2
  const recto = Math.max(0.001, largo / 2 - r)
  const borde: [number, number][] = []
  for (let i = 0; i <= n; i++) { const t = -NUEVE + (Math.PI * i) / n; borde.push([recto + Math.cos(t) * r, Math.sin(t) * r]) }
  for (let i = 0; i <= n; i++) { const t = NUEVE + (Math.PI * i) / n; borde.push([-recto + Math.cos(t) * r, Math.sin(t) * r]) }
  const g = new BufferGeometry()
  const pos: Vector3[] = []
  const cant = borde.length
  for (let i = 0; i < cant; i++) {
    const [ax, az] = borde[i]
    const [bx, bz] = borde[(i + 1) % cant]
    const a0 = new Vector3(ax, 0, az), b0 = new Vector3(bx, 0, bz), a1 = new Vector3(ax, -alto, az), b1 = new Vector3(bx, -alto, bz)
    pos.push(a0, b0, b1, a0, b1, a1)
    pos.push(new Vector3(0, -alto, 0), a1, b1)
    pos.push(new Vector3(0, 0, 0), b0, a0)
  }
  g.setFromPoints(pos)
  g.computeVertexNormals()
  return g
}

const adaptador = (largo: number, m: Material) => pieza(pastilla(largo, 0.024 * G, 0.026), m)
const eje = (m: Material, y: number, alto = 0.03) => pieza(new CylinderGeometry(0.006 * G, 0.006 * G, alto, 10), m, 0, y - alto / 2)

function nodo(padre: Object3D, y: number): Object3D {
  const o = new Object3D()
  o.position.y = y
  padre.add(o)
  return o
}

/** Cilindro con óptica hundida: cuelga del origen hacia `-y`. */
function canon(radio: number, largo: number, m: Material, mats: Materiales, padre: Object3D) {
  padre.add(pieza(new CylinderGeometry(radio, radio, largo, 28), m, 0, -largo / 2))
  padre.add(pieza(new CylinderGeometry(radio * 0.93, radio * 0.93, 0.004, 28), mats.oscuro, 0, -largo - 0.001))
  const lente = pieza(new CircleGeometry(radio * 0.74, 24), mats.punto, 0, -largo - 0.0045)
  lente.rotation.x = NUEVE
  padre.add(lente)
}

/** Esfera con la mitad que alumbra, cortada en diagonal. */
function esfera(r: number, focal: boolean, m: Material, mats: Materiales, padre: Object3D) {
  if (focal) {
    const corte = 0.72
    padre.add(pieza(new SphereGeometry(r, 32, 24, 0, Math.PI * 2, 0, Math.PI - corte), m, 0, -r))
    const y = -r - r * Math.cos(corte)
    const embudo = pieza(new CylinderGeometry(r * Math.sin(corte), r * 0.3, r * 0.34, 28, 1, true), mats.oscuro, 0, y + r * 0.17)
    embudo.rotation.x = Math.PI
    ;(embudo.material as MeshStandardMaterial).side = 2
    padre.add(embudo)
    const lente = pieza(new CircleGeometry(r * 0.32, 24), mats.punto, 0, y + r * 0.3)
    lente.rotation.x = NUEVE
    padre.add(lente)
    return
  }
  const media = new Object3D()
  media.position.y = -r
  media.rotation.z = -0.7
  media.add(pieza(new SphereGeometry(r, 32, 16, 0, Math.PI * 2, 0, NUEVE), m), pieza(new SphereGeometry(r * 0.985, 32, 16, 0, Math.PI * 2, NUEVE, NUEVE), mats.opal))
  padre.add(media)
}

export function armarCuerpo(tipo: TipoLuz, color: ColorRiel, mats: Materiales): CuerpoArmado {
  const raiz = new Group()
  const m = mats[color]
  const boca = new Object3D()
  const { medida } = tipo
  switch (tipo.cuerpo) {
    case "difuso": case "panal": case "focal": {
      const ancho = 0.024 * G
      const alto = 0.03
      const giro = nodo(raiz, 0)
      giro.add(pieza(pastilla(medida, ancho, alto), m))
      if (tipo.cuerpo === "difuso") giro.add(pieza(pastilla(medida - 0.006, ancho * 0.86, 0.004), mats.opal, 0, -alto + 0.0005))
      else {
        giro.add(pieza(pastilla(medida - 0.004, ancho * 0.9, 0.002), mats.oscuro, 0, -alto + 0.0005))
        const cada = tipo.cuerpo === "panal" ? 0.013 : 0.0205
        const n = Math.max(1, Math.floor((medida - ancho * 0.4) / cada))
        const r = tipo.cuerpo === "panal" ? 0.0042 : 0.0082
        const g = new CircleGeometry(r * G * 0.92, tipo.cuerpo === "panal" ? 4 : 18)
        g.rotateX(NUEVE)
        const filas = tipo.cuerpo === "panal" ? 2 : 1
        const luces = new InstancedMesh(g, mats.punto, n * filas)
        const mat = new Matrix4()
        for (let i = 0; i < n; i++) for (let f = 0; f < filas; f++) {
          mat.makeTranslation((i - (n - 1) / 2) * cada, -alto - 0.0022, filas === 1 ? 0 : (f - 0.5) * 0.014 * G)
          luces.setMatrixAt(i * filas + f, mat)
        }
        giro.add(luces)
      }
      boca.position.y = -alto - 0.004
      raiz.add(boca)
      return { raiz, boca, difusa: false }
    }
    case "spot": {
      const r = (medida / 2) * G
      raiz.add(adaptador(tipo.ancho * 0.96, m), eje(m, -0.026))
      const giro = nodo(raiz, -0.05)
      const inclina = nodo(giro, 0)
      canon(r, 0.115, m, mats, inclina)
      boca.position.y = -0.12
      inclina.add(boca)
      return { raiz, boca, giro, inclina, difusa: false }
    }
    case "doble": {
      const r = (medida / 2) * G
      raiz.add(adaptador(tipo.ancho * 0.96, m))
      const giro = nodo(raiz, -0.05)
      const inclina = nodo(giro, 0)
      const lejos = Math.max(r * 1.25, tipo.ancho * 0.27)
      for (const x of [-lejos, lejos]) {
        const brazo = eje(m, -0.026)
        brazo.position.x = x
        raiz.add(brazo)
        const uno = nodo(inclina, 0)
        uno.position.x = x
        canon(r, 0.1, m, mats, uno)
      }
      boca.position.y = -0.105
      inclina.add(boca)
      return { raiz, boca, inclina, difusa: false }
    }
    case "colgante-opal": case "colgante-focal": case "colgante-cilindro": {
      const cable = 0.88
      raiz.add(adaptador(tipo.ancho * 0.96, m), pieza(new CylinderGeometry(0.0028, 0.0028, cable, 6), m, 0, -0.026 - cable / 2))
      raiz.add(pieza(new CylinderGeometry(0.008, 0.011, 0.03, 12), m, 0, -0.026 - cable - 0.01))
      const abajo = nodo(raiz, -0.026 - cable - 0.02)
      if (tipo.cuerpo === "colgante-cilindro") {
        canon((medida / 2) * G, 0.3, m, mats, abajo)
        boca.position.y = -0.306
        abajo.add(boca)
        return { raiz, boca, difusa: false }
      }
      const giro = nodo(abajo, 0)
      esfera((medida / 2) * 1.15, tipo.cuerpo === "colgante-focal", m, mats, giro)
      boca.position.y = -medida * 1.12
      giro.add(boca)
      return { raiz, boca, giro, difusa: tipo.cuerpo === "colgante-opal" }
    }
    case "esfera-opal": case "esfera-focal": {
      raiz.add(adaptador(tipo.ancho * 0.96, m), eje(m, -0.026, 0.012))
      const r = (medida / 2) * 1.1
      const giro = nodo(raiz, -0.034 - r)
      const inclina = nodo(giro, 0)
      const bola = nodo(inclina, r)
      esfera(r, tipo.cuerpo === "esfera-focal", m, mats, bola)
      boca.position.y = -r * 1.05
      inclina.add(boca)
      return { raiz, boca, giro, inclina, difusa: tipo.cuerpo === "esfera-opal" }
    }
    case "tubo": {
      raiz.add(adaptador(0.11, m), eje(m, -0.026, 0.05))
      const giro = nodo(raiz, -0.085)
      giro.add(pieza(barra(medida, 0.028 * G, 0.028 * G), mats.opal))
      for (const s of [-1, 1]) {
        const tapa = pieza(new CylinderGeometry(0.0145 * G, 0.0145 * G, 0.012, 20), m, s * (medida / 2 - 0.004))
        tapa.rotation.z = NUEVE
        giro.add(tapa)
      }
      boca.position.y = -0.03
      giro.add(boca)
      return { raiz, boca, giro, difusa: true }
    }
    case "flexible": {
      // Medio arco: el largo del tubo es fijo, lo que se abre define cuánto cae.
      const media = tipo.ancho / 2 - 0.05
      const caida = Math.max(0.12, (medida - Math.PI * media) / 2)
      const p: Vector3[] = [new Vector3(-media, -0.03, 0), new Vector3(-media, -0.03 - caida, 0)]
      for (let i = 1; i < 12; i++) { const t = Math.PI + (Math.PI * i) / 12; p.push(new Vector3(Math.cos(t) * media, -0.03 - caida + Math.sin(t) * media, 0)) }
      p.push(new Vector3(media, -0.03 - caida, 0), new Vector3(media, -0.03, 0))
      raiz.add(pieza(new TubeGeometry(new CatmullRomCurve3(p, false, "centripetal"), 72, 0.0095 * G, 12), mats.opal))
      for (const x of [-media, media]) {
        const a = adaptador(0.09, m)
        a.position.x = x
        raiz.add(a, pieza(new CylinderGeometry(0.012 * G, 0.012 * G, 0.03, 16), m, x, -0.04))
      }
      boca.position.y = -0.03 - caida - media * 0.6
      raiz.add(boca)
      return { raiz, boca, difusa: true }
    }
  }
}

/** Lleva el riel de pie: `x` a lo largo y `-y` alejándose de donde está apoyado. */
export function orientacion(hacia: Vector3, normal: Vector3): Quaternion {
  const y = normal.clone().negate()
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(hacia, y, hacia.clone().cross(y)))
}

export const caja = (x: number, y: number, z: number) => new BoxGeometry(x, y, z)
