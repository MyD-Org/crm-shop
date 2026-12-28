// El riel instalado sobre la foto del cliente. La foto queda de fondo; cada punto se lleva a la pared, el
// techo, el piso o el mueble que le toca y ahí se le suma la luz de cada artefacto. Encima van las piezas en
// 3D, vistas desde donde se sacó la foto. Dibuja sólo cuando algo cambia.

import {
  CanvasTexture, DirectionalLight, Group, HemisphereLight, LinearFilter, MathUtils, Mesh, NoToneMapping, PerspectiveCamera, PlaneGeometry,
  Scene, ShaderMaterial, Vector3, Vector4, WebGLRenderer, Color, Matrix3, type Texture,
} from "three"
import { ALTO_MUEBLE, ejes, enPlano, queHay, tramosEnFoto, type Lugar, type P2 } from "@/lib/mostrador/foto"
import type { LuzPuesta, Tramo } from "@/lib/mostrador/riel"
import { texturaHalo } from "./ambientes"
import { seInclina } from "./armado"
import { orientacion } from "./cuerpos"
import type { AvisosRiel, Cuadro } from "./escena3d"
import { contorno, lienzo as nuevoLienzo, type FotoCliente } from "./fotoCliente"
import { Aros, avanzar, colorDe, encender, enOrden, luzTocada, marcarCortes, materialesRiel, ponerLuces, rayoDesde, rielTocado, soltar, tenderRiel, vaciar, type Puesta } from "./montaje"

export interface CuadroFoto extends Pick<Cuadro, "armado" | "tipos" | "prendido" | "nivel" | "kelvin" | "marcadas" | "cortes"> {
  foto: FotoCliente
  /** Dónde va el riel; null mientras se marcan las esquinas por primera vez. */
  lugar: Lugar | null
  /** La foto como estaba, sin nada encima. */
  original: boolean
}

export interface AvisosFoto extends AvisosRiel {
  /** Se tocó un lugar de la foto con una luz orientable elegida. */
  onApuntar: (id: string, postura: Pick<LuzPuesta, "giro" | "inclina">) => void
  onMover: (x: number, z: number) => void
}

const MAX = 64
/** Lo que se toca con el dedo, en píxeles de pantalla. */
const DEDO = { luz: 24, riel: 18, quieto: 7 }
const LARGAS = ["difuso", "panal", "focal", "tubo"]
/** De la intensidad del ambiente dibujado a la de la foto. */
const ESCALA = 0.1

const VERTICE = "varying vec2 uvF; void main(){ uvF = uv; gl_Position = vec4(position.xy, 1., 1.); }"
const FRAGMENTO = `precision highp float; varying vec2 uvF;
uniform sampler2D foto; uniform sampler2D muebles; uniform vec2 medida; uniform float foco; uniform float queda; uniform float rebote; uniform bool original;
uniform vec3 pos; uniform vec3 sala; uniform vec3 tono; uniform mat3 giro; uniform int cuantas; uniform vec4 L[${MAX}]; uniform vec4 D[${MAX}];
vec3 lineal(vec3 c){ return mix(c/12.92, pow((c+.055)/1.055, vec3(2.4)), step(.04045, c)); }
vec3 srgb(vec3 c){ return mix(c*12.92, 1.055*pow(max(c,0.), vec3(1./2.4))-.055, step(.0031308, c)); }
// Lo que llega a un punto: cada luz con su apertura, su distancia y el ángulo con que pega. Un mueble tiene
// costados y pliegues: «abraza» deja que también los alcance.
float llega(vec3 p, vec3 N, float abraza){
  float s = 0.;
  for (int i = 0; i < cuantas; i++) {
    vec3 v = L[i].xyz - p; float d2 = dot(v, v); vec3 u = v / sqrt(d2); float fuerza = length(D[i].xyz);
    float k = smoothstep(L[i].w, D[i].w, dot(-u, D[i].xyz / fuerza));
    if (k > 0.) s += fuerza * k * max(0., (dot(N, u) + abraza) / (1. + abraza)) / max(d2, .02);
  }
  // Como la ve el ojo: un haz lejano se nota y uno pegado a la pared no quema.
  return 1.25 * pow(s, .62);
}
void main(){
  vec3 cruda = texture2D(foto, uvF).rgb;
  if (original) { gl_FragColor = vec4(cruda, 1.); return; }
  vec3 r = normalize(giro * vec3((uvF - .5) * medida / foco, -1.));
  vec3 a = -pos / r, b = (sala - pos) / r;
  float tx = max(a.x, b.x), ty = max(a.y, b.y), tz = r.z < 0. ? -pos.z / r.z : 1e4, t = min(tx, min(ty, tz));
  vec3 N = t == tx ? vec3(-sign(r.x), 0., 0.) : t == ty ? vec3(0., -sign(r.y), 0.) : vec3(0., 0., 1.);
  float e = llega(pos + r * t, N, 0.);
  // Altura, cobertura y oscuridad del mueble; los bordes vienen suavizados.
  vec3 m = texture2D(muebles, uvF).rgb;
  if (m.g > .02) {
    float k = (m.r / m.g * ${ALTO_MUEBLE.max.toFixed(1)} - pos.y) / r.y;
    if (k > 0.) e = mix(e, llega(pos + r * k, vec3(0., 1., 0.), .5) * (1. + 1.4 * m.b / m.g), m.g);
  }
  vec3 c = lineal(cruda) * (queda + tono * (e + rebote));
  c = min(c, .62) + .38 * (1. - exp(-max(c - .62, 0.) / .38));
  gl_FragColor = vec4(srgb(c), 1.);
}`

