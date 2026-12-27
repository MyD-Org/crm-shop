// El ambiente donde se prueba el riel: paredes, piso y unos pocos muebles hechos con formas simples.
// No hay archivos que bajar: las texturas se dibujan en el momento.

import {
  AdditiveBlending, BufferGeometry, CanvasTexture, CylinderGeometry, Group, Mesh, MeshStandardMaterial, PlaneGeometry,
  MirroredRepeatWrapping, RepeatWrapping, SphereGeometry, SRGBColorSpace, TorusGeometry, Vector3, MeshBasicMaterial, type Material, type Texture,
} from "three"
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js"
import { AMBIENTE, type AmbienteId } from "@/lib/mostrador/riel"

/** El ambiente sigue detrás de quien mira para que nunca se vea dónde termina. */
const FONDO = 9.5
const NUEVE = Math.PI / 2

/** Siempre los mismos valores: el ambiente no cambia de una vez a otra. */
function azar(semilla: number) {
  let s = semilla
  return () => {
    s = (s * 16807) % 2147483647
    return s / 2147483647
  }
}

function dibujo(w: number, h: number, pintar: (c: CanvasRenderingContext2D) => void, color = true): Texture {
  const lienzo = document.createElement("canvas")
  lienzo.width = w
  lienzo.height = h
  pintar(lienzo.getContext("2d")!)
  const t = new CanvasTexture(lienzo)
  if (color) t.colorSpace = SRGBColorSpace
  t.wrapS = t.wrapT = RepeatWrapping
  t.anisotropy = 8
  return t
}

function madera(base: [number, number, number], tablas: number): Texture {
  return dibujo(1024, 1024, (c) => {
    const r = azar(7)
    const alto = 1024 / tablas
    for (let i = 0; i < tablas; i++) {
      let x = -r() * 500
      while (x < 1024) {
        const largo = 420 + r() * 380
        const f = 0.86 + r() * 0.24
        c.fillStyle = `rgb(${base.map((v) => Math.round(v * f)).join(",")})`
        c.fillRect(x, i * alto, largo, alto)
        c.save()
        c.beginPath()
        c.rect(x, i * alto, largo, alto)
        c.clip()
        for (let k = 0; k < 16; k++) {
          c.strokeStyle = `rgba(${r() < 0.5 ? "40,22,10" : "255,225,190"},${0.03 + r() * 0.06})`
          c.lineWidth = 0.6 + r() * 2.2
          const y = i * alto + r() * alto
          c.beginPath()
          c.moveTo(x, y)
          c.bezierCurveTo(x + largo * 0.3, y + (r() - 0.5) * 12, x + largo * 0.7, y + (r() - 0.5) * 12, x + largo, y + (r() - 0.5) * 5)
          c.stroke()
        }
        c.restore()
        c.fillStyle = "rgba(20,10,5,.5)"
        c.fillRect(x, i * alto, 1.6, alto)
        x += largo
      }
      c.fillStyle = "rgba(20,10,5,.45)"
      c.fillRect(0, i * alto, 1024, 1.6)
    }
  })
}

/** Variaciones muy suaves, para que una pared pintada no parezca plástico. */
const revoque = (tono: number, fuerza: number) => dibujo(512, 512, (c) => {
  const r = azar(31)
  c.fillStyle = `rgb(${tono},${tono},${tono})`
  c.fillRect(0, 0, 512, 512)
  for (let i = 0; i < 260; i++) {
    const x = r() * 512, y = r() * 512, d = 30 + r() * 110
    const g = c.createRadialGradient(x, y, 0, x, y, d)
    const v = r() < 0.5 ? 255 : 0
    g.addColorStop(0, `rgba(${v},${v},${v},${fuerza * r()})`)
    g.addColorStop(1, `rgba(${v},${v},${v},0)`)
    c.fillStyle = g
    c.fillRect(x - d, y - d, d * 2, d * 2)
  }
})

