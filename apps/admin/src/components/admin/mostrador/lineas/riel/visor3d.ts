// Una pieza sola, a escala, para darla vuelta y mirarla de cerca. Al encenderla el fondo se oscurece:
// así se ve cómo es la luz y no sólo la pieza.

import {
  ACESFilmicToneMapping, Box3, Color, DirectionalLight, DoubleSide, Group, MathUtils, Mesh,
  MeshStandardMaterial, PerspectiveCamera, PMREMGenerator, Scene, Sphere, Sprite, SpriteMaterial, Vector3, WebGLRenderer, type Object3D,
} from "three"
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js"
import type { Pieza } from "./armado"
import { SUMAR, texturaHalo } from "./ambientes"
import { armarCuerpo, armarFuente, armarPerfil, type CuerpoArmado } from "./cuerpos"
import { colorDe, conoDeLuz } from "./escena3d"

export interface CuadroVisor {
  pieza: Pieza
  prendido: boolean
  nivel: number
  kelvin: number
  inclina: number
  giro: number
}

const rad = MathUtils.degToRad
const APAGADO = new Color("#f0efec")
const PRENDIDO = new Color("#1c1b1e")
/** Desde abajo y de costado: es como se ve una luz puesta en el techo, y se ve la óptica. */
const VISTA = { giro: 0.62, alto: -0.36, lejos: 1 }
/** Lo que se inclina arranca apuntando hacia quien mira, para que se vea de dónde sale la luz. */
const DE_FRENTE = Math.PI + 0.62
/** Cada cuánto se reparte el brillo de una pieza larga, en metros. */
const CADA = 0.045
const LARGAS = ["difuso", "panal", "focal", "tubo"]
const CUANTOS_EN_TUBO = 18

export class Visor3D {
  private render: WebGLRenderer
  private escena = new Scene()
  private camara = new PerspectiveCamera(28, 1, 0.01, 20)
  private pieza = new Group()
  private cuerpo: CuerpoArmado | null = null
  private clave = ""
  private forma = ""
  private halo = texturaHalo()
  private halos: { luz: Sprite; fuerza: number }[] = []
  private conos: { luz: ReturnType<typeof conoDeLuz>; fuerza: number }[] = []
  private esfera = new Sphere(new Vector3(), 0.2)
  private llave = new DirectionalLight("#fffaf2", 2.2)
  private contra = new DirectionalLight("#e6eeff", 1.6)
  private mats = {
    negro: new MeshStandardMaterial({ color: "#1a1b1d", roughness: 0.4, metalness: 0.3 }),
    blanco: new MeshStandardMaterial({ color: "#f5f4f1", roughness: 0.42, metalness: 0.02 }),
    oscuro: new MeshStandardMaterial({ color: "#0b0b0c", roughness: 0.6, side: DoubleSide }),
    espejo: new MeshStandardMaterial({ color: "#d8d5cf", roughness: 0.16, metalness: 1, side: DoubleSide, flatShading: true }),
    opal: new MeshStandardMaterial({ color: "#eeece7", roughness: 0.38 }),
    punto: new MeshStandardMaterial({ color: "#c98f4a", roughness: 0.35, metalness: 0.5 }),
  }
  private cuadro: CuadroVisor | null = null
  private fuerza = 0
  private vista = { giro: -1.5, alto: -0.1, lejos: 1.25 }
  private meta = { ...VISTA }
  private dedos = new Map<number, { x: number; y: number }>()
  private ancho = 0
  private pedido = 0
  private antes = 0
  private quieto = window.matchMedia("(prefers-reduced-motion: reduce)").matches
  private soltar = new AbortController()

  constructor(private lienzo: HTMLCanvasElement) {
    this.render = new WebGLRenderer({ canvas: lienzo, antialias: true })
    this.render.toneMapping = ACESFilmicToneMapping
    const pmrem = new PMREMGenerator(this.render)
    this.escena.environment = pmrem.fromScene(new RoomEnvironment(), 0.03).texture
    pmrem.dispose()
    this.llave.position.set(-1.2, 1.6, 2)
    this.contra.position.set(1.8, -0.4, -1.6)
    this.escena.add(this.pieza, this.llave, this.contra)
    if (this.quieto) this.vista = { ...VISTA }
    this.escuchar()
    this.medir()
  }

  pintar(c: CuadroVisor) {
    this.cuadro = c
    const clave = JSON.stringify(c.pieza)
    if (clave !== this.clave) {
      this.clave = clave
      this.armar(c.pieza)
    }
    if (this.cuerpo?.giro) this.cuerpo.giro.rotation.y = rad(c.giro)
    if (this.cuerpo?.inclina) this.cuerpo.inclina.rotation.x = rad(c.inclina)
    this.pedir()
  }