export class EscenaFoto {
  private render: WebGLRenderer
  private escena = new Scene()
  private camara = new PerspectiveCamera()
  private fondo: ShaderMaterial
  private plano = new PlaneGeometry(2, 2)
  private piezas = new Group()
  private riel = new Group()
  private cortes = new Group()
  private cielo = new HemisphereLight(0xfff4e6, 0xb9a894, 1)
  private frente = new DirectionalLight(0xffffff, 1)
  private aros = new Aros(this.piezas)
  private mats = materialesRiel()
  private halo: Texture = texturaHalo()
  private puestas = new Map<string, Puesta>()
  private tramos: Tramo[] = []
  private base = 0
  private cuadro: CuadroFoto | null = null
  private pedido = 0
  private antes = 0
  private seguido = false
  private lentos = 0
  private calidad = 0
  private quieto = window.matchMedia("(prefers-reduced-motion: reduce)").matches
  private gesto: { luz: string | null; riel: { x: number; z: number; desde: [number, number] } | null; x: number; y: number; movio: boolean } | null = null
  private soltarTodo = new AbortController()

  constructor(private lienzo: HTMLCanvasElement, private avisos: AvisosFoto) {
    this.render = new WebGLRenderer({ canvas: lienzo, antialias: true, powerPreference: "high-performance" })
    this.render.toneMapping = NoToneMapping
    this.fondo = new ShaderMaterial({
      vertexShader: VERTICE, fragmentShader: FRAGMENTO, depthTest: false, depthWrite: false,
      uniforms: {
        foto: { value: null }, muebles: { value: null }, medida: { value: [1, 1] }, foco: { value: 1 }, queda: { value: 1 }, rebote: { value: 0 }, original: { value: false },
        pos: { value: new Vector3() }, sala: { value: new Vector3() }, tono: { value: new Color() }, giro: { value: new Matrix3() }, cuantas: { value: 0 },
        L: { value: Array.from({ length: MAX }, () => new Vector4()) }, D: { value: Array.from({ length: MAX }, () => new Vector4()) },
      },
    })
    const f = new Mesh(this.plano, this.fondo)
    f.frustumCulled = false
    f.renderOrder = -10
    // La cara que se ve de un artefacto de techo es la de abajo.
    this.frente.position.set(0, -1, 3)
    this.piezas.add(this.riel, this.cortes)
    this.escena.add(f, this.piezas, this.cielo, this.frente)
    this.escuchar()
    this.medir()
  }

  // ── Qué se muestra ────────────────────────────────────────────────────────────