/** Los rincones se oscurecen: `lados` dice qué bordes tocan otra superficie. */
function rincones(lados: { arriba?: boolean; abajo?: boolean; izq?: boolean; der?: boolean }): Texture {
  const t = dibujo(128, 128, (c) => {
    c.fillStyle = "#fff"
    c.fillRect(0, 0, 128, 128)
    const banda = (x0: number, y0: number, x1: number, y1: number) => {
      const g = c.createLinearGradient(x0, y0, x1, y1)
      g.addColorStop(0, "rgba(0,0,0,.62)")
      g.addColorStop(0.35, "rgba(0,0,0,.2)")
      g.addColorStop(1, "rgba(0,0,0,0)")
      c.fillStyle = g
      c.fillRect(0, 0, 128, 128)
    }
    if (lados.arriba) banda(0, 0, 0, 44)
    if (lados.abajo) banda(0, 128, 0, 84)
    if (lados.izq) banda(0, 0, 30, 0)
    if (lados.der) banda(128, 0, 98, 0)
  }, false)
  t.channel = 0
  return t
}

const mancha = () => dibujo(128, 128, (c) => {
  const g = c.createRadialGradient(64, 64, 6, 64, 64, 64)
  g.addColorStop(0, "rgba(0,0,0,.75)")
  g.addColorStop(0.55, "rgba(0,0,0,.38)")
  g.addColorStop(1, "rgba(0,0,0,0)")
  c.fillStyle = g
  c.fillRect(0, 0, 128, 128)
})

export interface AmbienteArmado {
  raiz: Group
  dispose: () => void
}

interface Receta {
  pared: string
  fondo: string
  piso: { base: [number, number, number]; tablas: number; brillo: number }
  muebles: (k: Taller) => void
}

/** Lo que usan los muebles para armarse. */
class Taller {
  readonly raiz = new Group()
  private sombra = new MeshBasicMaterial({ map: mancha(), transparent: true, depthWrite: false })
  private mats = new Map<string, MeshStandardMaterial>()

  mat(color: string, roughness = 0.85, metalness = 0): MeshStandardMaterial {
    const clave = `${color}|${roughness}|${metalness}`
    let m = this.mats.get(clave)
    if (!m) this.mats.set(clave, (m = new MeshStandardMaterial({ color, roughness, metalness })))
    return m
  }
  pone(g: BufferGeometry, m: Material, x: number, y: number, z: number, giro = 0): Mesh {
    const o = new Mesh(g, m)
    o.position.set(x, y, z)
    o.rotation.y = giro
    o.castShadow = o.receiveShadow = true
    this.raiz.add(o)
    return o
  }
  caja(w: number, h: number, d: number, m: Material, x: number, y: number, z: number, r = 0.015, giro = 0) {
    return this.pone(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.01, h / 2.01, d / 2.01)), m, x, y + h / 2, z, giro)
  }
  cilindro(r0: number, r1: number, h: number, m: Material, x: number, y: number, z: number, lados = 32) {
    return this.pone(new CylinderGeometry(r0, r1, h, lados), m, x, y + h / 2, z)
  }
  /** Sombra de apoyo: pega el mueble al piso aunque ninguna luz le dé de lleno. */
  apoyo(w: number, d: number, x: number, z: number, y = 0.004) {
    const o = new Mesh(new PlaneGeometry(w, d), this.sombra)
    o.rotation.x = -NUEVE
    o.position.set(x, y, z)
    this.raiz.add(o)
  }
  planta(x: number, z: number, alto: number) {
    this.apoyo(0.75, 0.75, x, z)
    this.cilindro(0.17, 0.13, 0.34, this.mat("#d9d4cb", 0.9), x, 0, z)
    const hoja = new SphereGeometry(0.5, 10, 8)
    hoja.scale(0.17, 1, 0.025)
    hoja.translate(0, 0.5, 0)
    const p = hoja.attributes.position
    for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + p.getY(i) ** 2 * 0.42)
    hoja.computeVertexNormals()
    const r = azar(11)
    const verdes = [this.mat("#3c5a3a", 0.6), this.mat("#4c6f46", 0.6), this.mat("#2f4a33", 0.65)]
    for (let i = 0; i < 17; i++) {
      const o = this.pone(hoja, verdes[i % 3], x, 0.3, z)
      o.scale.setScalar((alto - 0.3) * (0.62 + r() * 0.4))
      o.rotation.set(0.12 + r() * 0.55, i * 2.4, 0, "YXZ")
    }
  }
  cuadro(w: number, h: number, x: number, y: number, z: number, pintar: (c: CanvasRenderingContext2D) => void) {
    this.caja(w + 0.05, h + 0.05, 0.03, this.mat("#1c1b1a", 0.5), x, y - h / 2 - 0.025, z + 0.015, 0.004)
    const m = new MeshStandardMaterial({ map: dibujo(512, Math.round((512 * h) / w), pintar), roughness: 0.75 })
    const o = new Mesh(new PlaneGeometry(w, h), m)
    o.position.set(x, y, z + 0.032)
    o.receiveShadow = true
    this.raiz.add(o)
  }
}

