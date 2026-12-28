// La escena del armador: el riel, las luces puestas y el ambiente. No sabe de precios ni de React:
// recibe qué hay que mostrar y avisa qué se tocó. Dibuja sólo cuando algo cambia.

import {
  ACESFilmicToneMapping, Color, DirectionalLight, Group, HemisphereLight, MathUtils, Mesh,
  MeshStandardMaterial, PCFSoftShadowMap, PerspectiveCamera, PMREMGenerator, Scene,
  SpotLight, Vector3, WebGLRenderer, type Texture,
} from "three"
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js"
import { AMBIENTE, tramosDe, type AmbienteId, type Armado, type TipoLuz, type Tramo } from "@/lib/mostrador/riel"
import { armarAmbiente, texturaHalo, type AmbienteArmado } from "./ambientes"
import { enFoco, Haces, repartir } from "./haces"
import { Aros, avanzar, colorDe, encender, enOrden, luzTocada, marcarCortes, materialesRiel, ponerLuces, rayoDesde, rielTocado, soltar, tenderRiel, vaciar, type Puesta, type Salida } from "./montaje"

export interface Cuadro {
  armado: Armado
  tipos: TipoLuz[]
  ambiente: AmbienteId
  prendido: boolean
  /** 0 a 1. */
  nivel: number
  kelvin: number
  dia: boolean
  /** Las que se están señalando. */
  marcadas: string[]
  /** Dónde se separa una línea eléctrica de la otra. */
  cortes: { tramo: number; en: number }[]
  /** Mirar la luz de cerca en vez del ambiente entero. */
  cerca?: boolean
}

export interface AvisosRiel {
  /** Se tocó una luz, o un lugar vacío (null). */
  onElegir: (id: string | null) => void
  onArrastrar: (id: string, tramo: number, en: number) => void
  /** Se tocó el riel donde no hay luz. */
  onRiel: (tramo: number, en: number) => void
}

/** Las que además dan sombra; el resto ilumina igual pero sin proyectarla. */
const CON_SOMBRA = 8
const DEDO = 7
const rad = MathUtils.degToRad

export class EscenaRiel {
  private render: WebGLRenderer
  private escena = new Scene()
  private camara = new PerspectiveCamera(58, 1, 0.05, 30)
  private hemis = new HemisphereLight(0xffffff, 0xffffff, 0)
  private noche = new HemisphereLight(0x8fa6d8, 0x2a2a35, 0.12)
  private cielo = new HemisphereLight(0xffffff, 0xd8c8b4, 0)
  private sol = new DirectionalLight(0xfff4e2, 0)
  private focos: SpotLight[] = []
  private haces = new Haces()
  private riel = new Group()
  private cortes = new Group()
  private tramos: Tramo[] = []
  private base = 0
  private claveRiel = ""
  private ambiente: { id: AmbienteId; armado: AmbienteArmado } | null = null
  private puestas = new Map<string, Puesta>()
  private halo: Texture
  private aros = new Aros(this.escena)
  private mats = materialesRiel()
  private cuadro: Cuadro | null = null
  private pedido = 0
  private antes = 0
  /** El cuadro anterior dejó una animación a medias. */
  private seguido = false
  private lentos = 0
  private calidad = 0
  private quieto: boolean
  // La vista: gira alrededor de un punto del ambiente.
  private mira = new Vector3(0, 1.5, 1.4)
  private vista = { giro: 0, alto: 0, lejos: 4.6 }
  private meta = { giro: 0, alto: 0, lejos: 4.6 }
  private dedos = new Map<number, { x: number; y: number }>()
  private gesto: { tipo: "nada" | "girar" | "luz" | "pellizco"; id?: string; x: number; y: number; movio: boolean; lejos: number; ancho: number } | null = null
  private soltar = new AbortController()