  pintar(c: CuadroFoto) {
    const antes = this.cuadro
    this.cuadro = c
    const { foto, armado, lugar } = c
    const u = this.fondo.uniforms
    if (antes?.foto.imagen !== foto.imagen) this.cambiarTextura("foto", foto.imagen)
    if (antes?.foto.imagen !== foto.imagen || antes.foto.muebles !== foto.muebles) this.cambiarTextura("muebles", mascara(foto))
    if (antes?.foto.camara !== foto.camara) this.mirarDesde(foto)
    u.queda.value = foto.luz
    u.original.value = c.original
    this.piezas.visible = !c.original && lugar !== null
    this.tramos = lugar ? tramosEnFoto(armado, foto.camara, lugar) : []
    const a = antes?.armado
    if (!a || a.sistema !== armado.sistema || a.color !== armado.color || a.montaje !== armado.montaje || a.forma !== armado.forma || a.a !== armado.a || a.b !== armado.b || antes.lugar !== lugar || antes.foto.camara !== foto.camara)
      this.base = tenderRiel(this.riel, armado, this.tramos, this.mats)
    ponerLuces(this.puestas, c, { escena: this.piezas, tramos: this.tramos, base: this.base, mats: this.mats, brillo: this.halo, ya: this.antes === 0 || !antes?.lugar || this.quieto })
    marcarCortes(this.cortes, c.cortes, this.tramos, this.base, this.aros.material)
    // Al mover el riel entero las luces van pegadas a él.
    if (antes && antes.lugar !== lugar) for (const p of this.puestas.values()) p.cuerpo.raiz.position.copy(p.destino)
    if (antes && (antes.prendido !== c.prendido || (!antes.lugar && lugar))) enOrden(this.puestas, c.prendido)
    this.pedir()
  }

  private cambiarTextura(cual: "foto" | "muebles", imagen: HTMLCanvasElement) {
    const u = this.fondo.uniforms[cual] as { value: Texture | null }
    u.value?.dispose()
    const t = new CanvasTexture(imagen)
    t.generateMipmaps = false
    t.minFilter = LinearFilter
    u.value = t
  }

  private mirarDesde({ camara: c, tamano }: FotoCliente) {
    const [k, u] = [this.camara, this.fondo.uniforms]
    const foco = c.f * Math.max(tamano.w, tamano.h)
    k.fov = MathUtils.radToDeg(2 * Math.atan(tamano.h / 2 / foco))
    k.aspect = tamano.w / tamano.h
    k.near = 0.05
    k.far = 60
    k.position.set(...c.pos)
    k.rotation.set(c.giro[1], c.giro[0], c.giro[2], "YXZ")
    k.updateProjectionMatrix()
    k.updateMatrixWorld()
    u.medida.value = [tamano.w, tamano.h]
    u.foco.value = foco
    u.pos.value.set(...c.pos)
    u.sala.value.set(c.ancho, c.alto, 0)
    u.giro.value.fromArray(ejes(c.giro).flat())
  }

  // ── Dibujar ───────────────────────────────────────────────────────────────────

  private pedir = () => { if (!this.pedido) this.pedido = requestAnimationFrame(this.cuadroNuevo) }

  private cuadroNuevo = (ahora: number) => {
    this.pedido = 0
    const c = this.cuadro
    if (!c || this.lienzo.clientWidth === 0) return
    const paso = this.seguido ? Math.min(0.25, (ahora - this.antes) / 1000) : 1 / 60
    if (this.seguido) this.vigilar((ahora - this.antes) / 1000)
    this.antes = ahora
    let sigue = false
    let total = 0
    const tono = colorDe(c.kelvin)
    const vistas = this.piezas.visible ? [...this.puestas.values()] : []
    for (const p of vistas) {
      if (avanzar(p, c.prendido ? c.nivel : 0, paso, this.quieto).sigue) sigue = true
      encender(p, tono, this.camara, { halo: 0.7, aire: 0.11 })
      total += p.tipo.w * p.fuerza
    }
    this.repartirLuz(vistas)
    const u = this.fondo.uniforms
    const rebote = 0.42 * (1 - Math.exp(-total / 90))
    u.tono.value.copy(tono)
    u.rebote.value = rebote
    this.cielo.intensity = 0.25 + 1.5 * (c.foto.luz + rebote)
    this.frente.intensity = 0.2 + 0.9 * (c.foto.luz + rebote)
    this.aros.poner(c.marcadas.flatMap((id) => this.puestas.get(id) ?? []), this.camara)
    this.render.render(this.escena, this.camara)
    this.seguido = sigue
    if (sigue) this.pedir()
  }