const RECETAS: Record<AmbienteId, Receta> = {
  living: {
    pared: "#d8d2c8", fondo: "#a59b8d", piso: { base: [150, 108, 72], tablas: 8, brillo: 0.46 },
    muebles(k) {
      const tela = k.mat("#6f675d", 0.98)
      const claro = k.mat("#cfc6b8", 1)
      const nogal = k.mat("#5a3a24", 0.5)
      // Alfombra
      k.caja(3.5, 0.018, 2.3, k.mat("#b9b0a2", 1), 0, 0, 2.05, 0.008)
      // Sillón contra el fondo
      k.apoyo(3, 1.5, 0, 0.72)
      k.caja(2.5, 0.2, 0.92, tela, 0, 0.12, 0.62, 0.05)
      for (const x of [-0.6, 0.6]) {
        k.caja(1.16, 0.17, 0.8, tela, x, 0.3, 0.68, 0.06)
        k.caja(1.1, 0.42, 0.2, tela, x, 0.42, 0.3, 0.08).rotation.x = -0.14
      }
      for (const x of [-1.32, 1.32]) k.caja(0.2, 0.46, 0.92, tela, x, 0.12, 0.62, 0.07)
      k.caja(0.46, 0.44, 0.15, claro, -0.9, 0.46, 0.5, 0.07, 0.2).rotation.x = -0.3
      k.caja(0.42, 0.4, 0.14, k.mat("#a4583a", 1), 0.98, 0.46, 0.5, 0.07, -0.25).rotation.x = -0.3
      // Mesa ratona
      k.apoyo(1.5, 1.2, 0, 2.05, 0.022)
      k.cilindro(0.52, 0.52, 0.045, nogal, 0, 0.32, 2.05, 48)
      k.cilindro(0.2, 0.28, 0.3, nogal, 0, 0.02, 2.05)
      k.cilindro(0.05, 0.075, 0.2, k.mat("#e8e2d6", 0.35), 0.16, 0.365, 1.95)
      k.caja(0.3, 0.035, 0.22, k.mat("#efeae0", 0.9), -0.16, 0.365, 2.12, 0.004, 0.3)
      k.caja(0.27, 0.03, 0.2, k.mat("#31414a", 0.8), -0.16, 0.4, 2.12, 0.004, 0.1)
      // Butaca
      k.apoyo(1.15, 1.15, 2.3, 2.15)
      k.caja(0.78, 0.17, 0.76, claro, 2.3, 0.27, 2.15, 0.07, -1.05)
      const respaldo = k.caja(0.78, 0.56, 0.17, claro, 2.58, 0.36, 2.0, 0.08, -1.05)
      respaldo.rotation.order = "YXZ"
      respaldo.rotation.x = -0.2
      for (const [x, z] of [[2.05, 2.0], [2.45, 1.8], [2.2, 2.5], [2.6, 2.3]]) k.cilindro(0.013, 0.01, 0.28, nogal, x, 0, z, 10)
      k.planta(-2.75, 0.7, 1.75)
      k.cuadro(1.15, 1.45, 0, 1.75, 0, (c) => {
        const { width: w, height: h } = c.canvas
        c.fillStyle = "#e9e1d3"
        c.fillRect(0, 0, w, h)
        const mano = (color: string, x: number, y: number, rx: number, ry: number, g: number) => { c.fillStyle = color; c.beginPath(); c.ellipse(x * w, y * h, rx * w, ry * h, g, 0, 7); c.fill() }
        mano("#b8643f", 0.64, 0.3, 0.2, 0.16, 0)
        mano("#2f4650", 0.32, 0.66, 0.24, 0.27, 0.4)
        mano("#d8b27a", 0.66, 0.74, 0.26, 0.11, -0.3)
        c.strokeStyle = "#1d1b19"
        c.lineWidth = 5
        c.beginPath()
        c.moveTo(w * 0.16, h * 0.88)
        c.bezierCurveTo(w * 0.35, h * 0.35, w * 0.7, h * 0.7, w * 0.84, h * 0.14)
        c.stroke()
      })
    },
  },
  cocina: {
    pared: "#dedad3", fondo: "#cfc9bf", piso: { base: [166, 158, 147], tablas: 4, brillo: 0.36 },
    muebles(k) {
      const verde = k.mat("#3f4a41", 0.62)
      const roble = k.mat("#a87b4f", 0.55)
      const piedra = k.mat("#ece8e1", 0.22)
      const negro = k.mat("#1a1a1b", 0.4, 0.3)
      // Bajo mesada y alacenas
      k.apoyo(6.6, 1.3, 0, 0.45)
      k.caja(5.6, 0.86, 0.6, verde, 0, 0.06, 0.31, 0.006)
      k.caja(5.66, 0.04, 0.64, piedra, 0, 0.92, 0.33, 0.006)
      k.caja(5.6, 0.62, 0.02, piedra, 0, 0.96, 0.01, 0.004)
      for (let i = -3; i <= 3; i++) k.caja(0.006, 0.84, 0.004, negro, i * 0.7 + 0.35, 0.07, 0.612, 0.001)
      for (const x of [-2.1, -1.4, 1.4, 2.1]) k.caja(0.69, 0.66, 0.34, roble, x, 1.62, 0.18, 0.006)
      k.caja(1.9, 0.035, 0.26, roble, 0, 1.62, 0.14, 0.006)
      const r = azar(5)
      for (let i = 0; i < 9; i++) k.cilindro(0.035 + r() * 0.03, 0.03 + r() * 0.02, 0.1 + r() * 0.13, k.mat(["#e9e3d8", "#8b9a8c", "#c98d5a"][i % 3], 0.5), -0.8 + i * 0.2, 1.655, 0.14, 20)
      k.caja(0.62, 0.015, 0.5, negro, 0.35, 0.96, 0.33, 0.004)
      // Isla
      k.apoyo(3.3, 1.8, 0, 2.05)
      k.caja(2.3, 0.86, 0.72, roble, 0, 0.04, 2, 0.008)
      k.caja(2.55, 0.05, 0.98, piedra, 0, 0.9, 2.05, 0.008)
      k.cilindro(0.19, 0.12, 0.09, k.mat("#c9a27a", 0.6), 0.45, 0.95, 2.0)
      for (const [x, z, c] of [[0.4, 1.97, "#b5432b"], [0.52, 2.03, "#c9702f"], [0.43, 2.08, "#7f9a3e"]] as const) k.pone(new SphereGeometry(0.052, 18, 14), k.mat(c, 0.45), x, 1.055, z)
      k.cilindro(0.045, 0.06, 0.24, k.mat("#dfe6e4", 0.15), -0.6, 0.95, 1.95)
      for (const x of [-0.75, 0, 0.75]) {
        k.apoyo(0.6, 0.6, x, 2.85)
        k.cilindro(0.185, 0.17, 0.045, roble, x, 0.66, 2.85)
        for (const a of [0.8, 2.36, 3.93, 5.5]) {
          const pata = k.cilindro(0.01, 0.01, 0.68, negro, x + Math.cos(a) * 0.15, 0, 2.85 + Math.sin(a) * 0.15, 8)
          pata.rotation.set(-Math.sin(a) * 0.09, 0, Math.cos(a) * 0.09)
        }
        const aro = k.pone(new TorusGeometry(0.165, 0.007, 8, 32), negro, x, 0.24, 2.85)
        aro.rotation.x = NUEVE
      }
      k.planta(3.0, 1.2, 1.45)
    },
  },
  local: {
    pared: "#e5e2dc", fondo: "#8d8f8c", piso: { base: [138, 137, 134], tablas: 2, brillo: 0.32 },
    muebles(k) {
      const negro = k.mat("#1b1b1d", 0.45, 0.4)
      const roble = k.mat("#b08558", 0.55)
      const tonos = ["#c9beb0", "#5e6b66", "#a65a3c", "#e4dccf", "#33424c", "#8f7f6d"]
      const r = azar(17)
      // Estantes del fondo, con ropa doblada
      for (const x of [-1.95, 0, 1.95]) {
        k.apoyo(1.9, 0.8, x, 0.3)
        for (const lado of [-0.82, 0.82]) k.caja(0.025, 2.1, 0.36, negro, x + lado, 0, 0.2, 0.003)
        for (let e = 0; e < 5; e++) {
          k.caja(1.62, 0.03, 0.36, roble, x, 0.12 + e * 0.46, 0.2, 0.004)
          if (e === 4) continue
          for (let i = 0; i < 4; i++) {
            const n = 2 + Math.floor(r() * 4)
            const tono = k.mat(tonos[Math.floor(r() * tonos.length)], 1)
            for (let j = 0; j < n; j++) k.caja(0.31, 0.042, 0.26, tono, x - 0.6 + i * 0.4, 0.152 + e * 0.46 + j * 0.044, 0.21, 0.018, (r() - 0.5) * 0.06)
          }
        }
      }
      // Mesa de exhibición
      k.apoyo(2.6, 1.5, 0, 2.2)
      k.caja(1.9, 0.05, 0.9, roble, 0, 0.78, 2.2, 0.008)
      for (const x of [-0.88, 0.88]) for (const z of [1.82, 2.58]) k.caja(0.035, 0.78, 0.035, negro, x, 0, z, 0.003)
      for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) k.caja(0.27, 0.04, 0.34, k.mat(tonos[(i * 2 + 1) % 6], 1), -0.74 + (i % 3) * 0.33, 0.83 + j * 0.042, 1.98 + Math.floor(i / 3) * 0.42, 0.016)
      k.cilindro(0.085, 0.11, 0.3, k.mat("#e9e4da", 0.4), 0.62, 0.83, 2.2)
      // Perchero
      for (const x of [2.35, 3.15]) k.cilindro(0.013, 0.013, 1.55, negro, x, 0, 2.3, 10)
      k.apoyo(1.2, 0.8, 2.75, 2.3)
      const barral = k.cilindro(0.013, 0.013, 0.82, negro, 2.75, 1.13, 2.3, 10)
      barral.rotation.z = NUEVE
      for (let i = 0; i < 8; i++) k.caja(0.035, 0.86, 0.44, k.mat(tonos[i % 6], 1), 2.42 + i * 0.095, 0.62, 2.3, 0.016, (r() - 0.5) * 0.16)
      k.planta(-2.85, 1.9, 1.6)
    },
  },
  dormitorio: {
    pared: "#dcd7cf", fondo: "#a9a39a", piso: { base: [168, 130, 94], tablas: 8, brillo: 0.5 },
    muebles(k) {
      const lino = k.mat("#d9d1c4", 1)
      const manta = k.mat("#7d5b47", 1)
      const roble = k.mat("#9a7048", 0.55)
      const sabana = k.mat("#efebe4", 1)
      k.caja(3.3, 0.018, 1.9, k.mat("#c4bbad", 1), 1.35, 0, 2.0, 0.008)
      // Cama, con el respaldo a la derecha del riel que baja
      k.apoyo(2.4, 2.7, 1.45, 1.15, 0.022)
      k.caja(1.75, 0.2, 2.05, roble, 1.45, 0.1, 1.12, 0.02)
      k.caja(1.66, 0.26, 2.0, sabana, 1.45, 0.28, 1.12, 0.09)
      k.caja(1.74, 0.13, 1.35, lino, 1.45, 0.45, 1.46, 0.06)
      k.caja(1.77, 0.1, 0.62, manta, 1.45, 0.51, 1.8, 0.045)
      for (let i = 0; i < 6; i++) k.caja(0.31, 0.78, 0.09, lino, 0.62 + i * 0.332, 0.3, 0.07, 0.045)
      for (const x of [1.02, 1.88]) {
        k.caja(0.68, 0.42, 0.17, sabana, x, 0.5, 0.26, 0.08).rotation.x = -0.32
        k.caja(0.5, 0.34, 0.14, x < 1.5 ? manta : lino, x + 0.03, 0.52, 0.42, 0.07).rotation.x = -0.42
      }
      // Mesa de luz, debajo del riel
      k.apoyo(0.75, 0.65, 0.1, 0.25)
      k.caja(0.5, 0.36, 0.38, roble, 0.12, 0.16, 0.21, 0.01)
      k.caja(0.44, 0.012, 0.004, k.mat("#2a211a", 0.6), 0.12, 0.33, 0.402, 0.001)
      k.caja(0.2, 0.03, 0.15, k.mat("#33424c", 0.85), 0.2, 0.52, 0.2, 0.004, 0.25)
      k.caja(0.18, 0.026, 0.14, k.mat("#c2694a", 0.85), 0.2, 0.55, 0.2, 0.004, 0.05)
      k.cilindro(0.035, 0.045, 0.13, k.mat("#e9e4da", 0.35), 0.0, 0.52, 0.2, 24)
      // Cómoda y espejo
      k.apoyo(1.7, 0.95, -2.0, 0.3)
      k.caja(1.45, 0.72, 0.44, roble, -2.0, 0.1, 0.24, 0.01)
      for (const y of [0.33, 0.56]) k.caja(1.41, 0.006, 0.004, k.mat("#2a211a", 0.6), -2.0, y, 0.462, 0.001)
      k.caja(0.006, 0.7, 0.004, k.mat("#2a211a", 0.6), -2.0, 0.11, 0.462, 0.001)
      k.cilindro(0.06, 0.09, 0.27, k.mat("#b9ac99", 0.7), -2.45, 0.82, 0.22)
      k.caja(0.32, 0.035, 0.24, k.mat("#efeae0", 0.9), -1.6, 0.82, 0.24, 0.004, 0.2)
      k.planta(-3.0, 1.0, 1.55)
      k.cuadro(0.95, 0.72, -2.0, 1.62, 0, (c) => {
        const { width: w, height: h } = c.canvas
        const g = c.createLinearGradient(0, 0, 0, h)
        g.addColorStop(0, "#e9dccb")
        g.addColorStop(1, "#d3b394")
        c.fillStyle = g
        c.fillRect(0, 0, w, h)
        for (const [color, y, a] of [["#b98a68", 0.58, 60], ["#8d6550", 0.7, 44], ["#4f463f", 0.84, 30]] as const) {
          c.fillStyle = color
          c.beginPath()
          c.moveTo(0, h)
          for (let x = 0; x <= w; x += 8) c.lineTo(x, y * h + Math.sin(x / 90 + y * 20) * a * 0.5 + Math.sin(x / 37 + y * 9) * a * 0.16)
          c.lineTo(w, h)
          c.fill()
        }
        c.fillStyle = "#c8573a"
        c.beginPath()
        c.arc(w * 0.68, h * 0.3, h * 0.11, 0, 7)
        c.fill()
      })
    },
  },
}

