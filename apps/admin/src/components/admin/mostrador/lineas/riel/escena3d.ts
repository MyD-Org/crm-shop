// La escena del armador: el riel, las luces puestas y el ambiente. No sabe de precios ni de React:
// recibe qué hay que mostrar y avisa qué se tocó. Dibuja sólo cuando algo cambia.

import {
  ACESFilmicToneMapping, Color, ConeGeometry, DirectionalLight, DoubleSide, Group, HemisphereLight, MathUtils, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, PCFSoftShadowMap, PerspectiveCamera, PMREMGenerator, Raycaster, RingGeometry, Scene,
  ShaderMaterial, SpotLight, Sprite, SpriteMaterial, Vector2, Vector3, WebGLRenderer, type Object3D, type Texture,
} from "three"
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js"
import { AMBIENTE, tramosDe, type AmbienteId, type Armado, type TipoLuz, type Tramo } from "@/lib/mostrador/riel"
import { armarAmbiente, SUMAR, texturaHalo, type AmbienteArmado } from "./ambientes"
import { seInclina } from "./armado"
import { armarCuerpo, caja, orientacion, type CuerpoArmado } from "./cuerpos"
import { enFoco, Haces, repartir, type Haz } from "./haces"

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

/** El resplandor se acerca a la cámara (y se achica igual, así se ve del mismo tamaño): si no, el techo lo corta. */
const HALO_ADELANTE = 0.25
/** Las que además dan sombra; el resto ilumina igual pero sin proyectarla. */
const CON_SOMBRA = 8
const G = 1.35
const DEDO = 7
const rad = MathUtils.degToRad

/** De blanco cálido a blanco frío, suavizado: el ojo se acostumbra y no lo ve naranja. */
export function colorDe(k: number): Color {
  const t = MathUtils.clamp((k - 2000) / 3500, 0, 1)
  const puntos: [number, string][] = [[0, "#ffb878"], [0.2, "#ffd9b0"], [0.55, "#fff0e0"], [0.8, "#f4f7ff"], [1, "#dde8ff"]]
  const i = Math.max(1, puntos.findIndex(([x]) => x >= t))
  const [a, b] = [puntos[i - 1], puntos[i]]
  return new Color(a[1]).lerp(new Color(b[1]), (t - a[0]) / (b[0] - a[0]))
}

/** Un lugar por donde sale luz: la doble tiene dos. */
interface Salida {
  boca: Object3D
  halo: Sprite
  cono: Mesh<ConeGeometry, ShaderMaterial> | null
  haz: Haz
  orientable: boolean
}

interface Puesta {
  id: string
  tipo: TipoLuz
  clave: string
  cuerpo: CuerpoArmado
  opal: MeshStandardMaterial
  punto: MeshStandardMaterial
  salidas: Salida[]
  zona: Mesh
  destino: Vector3
  normal: Vector3
  /** Cuánto le falta para tocar el riel, en metros. */
  falta: number
  velocidad: number
  fuerza: number
  /** Demora para encenderse, en segundos. */
  espera: number
}

const VERTICE = `varying vec3 vN; varying vec3 vV; varying float vL;
void main(){ vec4 p = modelViewMatrix * vec4(position,1.); vN = normalize(normalMatrix*normal); vV = normalize(-p.xyz); vL = uv.y; gl_Position = projectionMatrix * p; }`
const FRAGMENTO = `uniform vec3 color; uniform float fuerza; varying vec3 vN; varying vec3 vV; varying float vL;
void main(){ float borde = pow(abs(dot(vN, vV)), 1.8); gl_FragColor = vec4(color, borde * pow(vL, 2.6) * fuerza); }`