  /** Pasa los haces a la foto. Una pieza larga alumbra desde tres puntos, mientras alcancen los lugares. */
  private repartirLuz(vistas: Puesta[]) {
    const { L, D, cuantas } = this.fondo.uniforms as { L: { value: Vector4[] }; D: { value: Vector4[] }; cuantas: { value: number } }
    const largas = vistas.filter((p) => LARGAS.includes(p.tipo.cuerpo)).length
    const partes = vistas.reduce((s, p) => s + p.salidas.length, 0) + largas * 2 <= MAX ? 3 : 1
    const eje = new Vector3()
    let n = 0
    for (const p of vistas) {
      const m = LARGAS.includes(p.tipo.cuerpo) ? partes : 1
      for (const { haz, boca } of p.salidas) {
        if (haz.intensidad <= 0) continue
        eje.set(1, 0, 0).transformDirection(boca.matrixWorld)
        for (let j = 0; j < m && n < MAX; j++, n++) {
          const corre = m > 1 ? (j - 1) * p.tipo.medida * 0.33 : 0
          const fuerza = (haz.intensidad * ESCALA) / m
          L.value[n].set(haz.desde.x + eje.x * corre, haz.desde.y + eje.y * corre, haz.desde.z + eje.z * corre, Math.cos(haz.angulo))
          D.value[n].set(haz.hacia.x * fuerza, haz.hacia.y * fuerza, haz.hacia.z * fuerza, Math.cos(haz.angulo * (1 - haz.borde)))
        }
      }
    }
    cuantas.value = n
  }

  /** Si la tablet no da, baja la definición. */
  private vigilar(paso: number) {
    if (paso > 0.5) return
    this.lentos = paso > 1 / 24 ? this.lentos + 1 : Math.max(0, this.lentos - 0.5)
    if (this.lentos < 14 || this.calidad >= 2) return
    this.lentos = 0
    this.calidad += 1
    this.medir()
  }

  medir() {
    const { clientWidth: w, clientHeight: h } = this.lienzo
    if (w === 0 || h === 0) return
    this.render.setPixelRatio(Math.min(window.devicePixelRatio, [2, 1.4, 1][this.calidad]))
    this.render.setSize(w, h, false)
    this.pedir()
  }

  // ── Tocar ─────────────────────────────────────────────────────────────────────

  private enFoto(e: PointerEvent): P2 {
    const r = this.lienzo.getBoundingClientRect()
    const { w, h } = this.cuadro!.foto.tamano
    return [((e.clientX - r.left) / r.width) * w, ((e.clientY - r.top) / r.height) * h]
  }

  /** En una foto las luces se ven chicas: si no se le acertó a ninguna, vale la más cercana al dedo. */
  private luzEn(e: PointerEvent): string | null {
    const justa = luzTocada(rayoDesde(this.lienzo, this.camara, e.clientX, e.clientY), this.puestas)
    if (justa) return justa
    const r = this.lienzo.getBoundingClientRect()
    const p = new Vector3()
    let mejor = { id: null as string | null, d: DEDO.luz }
    for (const x of this.puestas.values()) for (const s of x.salidas) {
      s.boca.getWorldPosition(p).project(this.camara)
      const d = Math.hypot(r.left + ((p.x + 1) / 2) * r.width - e.clientX, r.top + ((1 - p.y) / 2) * r.height - e.clientY)
      if (p.z < 1 && d < mejor.d) mejor = { id: x.id, d }
    }
    return mejor.id
  }

  private rielEn(e: PointerEvent) {
    const r = rielTocado(rayoDesde(this.lienzo, this.camara, e.clientX, e.clientY), this.tramos, this.base)
    if (!r) return null
    const { foto } = this.cuadro!
    const porMetro = (foto.camara.f * Math.max(foto.tamano.w, foto.tamano.h) * (this.lienzo.clientWidth / foto.tamano.w)) / Math.max(0.1, r.hondo)
    return { ...r, encima: r.lejos * porMetro < DEDO.riel }
  }

  /** Giro e inclinación para que esa luz apunte a un punto del ambiente. */
  private postura(id: string, destino: [number, number, number]): Pick<LuzPuesta, "giro" | "inclina"> | null {
    const p = this.puestas.get(id)
    const l = this.cuadro!.armado.luces.find((x) => x.id === id)
    const t = l && this.tramos[l.tramo]
    if (!p || !t || !seInclina(p.tipo)) return null
    const normal = new Vector3(...t.normal)
    const d = new Vector3(...destino).sub(p.destino.clone().addScaledVector(normal, 0.06)).normalize()
      .applyQuaternion(orientacion(new Vector3(...t.hacia), normal).invert())
    const grados = (x: number) => Math.round(MathUtils.radToDeg(x))
    if (!p.cuerpo.giro) return { giro: 0, inclina: MathUtils.clamp(grados(Math.atan2(-d.z, -d.y)), -80, 80) }
    return { inclina: Math.min(80, grados(Math.acos(MathUtils.clamp(-d.y, -1, 1)))), giro: grados(Math.atan2(-d.x, -d.z)) }
  }