  private armar(p: Pieza) {
    this.vaciar()
    this.cuerpo = p.que === "luz" ? armarCuerpo(p.tipo, p.color, this.mats, true) : null
    const raiz: Object3D = this.cuerpo?.raiz ?? (p.que === "perfil" ? armarPerfil(p.sistema, p.color, this.mats) : p.que === "fuente" ? armarFuente(p.w, p.color, this.mats) : new Group())
    this.pieza.add(raiz)
    new Box3().setFromObject(raiz).getBoundingSphere(this.esfera)
    if (p.que !== "luz" || !this.cuerpo) return
    // Entre variantes de la misma pieza se conserva cómo la dejó quien la mira.
    if (p.tipo.cuerpo !== this.forma) {
      this.forma = p.tipo.cuerpo
      this.meta.giro = this.cuerpo.inclina && p.tipo.cuerpo !== "esfera-opal" ? DE_FRENTE : VISTA.giro
      this.vista.giro = this.meta.giro - (this.quieto ? 0 : 2)
      // Un módulo es una barra lisa de costado: lo que lo distingue está en la cara de abajo.
      this.meta.alto = LARGAS.includes(p.tipo.cuerpo) ? -0.72 : VISTA.alto
      if (this.quieto) this.vista.alto = this.meta.alto
    }
    if (p.tipo.cuerpo === "flexible") return this.brillarTubo(raiz)
    // Una pieza larga alumbra en todo su largo, no desde un punto en el medio.
    const larga = LARGAS.includes(p.tipo.cuerpo)
    const n = larga ? Math.max(3, Math.round(p.tipo.medida / CADA)) : 1
    const lugares = Array.from({ length: n }, (_, i) => (larga ? ((i + 0.5) / n - 0.5) * p.tipo.medida * 0.94 : 0))
    for (const boca of this.cuerpo.bocas) for (const x of lugares) {
      this.brillo(boca, new Vector3(x, 0, 0), larga ? 0.13 : this.cuerpo.difusa ? this.esfera.radius * 2.6 : 0.09, larga ? 0.26 : 0.6)
      if (this.cuerpo.difusa || p.tipo.haz > 60) continue
      const luz = conoDeLuz(p.tipo.haz, 0.5)
      luz.position.x = x
      boca.add(luz)
      this.conos.push({ luz, fuerza: larga ? 0.5 / Math.sqrt(n) / 2 : 0.34 })
    }
  }

  private brillo(padre: Object3D, donde: Vector3, medida: number, fuerza: number) {
    const luz = new Sprite(new SpriteMaterial({ map: this.halo, blending: SUMAR, transparent: true, depthWrite: false }))
    luz.scale.setScalar(medida)
    luz.position.copy(donde)
    padre.add(luz)
    this.halos.push({ luz, fuerza })
  }

  /** El resplandor sigue la curva del tubo. */
  private brillarTubo(raiz: Object3D) {
    const lugares: [Object3D, Vector3][] = []
    raiz.traverse((o) => {
      if (!(o instanceof Mesh) || o.material !== this.mats.opal) return
      const puntos = o.geometry.getAttribute("position")
      for (let i = 0; i < CUANTOS_EN_TUBO; i++) {
        const v = new Vector3().fromBufferAttribute(puntos, Math.floor(((i + 0.5) / CUANTOS_EN_TUBO) * puntos.count))
        lugares.push([o, v])
      }
    })
    for (const [o, v] of lugares) this.brillo(o, v, 0.2, 0.2)
  }

  private vaciar() {
    this.pieza.traverse((o) => { if (o instanceof Mesh) o.geometry.dispose() })
    this.halos.forEach((h) => h.luz.material.dispose())
    this.conos.forEach((k) => k.luz.material.dispose())
    this.halos = []
    this.conos = []
    this.pieza.clear()
  }

  private pedir = () => { if (!this.pedido) this.pedido = requestAnimationFrame(this.cuadroNuevo) }