/** El haz que se ve en el aire: más fuerte en la boca, se pierde hacia abajo. */
export function conoDeLuz(haz: number, alto: number): Mesh<ConeGeometry, ShaderMaterial> {
  const g = new ConeGeometry(Math.tan(rad(haz / 2)) * alto, alto, 40, 1, true)
  g.translate(0, -alto / 2, 0)
  return new Mesh(g, new ShaderMaterial({ uniforms: { color: { value: new Color() }, fuerza: { value: 0 } }, vertexShader: VERTICE, fragmentShader: FRAGMENTO, transparent: true, depthWrite: false, blending: SUMAR, side: DoubleSide }))
}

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
  private anillo = {
    forma: new RingGeometry(0.94, 1, 56),
    material: new MeshBasicMaterial({ color: "#ffe2b8", transparent: true, depthTest: false, side: DoubleSide, toneMapped: false }),
  }
  private anillos: Mesh[] = []
  private mats = {
    negro: new MeshStandardMaterial({ color: "#17181a", roughness: 0.42, metalness: 0.35 }),
    blanco: new MeshStandardMaterial({ color: "#f3f2ef", roughness: 0.45, metalness: 0.05 }),
    oscuro: new MeshStandardMaterial({ color: "#070708", roughness: 0.6 }),
    espejo: new MeshStandardMaterial({ color: "#c9c6c0", roughness: 0.2, metalness: 0.9 }),
  }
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
      this.tenderRiel(c.armado)
      if (antes?.armado.forma !== forma || antes.ambiente !== c.ambiente) this.encuadrar(antes === null)
    }
    this.ponerLuces(c)
    this.ponerCortes(c.cortes)
    if (antes && antes.prendido !== c.prendido) {
      // Se encienden de una en una, siguiendo el riel.
      const orden = [...this.puestas.values()].sort((x, y) => x.destino.x - y.destino.x || x.destino.z - y.destino.z)
      orden.forEach((p, i) => { p.espera = c.prendido ? (i / Math.max(1, orden.length)) * 0.8 : 0 })
    }
    this.render.shadowMap.needsUpdate = true
    this.pedir()
  }

  private tenderRiel({ sistema, color, montaje, forma, a, b }: Armado) {
    this.vaciar(this.riel)
    this.tramos = tramosDe({ forma, a, b })
    const colgado = sistema === "bold" && montaje === "colgar" ? 0.42 : 0
    const m = this.mats[color]
    const alto = sistema === "bold" ? 0.08 : 0.006
    const ancho = (sistema === "embutir" ? 0.036 : sistema === "bold" ? 0.03 : 0.025) * G
    // Los módulos entran en el Embutir y el Bold; en el Slim quedan apoyados.
    this.base = colgado + (sistema === "slim" ? 0.006 : sistema === "bold" ? 0.058 : -0.02)
    for (const t of this.tramos) {
      const hacia = new Vector3(...t.hacia)
      const normal = new Vector3(...t.normal)
      const g = new Group()
      g.position.set(...t.desde)
      g.quaternion.copy(orientacion(hacia, normal))
      const cuerpo = new Mesh(caja(t.largo + ancho, sistema === "embutir" ? 0.004 : alto, ancho), m)
      cuerpo.position.set(t.largo / 2, -colgado - (sistema === "embutir" ? 0.002 : alto / 2), 0)
      cuerpo.castShadow = colgado > 0
      const canal = new Mesh(caja(t.largo + ancho * 0.4, 0.002, ancho * (sistema === "slim" ? 0.42 : 0.68)), this.mats.oscuro)
      canal.position.set(t.largo / 2, -colgado - (sistema === "embutir" ? 0.004 : alto) - 0.0008, 0)
      g.add(cuerpo, canal)
      if (colgado > 0) {
        const n = Math.max(2, Math.ceil(t.largo / 1.5) + 1)
        for (let i = 0; i < n; i++) {
          const cable = new Mesh(caja(0.0035, colgado, 0.0035), this.mats.blanco)
          cable.position.set(0.12 + ((t.largo - 0.24) * i) / (n - 1), -colgado / 2, 0)
          g.add(cable)
        }
      }
      this.riel.add(g)
    }
  }

  /** Una marca cruzada en el riel donde termina una línea y empieza otra. */
  private ponerCortes(cortes: Cuadro["cortes"]) {
    this.vaciar(this.cortes)
    for (const { tramo, en } of cortes) {
      const t = this.tramos[tramo]
      if (!t) continue
      const [hacia, normal] = [new Vector3(...t.hacia), new Vector3(...t.normal)]
      const o = new Mesh(caja(0.022, 0.05, 0.11), this.anillo.material)
      o.position.set(...t.desde).addScaledVector(hacia, en).addScaledVector(normal, Math.max(0, this.base) + 0.01)
      o.quaternion.copy(orientacion(hacia, normal))
      o.renderOrder = 8
      this.cortes.add(o)
    }
  }

  private ponerLuces(c: Cuadro) {
    const siguen = new Set<string>()
    for (const l of c.armado.luces) {
      const tipo = c.tipos.find((t) => t.id === l.tipo)
      const tramo = this.tramos[l.tramo]
      if (!tipo || !tramo) continue
      siguen.add(l.id)
      const clave = `${l.tipo}|${l.color}`
      let p = this.puestas.get(l.id)
      const hacia = new Vector3(...tramo.hacia)
      const normal = new Vector3(...tramo.normal)
      const destino = new Vector3(...tramo.desde).addScaledVector(hacia, l.en).addScaledVector(normal, this.base)
      if (p && p.clave !== clave) { this.sacar(p); p = undefined }
      if (!p) {
        p = this.crear(l.id, tipo, clave, l.color)
        p.cuerpo.raiz.position.copy(destino)
        // La primera vez ya están puestas; las que se suman suben y se pegan al riel.
        if (this.antes === 0 || this.quieto) p.falta = 0
        this.puestas.set(l.id, p)
      }
      p.destino.copy(destino)
      p.normal.copy(normal)
      p.cuerpo.raiz.quaternion.copy(orientacion(hacia, normal))
      if (p.cuerpo.giro) p.cuerpo.giro.rotation.y = rad(l.giro)
      if (p.cuerpo.inclina) p.cuerpo.inclina.rotation.x = rad(l.inclina)
    }
    for (const [id, p] of this.puestas) if (!siguen.has(id)) { this.sacar(p); this.puestas.delete(id) }
  }

  private crear(id: string, tipo: TipoLuz, clave: string, color: "negro" | "blanco"): Puesta {
    const opal = new MeshStandardMaterial({ color: "#d9d7d2", roughness: 0.5, emissive: "#fff", emissiveIntensity: 0 })
    const punto = new MeshStandardMaterial({ color: "#8d8a84", roughness: 0.25, metalness: 0.6, emissive: "#fff", emissiveIntensity: 0 })
    const cuerpo = armarCuerpo(tipo, color, { ...this.mats, opal, punto })
    const salidas = cuerpo.bocas.map((boca) => this.salida(tipo, cuerpo.difusa, boca))
    // Lo que se toca es más grande que la luz: se usa con el dedo.
    const cae = tipo.cuerpo.startsWith("colgante") ? 1.05 : tipo.cuerpo === "flexible" ? 0.5 : 0.22
    const zona = new Mesh(caja(Math.max(0.2, tipo.ancho), cae, 0.2), new MeshBasicMaterial({ visible: false }))
    zona.position.y = -cae / 2 + 0.03
    zona.userData.luz = id
    cuerpo.raiz.add(zona)
    this.escena.add(cuerpo.raiz)
    return { id, tipo, clave, cuerpo, opal, punto, salidas, zona, destino: new Vector3(), normal: new Vector3(), falta: 0.42, velocidad: 0, fuerza: 0, espera: 0 }
  }

  private salida(tipo: TipoLuz, difusa: boolean, boca: Object3D): Salida {
    const halo = new Sprite(new SpriteMaterial({ map: this.halo, blending: SUMAR, transparent: true, depthWrite: false, opacity: 0 }))
    const lado = difusa ? Math.max(0.55, tipo.medida * (tipo.cuerpo === "flexible" ? 0.9 : 2)) : tipo.cuerpo === "difuso" ? tipo.medida + 0.3 : 0.3
    halo.scale.setScalar(lado * (1 - HALO_ADELANTE))
    boca.add(halo)
    let cono: Salida["cono"] = null
    if (!difusa && tipo.haz <= 60) {
      cono = conoDeLuz(tipo.haz, 1.7)
      boca.add(cono)
    }
    const grados = Math.min(150, tipo.haz)
    const mitad = rad(grados / 2)
    const haz: Haz = { desde: new Vector3(), hacia: new Vector3(), angulo: Math.min(1.35, mitad * 1.32), borde: grados > 60 ? 1 : 0.85, intensidad: 0 }
    return { boca, halo, cono, haz, orientable: seInclina(tipo) }
  }

  private sacar(p: Puesta) {
    this.escena.remove(p.cuerpo.raiz)
    this.vaciar(p.cuerpo.raiz)
    p.opal.dispose()
    p.punto.dispose()
    for (const x of p.salidas) {
      x.halo.material.dispose()
      x.cono?.material.dispose()
    }
  }

  private vaciar(g: Object3D) {
    g.traverse((o) => { if (o instanceof Mesh) o.geometry.dispose() })
    if (g instanceof Group) g.clear()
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
    const lugar = new Vector3()
    const todas: Salida[] = []
    let total = 0
    for (const p of this.puestas.values()) {
      if (p.falta > 0) {
        p.velocidad += paso * 5.2
        p.falta = Math.max(0, p.falta - p.velocidad * paso)
        sigue = true
        if (p.falta === 0) this.render.shadowMap.needsUpdate = true
      }
      lugar.copy(p.destino).addScaledVector(p.normal, p.falta)
      const raiz = p.cuerpo.raiz
      if (raiz.position.distanceTo(lugar) > 0.001 && !this.quieto) {
        // Al arrastrarla sigue al dedo; el salto entre tramos también se ve.
        raiz.position.lerp(lugar, p.falta > 0 ? 1 : Math.min(1, paso * 22))
        this.render.shadowMap.needsUpdate = true
        sigue = true
      } else raiz.position.copy(lugar)
      const meta = c.prendido && p.falta === 0 ? c.nivel : 0
      if (p.espera > 0) { p.espera -= paso; sigue = true }
      else if (Math.abs(meta - p.fuerza) > 0.004) {
        p.fuerza += (meta - p.fuerza) * Math.min(1, paso * (meta > p.fuerza ? 6 : 13))
        sigue = true
      } else p.fuerza = meta
      const f = p.fuerza
      p.opal.emissive.copy(tono)
      p.punto.emissive.copy(tono)
      p.opal.emissiveIntensity = f * 2.6
      p.punto.emissiveIntensity = f * 9
      total += p.tipo.w * f
      if (f > 0.004) raiz.updateMatrixWorld(true)
      // Más cerrada, más intensa; comprimido para que no queme donde pega.
      const mitad = rad(Math.min(150, p.tipo.haz) / 2)
      const intensidad = ((p.tipo.w * f) / p.salidas.length / 12) * 21 * ((1 - Math.cos(Math.PI / 4)) / (1 - Math.cos(mitad))) ** 0.55
      for (const x of p.salidas) {
        todas.push(x)
        x.haz.intensidad = 0
        x.halo.material.color.copy(tono)
        x.halo.material.opacity = f * (c.dia ? 0.3 : 0.8)
        x.halo.visible = f > 0.01
        if (x.cono) {
          x.cono.visible = f > 0.01
          x.cono.material.uniforms.color.value.copy(tono)
          x.cono.material.uniforms.fuerza.value = f * (c.dia ? 0.03 : 0.17) * Math.min(1, 28 / p.tipo.haz)
        }
        if (f <= 0.004) continue
        x.haz.intensidad = intensidad
        x.boca.getWorldPosition(x.haz.desde)
        x.haz.hacia.set(0, -1, 0).transformDirection(x.boca.matrixWorld)
        x.halo.position.copy(x.boca.worldToLocal(lugar.copy(x.haz.desde).lerp(this.camara.position, HALO_ADELANTE)))
      }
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

    this.senalar(c.marcadas)

    this.render.render(this.escena, this.camara)
    this.seguido = sigue || !!this.gesto?.movio
    if (this.seguido) this.pedir()
  }

  /** Un aro alrededor de cada luz señalada. */
  private senalar(ids: string[]) {
    const marcadas = ids.flatMap((id) => this.puestas.get(id) ?? [])
    while (this.anillos.length < marcadas.length) {
      const o = new Mesh(this.anillo.forma, this.anillo.material)
      o.renderOrder = 9
      this.anillos.push(o)
      this.escena.add(o)
    }
    this.anillos.forEach((o, i) => {
      const p = marcadas[i]
      o.visible = !!p
      if (!p) return
      const punto = new Vector3()
      o.position.set(0, 0, 0)
      for (const x of p.salidas) o.position.addScaledVector(x.boca.getWorldPosition(punto), 1 / p.salidas.length)
      o.quaternion.copy(this.camara.quaternion)
      o.scale.setScalar(Math.max(0.13, Math.min(0.34, p.tipo.medida * 0.72)))
    })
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

  private rayo(x: number, y: number): Raycaster {
    const r = this.lienzo.getBoundingClientRect()
    const rayo = new Raycaster()
    rayo.setFromCamera(new Vector2(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2), this.camara)
    return rayo
  }

  private luzEn(x: number, y: number): string | null {
    const zonas = [...this.puestas.values()].map((p) => p.zona)
    return (this.rayo(x, y).intersectObjects(zonas, false)[0]?.object.userData.luz as string | undefined) ?? null
  }

  /** El punto del riel más cercano a donde se apunta, y a cuántos metros queda. */
  private rielEn(x: number, y: number): { tramo: number; en: number; lejos: number } | null {
    const { ray } = this.rayo(x, y)
    let mejor: { tramo: number; en: number; lejos: number } | null = null
    this.tramos.forEach((t, i) => {
      const a = new Vector3(...t.desde).addScaledVector(new Vector3(...t.normal), Math.max(0, this.base))
      const b = a.clone().addScaledVector(new Vector3(...t.hacia), t.largo)
      const enRiel = new Vector3()
      const lejos = Math.sqrt(ray.distanceSqToSegment(a, b, undefined, enRiel))
      if (!mejor || lejos < mejor.lejos) mejor = { tramo: i, en: enRiel.distanceTo(a), lejos }
    })
    return mejor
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
    for (const p of this.puestas.values()) this.sacar(p)
    this.puestas.clear()
    this.vaciar(this.riel)
    this.vaciar(this.cortes)
    this.ambiente?.armado.dispose()
    this.halo.dispose()
    this.anillo.forma.dispose()
    this.anillo.material.dispose()
    this.haces.dispose()
    this.escena.environment?.dispose()
    this.focos.forEach((f) => f.dispose())
    this.render.dispose()
  }
}