  constructor(private lienzo: HTMLCanvasElement, private avisos: AvisosRiel) {
    this.render = new WebGLRenderer({ canvas: lienzo, antialias: true, powerPreference: "high-performance" })
    this.render.toneMapping = ACESFilmicToneMapping
    this.render.toneMappingExposure = 1.05
    this.render.shadowMap.enabled = true
    this.render.shadowMap.type = PCFSoftShadowMap
    this.render.shadowMap.autoUpdate = false
    this.quieto = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    this.escena.background = new Color("#0b0b0d")
    const pmrem = new PMREMGenerator(this.render)
    this.escena.environment = pmrem.fromScene(new RoomEnvironment(), 0.05).texture
    this.escena.environmentIntensity = 0.05
    pmrem.dispose()
    this.sol.position.set(-3, 5, 8)
    this.escena.add(this.hemis, this.noche, this.cielo, this.sol, this.riel, this.cortes)
    for (let i = 0; i < CON_SOMBRA; i++) {
      const f = new SpotLight(0xffffff, 0, 0, 0.8, 0.9, 2)
      f.castShadow = true
      f.shadow.mapSize.set(512, 512)
      f.shadow.camera.near = 0.12
      f.shadow.camera.far = 8
      f.shadow.bias = -0.0006
      f.shadow.normalBias = 0.02
      f.shadow.radius = 5
      this.focos.push(f)
      this.escena.add(f, f.target)
    }
    this.halo = texturaHalo()
    this.escuchar()
    this.medir()
  }

  // ── Qué se muestra ────────────────────────────────────────────────────────────

  pintar(c: Cuadro) {
    const antes = this.cuadro
    this.cuadro = c
    if (this.ambiente?.id !== c.ambiente) {
      if (this.ambiente) { this.escena.remove(this.ambiente.armado.raiz); this.ambiente.armado.dispose() }
      this.ambiente = { id: c.ambiente, armado: armarAmbiente(c.ambiente) }
      this.ambiente.armado.raiz.traverse((o) => { if (o instanceof Mesh && o.material instanceof MeshStandardMaterial) this.haces.llegarA(o.material) })
      this.escena.add(this.ambiente.armado.raiz)
    }
    const { sistema, color, montaje, forma, a, b } = c.armado
    const clave = [sistema, color, montaje, forma, a, b].join()
    if (clave !== this.claveRiel) {
      this.claveRiel = clave
      this.tramos = tramosDe(c.armado)
      this.base = tenderRiel(this.riel, c.armado, this.tramos, this.mats)
      if (antes?.armado.forma !== forma || antes.ambiente !== c.ambiente) this.encuadrar(antes === null)
    }
    ponerLuces(this.puestas, c, { escena: this.escena, tramos: this.tramos, base: this.base, mats: this.mats, brillo: this.halo, ya: this.antes === 0 || this.quieto })
    marcarCortes(this.cortes, c.cortes, this.tramos, this.base, this.aros.material)
    if (antes && antes.prendido !== c.prendido) enOrden(this.puestas, c.prendido)
    this.render.shadowMap.needsUpdate = true
    this.pedir()
  }

  // ── Dibujar ───────────────────────────────────────────────────────────────────

  private pedir = () => { if (!this.pedido) this.pedido = requestAnimationFrame(this.cuadroNuevo) }