  private escuchar() {
    const { signal } = this.soltarTodo
    const l = this.lienzo
    l.addEventListener("pointerdown", (e) => {
      const c = this.cuadro
      if (!c?.lugar || c.original || !e.isPrimary) return
      l.setPointerCapture(e.pointerId)
      const luz = this.luzEn(e)
      const { camara, tamano } = c.foto
      const techo = luz ? null : enPlano(camara, this.enFoto(e), tamano, 1, camara.alto)
      this.gesto = { luz, riel: techo && this.rielEn(e)?.encima ? { x: c.lugar.x, z: c.lugar.z, desde: [techo[0], techo[2]] } : null, x: e.clientX, y: e.clientY, movio: false }
    }, { signal })
    l.addEventListener("pointermove", (e) => {
      const [c, g] = [this.cuadro, this.gesto]
      if (!c?.lugar) return
      if (!g) {
        if (e.pointerType === "mouse") l.style.cursor = this.luzEn(e) ? "grab" : this.rielEn(e)?.encima ? "move" : c.marcadas.length === 1 ? "crosshair" : "default"
        return
      }
      if (!e.isPrimary) return
      if (!g.movio) {
        if (Math.hypot(e.clientX - g.x, e.clientY - g.y) < DEDO.quieto) return
        g.movio = true
        if (g.luz) this.avisos.onElegir(g.luz)
      }
      if (g.luz) {
        const r = this.rielEn(e)
        if (r) this.avisos.onArrastrar(g.luz, r.tramo, r.en)
      } else if (g.riel) {
        const { camara, tamano } = c.foto
        const t = enPlano(camara, this.enFoto(e), tamano, 1, camara.alto)
        if (t) this.avisos.onMover(g.riel.x + t[0] - g.riel.desde[0], g.riel.z + t[2] - g.riel.desde[1])
      }
    }, { signal })
    const fin = (e: PointerEvent) => {
      const [c, g] = [this.cuadro, this.gesto]
      if (!e.isPrimary) return
      this.gesto = null
      if (!c || !g || g.movio || e.type === "pointercancel") return
      if (g.luz) return this.avisos.onElegir(g.luz)
      const r = this.rielEn(e)
      if (r?.encima) return this.avisos.onRiel(r.tramo, r.en)
      const id = c.marcadas.length === 1 ? c.marcadas[0] : null
      const destino = id && queHay(c.foto.camara, this.enFoto(e), c.foto.tamano, c.foto.muebles)
      const postura = destino && this.postura(id, destino)
      if (postura) this.avisos.onApuntar(id, postura)
      else this.avisos.onElegir(null)
    }
    l.addEventListener("pointerup", fin, { signal })
    l.addEventListener("pointercancel", fin, { signal })
    l.addEventListener("webglcontextlost", (e) => e.preventDefault(), { signal })
    l.addEventListener("webglcontextrestored", this.pedir, { signal })
  }

  dispose() {
    this.soltarTodo.abort()
    cancelAnimationFrame(this.pedido)
    for (const p of this.puestas.values()) soltar(p)
    this.puestas.clear()
    vaciar(this.riel)
    vaciar(this.cortes)
    this.aros.dispose()
    this.halo.dispose()
    this.plano.dispose()
    for (const cual of ["foto", "muebles"]) (this.fondo.uniforms[cual].value as Texture | null)?.dispose()
    this.fondo.dispose()
    for (const m of Object.values(this.mats)) m.dispose()
    this.render.dispose()
  }
}

/** Los muebles marcados: altura, cobertura y oscuridad en cada canal. A la mitad, para que el borde quede suave. */
function mascara({ tamano: { w, h }, muebles }: FotoCliente): HTMLCanvasElement {
  const c = nuevoLienzo(Math.ceil(w / 2), Math.ceil(h / 2))
  const g = c.getContext("2d")!
  g.fillStyle = "#000"
  g.fillRect(0, 0, c.width, c.height)
  g.scale(0.5, 0.5)
  for (const m of muebles) {
    g.fillStyle = `rgb(${Math.round((m.alto / ALTO_MUEBLE.max) * 255)} 255 ${Math.round(m.oscuro * 255)})`
    contorno(g, m.borde)
    g.fill()
  }
  return c
}