export function armarAmbiente(id: AmbienteId): AmbienteArmado {
  const receta = RECETAS[id]
  const k = new Taller()
  const { ancho, alto } = AMBIENTE
  const plano = (w: number, h: number, m: MeshStandardMaterial, lugar: Vector3, rx: number, ry: number) => {
    const o = new Mesh(new PlaneGeometry(w, h), m)
    o.position.copy(lugar)
    o.rotation.set(rx, ry, 0)
    o.receiveShadow = true
    k.raiz.add(o)
  }
  const pintura = (color: string, repite: number, lados: Parameters<typeof rincones>[0]) => {
    const map = revoque(238, 0.035)
    // En espejo no se nota dónde empieza de nuevo.
    map.wrapS = map.wrapT = MirroredRepeatWrapping
    map.repeat.set(repite, 1)
    return new MeshStandardMaterial({ color, map, roughness: 0.93, aoMap: rincones(lados), aoMapIntensity: 1 })
  }
  const piso = madera(receta.piso.base, receta.piso.tablas)
  piso.repeat.set(ancho / 2.4, FONDO / 2.4)
  plano(ancho, FONDO, new MeshStandardMaterial({ map: piso, roughness: receta.piso.brillo, aoMap: rincones({ arriba: true, izq: true, der: true }) }), new Vector3(0, 0, FONDO / 2), -NUEVE, 0)
  plano(ancho, FONDO, pintura("#f1eee8", 2, { abajo: true, izq: true, der: true }), new Vector3(0, alto, FONDO / 2), NUEVE, 0)
  plano(ancho, alto, pintura(receta.fondo, 2, { arriba: true, abajo: true, izq: true, der: true }), new Vector3(0, alto / 2, 0), 0, 0)
  plano(FONDO, alto, pintura(receta.pared, 3, { arriba: true, abajo: true, der: true }), new Vector3(-ancho / 2, alto / 2, FONDO / 2), 0, NUEVE)
  plano(FONDO, alto, pintura(receta.pared, 3, { arriba: true, abajo: true, izq: true }), new Vector3(ancho / 2, alto / 2, FONDO / 2), 0, -NUEVE)
  // Zócalo
  const zocalo = k.mat("#efece6", 0.6)
  k.caja(ancho, 0.08, 0.012, zocalo, 0, 0, 0.006, 0.002)
  for (const s of [-1, 1]) k.caja(0.012, 0.08, FONDO, zocalo, s * (ancho / 2 - 0.006), 0, FONDO / 2, 0.002)
  receta.muebles(k)
  return {
    raiz: k.raiz,
    dispose() {
      k.raiz.traverse((o) => {
        if (!(o instanceof Mesh)) return
        o.geometry.dispose()
        const m = o.material as MeshStandardMaterial
        m.map?.dispose()
        m.aoMap?.dispose()
        m.dispose()
      })
    },
  }
}

/** Halo alrededor de lo que brilla. */
export const texturaHalo = () => dibujo(128, 128, (c) => {
  const g = c.createRadialGradient(64, 64, 0, 64, 64, 64)
  g.addColorStop(0, "rgba(255,255,255,.9)")
  g.addColorStop(0.16, "rgba(255,255,255,.34)")
  g.addColorStop(0.45, "rgba(255,255,255,.08)")
  g.addColorStop(1, "rgba(255,255,255,0)")
  c.fillStyle = g
  c.fillRect(0, 0, 128, 128)
})
export const SUMAR = AdditiveBlending