  private cuadroNuevo = (ahora: number) => {
    this.pedido = 0
    const c = this.cuadro
    if (!c || this.lienzo.clientWidth === 0) return
    const primero = this.antes === 0
    // Tras una pausa arranca de cero; en medio de una animación avanza lo que pasó, aunque el dispositivo sea lento.
    const paso = this.seguido ? Math.min(0.25, (ahora - this.antes) / 1000) : 1 / 60
    if (this.seguido) this.vigilar((ahora - this.antes) / 1000)
    this.antes = ahora
    let sigue = false

    // Vista
    for (const k of ["giro", "alto", "lejos"] as const) {
      const d = this.meta[k] - this.vista[k]
      if (Math.abs(d) < 0.0008 || this.quieto) this.vista[k] = this.meta[k]
      else { this.vista[k] += d * Math.min(1, paso * 9); sigue = true }
    }
    const { giro, alto, lejos } = this.vista
    this.camara.position.set(this.mira.x + Math.sin(giro) * Math.cos(alto) * lejos, this.mira.y + Math.sin(alto) * lejos, this.mira.z + Math.cos(giro) * Math.cos(alto) * lejos)
    this.camara.position.x = MathUtils.clamp(this.camara.position.x, -AMBIENTE.ancho / 2 + 0.25, AMBIENTE.ancho / 2 - 0.25)
    this.camara.position.y = MathUtils.clamp(this.camara.position.y, 0.35, AMBIENTE.alto - 0.2)
    this.camara.lookAt(this.mira)

    // Luces: caen en su lugar, se encienden y se apagan.
    const tono = colorDe(c.kelvin)
    const todas: Salida[] = []
    let total = 0
    for (const p of this.puestas.values()) {
      const { movio, sigue: falta } = avanzar(p, c.prendido ? c.nivel : 0, paso, this.quieto)
      if (movio) this.render.shadowMap.needsUpdate = true
      if (falta) sigue = true
      encender(p, tono, this.camara, c.dia ? { halo: 0.3, aire: 0.03 } : { halo: 0.8, aire: 0.17 })
      total += p.tipo.w * p.fuerza
      todas.push(...p.salidas)
    }
    // Se reparte entre todas, encendidas o no: así ninguna cambia de lugar mientras se prenden.
    const { con, sin } = repartir(todas, CON_SOMBRA)
    this.focos.forEach((f, i) => enFoco(f, con[i]?.haz, tono))
    this.camara.updateMatrixWorld()
    this.haces.poner(sin.flatMap((x) => (x.haz.intensidad > 0 ? [x.haz] : [])), tono, this.camara)
    this.hemis.color.copy(tono)
    this.hemis.groundColor.copy(tono).lerp(new Color("#c79a6e"), 0.3)
    this.hemis.intensity = 1.15 * (1 - Math.exp(-total / 80))
    this.noche.intensity = c.dia ? 0 : 0.16
    this.cielo.intensity += ((c.dia ? 1.9 : 0) - this.cielo.intensity) * (primero || this.quieto ? 1 : Math.min(1, paso * 6))
    if (Math.abs((c.dia ? 1.9 : 0) - this.cielo.intensity) > 0.01) sigue = true
    this.sol.intensity = this.cielo.intensity * 0.5
    this.escena.environmentIntensity = 0.04 + this.cielo.intensity * 0.12 + this.hemis.intensity * 0.12

    this.aros.poner(c.marcadas.flatMap((id) => this.puestas.get(id) ?? []), this.camara)

    this.render.render(this.escena, this.camara)
    this.seguido = sigue || !!this.gesto?.movio
    if (this.seguido) this.pedir()
  }

  /** Si la tablet no da, baja la definición y después las sombras. */
  private vigilar(paso: number) {
    // Una pausa larga es de la pestaña (en segundo plano), no de la tablet.
    if (paso > 0.5) return
    this.lentos = paso > 1 / 24 ? this.lentos + 1 : Math.max(0, this.lentos - 0.5)
    if (this.lentos < 14 || this.calidad >= 3) return
    this.lentos = 0
    this.calidad += 1
    if (this.calidad === 2) this.focos.forEach((f, i) => { f.castShadow = i < 3 })
    if (this.calidad === 3) this.focos.forEach((f) => { f.castShadow = false })
    this.medir()
  }

  medir() {
    const { clientWidth: w, clientHeight: h } = this.lienzo
    if (w === 0 || h === 0) return
    this.render.setPixelRatio(Math.min(window.devicePixelRatio, [1.75, 1.25, 1, 0.85][this.calidad]))
    this.render.setSize(w, h, false)
    this.camara.aspect = w / h
    // Que siempre entre el ancho del ambiente, también en una pantalla angosta.
    const horizontal = 2 * Math.atan(Math.tan(rad(34)) / this.camara.aspect)
    this.camara.fov = MathUtils.clamp(MathUtils.radToDeg(horizontal), this.cuadro?.cerca ? 58 : 50, 70)
    this.camara.updateProjectionMatrix()
    this.pedir()
  }

  private encuadrar(ya: boolean) {
    const f = this.cuadro?.armado.forma
    this.mira.set(0, 1.52, 1.2)
    if (this.cuadro?.cerca) {
      this.mira.set(0, 1.78, 0.7)
      this.meta = { giro: 0.42, alto: -0.1, lejos: 3.3 }
    } else this.meta = { giro: f === "recta" ? 0.2 : f === "pared" ? 0.34 : f === "ele" ? -0.26 : 0.16, alto: -0.06, lejos: 5 }
    if (ya) this.vista = { ...this.meta }
  }