  private cuadroNuevo = (ahora: number) => {
    this.pedido = 0
    const c = this.cuadro
    if (!c || this.lienzo.clientWidth === 0) return
    const paso = Math.min(0.05, (ahora - this.antes) / 1000)
    this.antes = ahora
    let sigue = false
    for (const k of ["giro", "alto", "lejos"] as const) {
      const d = this.meta[k] - this.vista[k]
      if (Math.abs(d) < 0.0006 || this.quieto) this.vista[k] = this.meta[k]
      else { this.vista[k] += d * Math.min(1, paso * (this.dedos.size > 0 ? 18 : 4.5)); sigue = true }
    }
    const meta = c.prendido && c.pieza.que === "luz" ? c.nivel : 0
    if (Math.abs(meta - this.fuerza) > 0.004 && !this.quieto) { this.fuerza += (meta - this.fuerza) * Math.min(1, paso * 9); sigue = true }
    else this.fuerza = meta
    const f = this.fuerza
    // El ambiente se apaga enseguida, aunque la luz esté regulada baja.
    const noche = Math.min(1, f * 2.5)
    this.escena.background = new Color().lerpColors(APAGADO, PRENDIDO, noche)
    this.escena.environmentIntensity = 0.85 - noche * 0.5
    this.llave.intensity = 2.2 - noche * 1.7
    this.contra.intensity = 1.6 - noche * 0.4

    const tono = colorDe(c.kelvin)
    const esLuz = c.pieza.que === "luz"
    this.mats.opal.emissive.copy(tono)
    this.mats.opal.emissiveIntensity = f * 1.9
    this.mats.punto.color.set(esLuz ? "#e9d9a8" : "#c98f4a")
    this.mats.punto.emissive.copy(tono)
    this.mats.punto.emissiveIntensity = esLuz ? f * 8 : 0
    this.mats.espejo.emissive.copy(tono)
    this.mats.espejo.emissiveIntensity = esLuz ? f * 0.55 : 0
    for (const { luz, fuerza } of this.halos) { luz.material.color.copy(tono); luz.material.opacity = f * fuerza; luz.visible = f > 0.01 }
    for (const { luz, fuerza } of this.conos) { luz.visible = f > 0.01; luz.material.uniforms.color.value.copy(tono); luz.material.uniforms.fuerza.value = f * fuerza }

    const { giro, alto, lejos } = this.vista
    // Que entre entera también si el lienzo es más angosto que alto.
    const mitad = rad(this.camara.fov / 2)
    const angosto = Math.min(1, this.camara.aspect)
    const d = (this.esfera.radius / Math.sin(Math.atan(Math.tan(mitad) * angosto))) * 1.08 * lejos
    const o = this.esfera.center
    this.camara.position.set(o.x + Math.sin(giro) * Math.cos(alto) * d, o.y + Math.sin(alto) * d, o.z + Math.cos(giro) * Math.cos(alto) * d)
    this.camara.lookAt(o)
    this.render.render(this.escena, this.camara)
    if (sigue) this.pedir()
  }

  medir() {
    const { clientWidth: w, clientHeight: h } = this.lienzo
    if (w === 0 || h === 0) return
    this.render.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.render.setSize(w, h, false)
    this.camara.aspect = w / h
    this.camara.updateProjectionMatrix()
    this.pedir()
  }

  private escuchar() {
    const { signal } = this.soltar
    const l = this.lienzo
    const separacion = () => {
      const [a, b] = [...this.dedos.values()]
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
    }
    l.addEventListener("pointerdown", (e) => {
      l.setPointerCapture(e.pointerId)
      this.dedos.set(e.pointerId, { x: e.clientX, y: e.clientY })
      this.ancho = separacion()
    }, { signal })
    l.addEventListener("pointermove", (e) => {
      const dedo = this.dedos.get(e.pointerId)
      if (!dedo) return
      const [dx, dy] = [e.clientX - dedo.x, e.clientY - dedo.y]
      dedo.x = e.clientX
      dedo.y = e.clientY
      if (this.dedos.size === 2) {
        const s = separacion()
        if (this.ancho > 0 && s > 20) this.acercar(this.ancho / s)
        this.ancho = s
        return
      }
      this.meta.giro -= dx * 0.009
      this.meta.alto = MathUtils.clamp(this.meta.alto + dy * 0.007, -1.45, 1.45)
      this.pedir()
    }, { signal })
    const fin = (e: PointerEvent) => { this.dedos.delete(e.pointerId); this.ancho = separacion() }
    l.addEventListener("pointerup", fin, { signal })
    l.addEventListener("pointercancel", fin, { signal })
    l.addEventListener("wheel", (e) => { e.preventDefault(); this.acercar(Math.exp(e.deltaY * 0.0012)) }, { passive: false, signal })
    l.addEventListener("keydown", (e) => {
      const g = { ArrowLeft: [-0.3, 0], ArrowRight: [0.3, 0], ArrowUp: [0, 0.2], ArrowDown: [0, -0.2] }[e.key]
      if (!g) return
      e.preventDefault()
      this.meta.giro += g[0]
      this.meta.alto = MathUtils.clamp(this.meta.alto + g[1], -1.45, 1.45)
      this.pedir()
    }, { signal })
    l.addEventListener("webglcontextlost", (e) => e.preventDefault(), { signal })
    l.addEventListener("webglcontextrestored", this.pedir, { signal })
  }

  private acercar(por: number) {
    this.meta.lejos = MathUtils.clamp(this.meta.lejos * por, 0.28, 1.6)
    this.pedir()
  }

  dispose() {
    this.soltar.abort()
    cancelAnimationFrame(this.pedido)
    this.vaciar()
    Object.values(this.mats).forEach((m) => m.dispose())
    this.halo.dispose()
    this.escena.environment?.dispose()
    this.render.dispose()
  }
}