  // ── Tocar ─────────────────────────────────────────────────────────────────────

  private luzEn = (x: number, y: number) => luzTocada(rayoDesde(this.lienzo, this.camara, x, y), this.puestas)
  private rielEn = (x: number, y: number) => rielTocado(rayoDesde(this.lienzo, this.camara, x, y), this.tramos, this.base)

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
      if (this.dedos.size === 2) {
        this.gesto = { tipo: "pellizco", x: 0, y: 0, movio: true, lejos: this.meta.lejos, ancho: separacion() }
        return
      }
      const id = this.luzEn(e.clientX, e.clientY)
      this.gesto = { tipo: id ? "luz" : "nada", id: id ?? undefined, x: e.clientX, y: e.clientY, movio: false, lejos: 0, ancho: 0 }
    }, { signal })
    l.addEventListener("pointermove", (e) => {
      const dedo = this.dedos.get(e.pointerId)
      if (!dedo || !this.gesto) {
        if (e.pointerType === "mouse") l.style.cursor = this.luzEn(e.clientX, e.clientY) ? "grab" : (this.rielEn(e.clientX, e.clientY)?.lejos ?? 1) < 0.07 ? "copy" : "default"
        return
      }
      const [dx, dy] = [e.clientX - dedo.x, e.clientY - dedo.y]
      dedo.x = e.clientX
      dedo.y = e.clientY
      const g = this.gesto
      if (g.tipo === "pellizco") {
        if (this.dedos.size === 2 && g.ancho > 0) this.meta.lejos = MathUtils.clamp((g.lejos * g.ancho) / Math.max(20, separacion()), 1.8, 5.6)
        return this.pedir()
      }
      if (!g.movio) {
        if (Math.hypot(e.clientX - g.x, e.clientY - g.y) < DEDO) return
        g.movio = true
        if (g.tipo === "nada") g.tipo = "girar"
        else this.avisos.onElegir(g.id!)
      }
      if (g.tipo === "girar") {
        this.meta.giro = MathUtils.clamp(this.meta.giro - dx * 0.0042, -0.95, 0.95)
        this.meta.alto = MathUtils.clamp(this.meta.alto + dy * 0.0032, -0.24, 0.2)
      } else {
        const r = this.rielEn(e.clientX, e.clientY)
        if (r) this.avisos.onArrastrar(g.id!, r.tramo, r.en)
      }
      this.pedir()
    }, { signal })
    const fin = (e: PointerEvent) => {
      this.dedos.delete(e.pointerId)
      const g = this.gesto
      if (this.dedos.size > 0) return
      this.gesto = null
      if (!g || g.movio || e.type === "pointercancel") return
      if (g.tipo === "luz") return this.avisos.onElegir(g.id!)
      const r = this.rielEn(e.clientX, e.clientY)
      if (r && r.lejos < 0.12) this.avisos.onRiel(r.tramo, r.en)
      else this.avisos.onElegir(null)
    }
    l.addEventListener("pointerup", fin, { signal })
    l.addEventListener("pointercancel", fin, { signal })
    l.addEventListener("wheel", (e) => {
      e.preventDefault()
      this.meta.lejos = MathUtils.clamp(this.meta.lejos * Math.exp(e.deltaY * 0.0012), 1.8, 5.6)
      this.pedir()
    }, { passive: false, signal })
    l.addEventListener("webglcontextlost", (e) => e.preventDefault(), { signal })
    l.addEventListener("webglcontextrestored", () => { this.render.shadowMap.needsUpdate = true; this.pedir() }, { signal })
  }

  dispose() {
    this.soltar.abort()
    cancelAnimationFrame(this.pedido)
    for (const p of this.puestas.values()) soltar(p)
    this.puestas.clear()
    vaciar(this.riel)
    vaciar(this.cortes)
    this.ambiente?.armado.dispose()
    this.halo.dispose()
    this.aros.dispose()
    this.haces.dispose()
    this.escena.environment?.dispose()
    this.focos.forEach((f) => f.dispose())
    this.render.dispose()
  }
}
