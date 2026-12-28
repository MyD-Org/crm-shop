// Lo que comparten el ambiente dibujado y la foto del cliente: tender el riel, poner cada luz, encenderla
// y soltarla. No sabe dónde está la cámara ni sobre qué cae la luz.

import {
  Color, ConeGeometry, DoubleSide, Group, MathUtils, Mesh, MeshBasicMaterial, MeshStandardMaterial, Raycaster, RingGeometry, ShaderMaterial,
  Sprite, SpriteMaterial, Vector2, Vector3, type Camera, type Material, type Object3D, type Texture,
} from "three"
import type { Armado, LuzPuesta, TipoLuz, Tramo } from "@/lib/mostrador/riel"
import { SUMAR } from "./ambientes"
import { seInclina } from "./armado"
import { armarCuerpo, caja, orientacion, type CuerpoArmado, type Materiales } from "./cuerpos"
import type { Haz } from "./haces"

const G = 1.35
const rad = MathUtils.degToRad
/** El resplandor se acerca a la cámara (y se achica igual, así se ve del mismo tamaño): si no, el techo lo corta. */
const HALO_ADELANTE = 0.25

/** De blanco cálido a blanco frío, suavizado: el ojo se acostumbra y no lo ve naranja. */
export function colorDe(k: number): Color {
  const t = MathUtils.clamp((k - 2000) / 3500, 0, 1)
  const puntos: [number, string][] = [[0, "#ffb878"], [0.2, "#ffd9b0"], [0.55, "#fff0e0"], [0.8, "#f4f7ff"], [1, "#dde8ff"]]
  const i = Math.max(1, puntos.findIndex(([x]) => x >= t))
  const [a, b] = [puntos[i - 1], puntos[i]]
  return new Color(a[1]).lerp(new Color(b[1]), (t - a[0]) / (b[0] - a[0]))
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

export type MaterialesRiel = Omit<Materiales, "opal" | "punto"> & Record<"negro" | "blanco" | "oscuro" | "espejo", MeshStandardMaterial>
export const materialesRiel = (): MaterialesRiel => ({
  negro: new MeshStandardMaterial({ color: "#17181a", roughness: 0.42, metalness: 0.35 }),
  blanco: new MeshStandardMaterial({ color: "#f3f2ef", roughness: 0.45, metalness: 0.05 }),
  oscuro: new MeshStandardMaterial({ color: "#070708", roughness: 0.6 }),
  espejo: new MeshStandardMaterial({ color: "#c9c6c0", roughness: 0.2, metalness: 0.9 }),
})

export function vaciar(g: Object3D) {
  g.traverse((o) => { if (o instanceof Mesh) o.geometry.dispose() })
  if (g instanceof Group) g.clear()
}

/** Dibuja el riel en `grupo` y dice a qué distancia de donde está apoyado van las luces. */
export function tenderRiel(grupo: Group, { sistema, color, montaje }: Armado, tramos: Tramo[], mats: MaterialesRiel): number {
  vaciar(grupo)
  const colgado = sistema === "bold" && montaje === "colgar" ? 0.42 : 0
  const alto = sistema === "bold" ? 0.08 : 0.006
  const ancho = (sistema === "embutir" ? 0.036 : sistema === "bold" ? 0.03 : 0.025) * G
  for (const t of tramos) {
    const g = new Group()
    g.position.set(...t.desde)
    g.quaternion.copy(orientacion(new Vector3(...t.hacia), new Vector3(...t.normal)))
    const cuerpo = new Mesh(caja(t.largo + ancho, sistema === "embutir" ? 0.004 : alto, ancho), mats[color])
    cuerpo.position.set(t.largo / 2, -colgado - (sistema === "embutir" ? 0.002 : alto / 2), 0)
    cuerpo.castShadow = colgado > 0
    const canal = new Mesh(caja(t.largo + ancho * 0.4, 0.002, ancho * (sistema === "slim" ? 0.42 : 0.68)), mats.oscuro)
    canal.position.set(t.largo / 2, -colgado - (sistema === "embutir" ? 0.004 : alto) - 0.0008, 0)
    g.add(cuerpo, canal)
    if (colgado > 0) {
      const n = Math.max(2, Math.ceil(t.largo / 1.5) + 1)
      for (let i = 0; i < n; i++) {
        const cable = new Mesh(caja(0.0035, colgado, 0.0035), mats.blanco)
        cable.position.set(0.12 + ((t.largo - 0.24) * i) / (n - 1), -colgado / 2, 0)
        g.add(cable)
      }
    }
    grupo.add(g)
  }
  // Los módulos entran en el Embutir y el Bold; en el Slim quedan apoyados.
  return colgado + (sistema === "slim" ? 0.006 : sistema === "bold" ? 0.058 : -0.02)
}

/** Una marca cruzada en el riel donde termina una línea y empieza otra. */
export function marcarCortes(grupo: Group, cortes: { tramo: number; en: number }[], tramos: Tramo[], base: number, material: Material) {
  vaciar(grupo)
  for (const { tramo, en } of cortes) {
    const t = tramos[tramo]
    if (!t) continue
    const [hacia, normal] = [new Vector3(...t.hacia), new Vector3(...t.normal)]
    const o = new Mesh(caja(0.022, 0.05, 0.11), material)
    o.position.set(...t.desde).addScaledVector(hacia, en).addScaledVector(normal, Math.max(0, base) + 0.01)
    o.quaternion.copy(orientacion(hacia, normal))
    o.renderOrder = 8
    grupo.add(o)
  }
}

/** Un lugar por donde sale luz: la doble tiene dos. */
export interface Salida {
  boca: Object3D
  halo: Sprite
  cono: Mesh<ConeGeometry, ShaderMaterial> | null
  haz: Haz
  orientable: boolean
}

export interface Puesta {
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

function salida(tipo: TipoLuz, difusa: boolean, boca: Object3D, brillo: Texture): Salida {
  const halo = new Sprite(new SpriteMaterial({ map: brillo, blending: SUMAR, transparent: true, depthWrite: false, opacity: 0 }))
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

function crear(l: LuzPuesta, tipo: TipoLuz, clave: string, mats: MaterialesRiel, brillo: Texture): Puesta {
  const opal = new MeshStandardMaterial({ color: "#d9d7d2", roughness: 0.5, emissive: "#fff", emissiveIntensity: 0 })
  const punto = new MeshStandardMaterial({ color: "#8d8a84", roughness: 0.25, metalness: 0.6, emissive: "#fff", emissiveIntensity: 0 })
  const cuerpo = armarCuerpo(tipo, l.color, { ...mats, opal, punto })
  const salidas = cuerpo.bocas.map((boca) => salida(tipo, cuerpo.difusa, boca, brillo))
  // Lo que se toca es más grande que la luz: se usa con el dedo.
  const cae = tipo.cuerpo.startsWith("colgante") ? 1.05 : tipo.cuerpo === "flexible" ? 0.5 : 0.22
  const zona = new Mesh(caja(Math.max(0.2, tipo.ancho), cae, 0.2), new MeshBasicMaterial({ visible: false }))
  zona.position.y = -cae / 2 + 0.03
  zona.userData.luz = l.id
  cuerpo.raiz.add(zona)
  return { id: l.id, tipo, clave, cuerpo, opal, punto, salidas, zona, destino: new Vector3(), normal: new Vector3(), falta: 0.42, velocidad: 0, fuerza: 0, espera: 0 }
}

export function soltar(p: Puesta) {
  p.cuerpo.raiz.removeFromParent()
  vaciar(p.cuerpo.raiz)
  p.opal.dispose()
  p.punto.dispose()
  for (const x of p.salidas) {
    x.halo.material.dispose()
    x.cono?.material.dispose()
  }
}

/** Deja en `puestas` las luces del armado, cada una con su destino. Con `ya`, las nuevas no caen: aparecen en su lugar. */
export function ponerLuces(puestas: Map<string, Puesta>, c: { armado: Armado; tipos: TipoLuz[] }, donde: { escena: Object3D; tramos: Tramo[]; base: number; mats: MaterialesRiel; brillo: Texture; ya: boolean }) {
  const siguen = new Set<string>()
  for (const l of c.armado.luces) {
    const tipo = c.tipos.find((t) => t.id === l.tipo)
    const tramo = donde.tramos[l.tramo]
    if (!tipo || !tramo) continue
    siguen.add(l.id)
    const clave = `${l.tipo}|${l.color}`
    let p = puestas.get(l.id)
    const hacia = new Vector3(...tramo.hacia)
    const normal = new Vector3(...tramo.normal)
    const destino = new Vector3(...tramo.desde).addScaledVector(hacia, l.en).addScaledVector(normal, donde.base)
    if (p && p.clave !== clave) { soltar(p); p = undefined }
    if (!p) {
      p = crear(l, tipo, clave, donde.mats, donde.brillo)
      donde.escena.add(p.cuerpo.raiz)
      p.cuerpo.raiz.position.copy(destino)
      // La primera vez ya están puestas; las que se suman suben y se pegan al riel.
      if (donde.ya) p.falta = 0
      puestas.set(l.id, p)
    }
    p.destino.copy(destino)
    p.normal.copy(normal)
    p.cuerpo.raiz.quaternion.copy(orientacion(hacia, normal))
    if (p.cuerpo.giro) p.cuerpo.giro.rotation.y = rad(l.giro)
    if (p.cuerpo.inclina) p.cuerpo.inclina.rotation.x = rad(l.inclina)
  }
  for (const [id, p] of puestas) if (!siguen.has(id)) { soltar(p); puestas.delete(id) }
}

/** Se encienden de una en una, siguiendo el riel. */
export function enOrden(puestas: Map<string, Puesta>, prendido: boolean) {
  const orden = [...puestas.values()].sort((x, y) => x.destino.x - y.destino.x || x.destino.z - y.destino.z)
  orden.forEach((p, i) => { p.espera = prendido ? (i / Math.max(1, orden.length)) * 0.8 : 0 })
}

/** Un paso de la animación: cae a su lugar y va hacia la intensidad `nivel`. Dice si se movió y si le falta. */
export function avanzar(p: Puesta, nivel: number, paso: number, quieto: boolean): { movio: boolean; sigue: boolean } {
  let [movio, sigue] = [false, false]
  if (p.falta > 0) {
    p.velocidad += paso * 5.2
    p.falta = Math.max(0, p.falta - p.velocidad * paso)
    sigue = true
    if (p.falta === 0) movio = true
  }
  const lugar = p.destino.clone().addScaledVector(p.normal, p.falta)
  const raiz = p.cuerpo.raiz
  if (raiz.position.distanceTo(lugar) > 0.001 && !quieto) {
    // Al arrastrarla sigue al dedo; el salto entre tramos también se ve.
    raiz.position.lerp(lugar, p.falta > 0 ? 1 : Math.min(1, paso * 22))
    movio = true
    sigue = true
  } else raiz.position.copy(lugar)
  const meta = p.falta === 0 ? nivel : 0
  if (p.espera > 0) { p.espera -= paso; sigue = true }
  else if (Math.abs(meta - p.fuerza) > 0.004) {
    p.fuerza += (meta - p.fuerza) * Math.min(1, paso * (meta > p.fuerza ? 6 : 13))
    sigue = true
  } else p.fuerza = meta
  return { movio, sigue }
}

/** Le da a la pieza el brillo que corresponde y deja en cada salida el haz que sale de ella. */
export function encender(p: Puesta, tono: Color, camara: Camera, { halo, aire }: { halo: number; aire: number }) {
  const f = p.fuerza
  const punto = new Vector3()
  p.opal.emissive.copy(tono)
  p.punto.emissive.copy(tono)
  p.opal.emissiveIntensity = f * 2.6
  p.punto.emissiveIntensity = f * 9
  if (f > 0.004) p.cuerpo.raiz.updateMatrixWorld(true)
  // Más cerrada, más intensa; comprimido para que no queme donde pega.
  const mitad = rad(Math.min(150, p.tipo.haz) / 2)
  const intensidad = ((p.tipo.w * f) / p.salidas.length / 12) * 21 * ((1 - Math.cos(Math.PI / 4)) / (1 - Math.cos(mitad))) ** 0.55
  for (const x of p.salidas) {
    x.haz.intensidad = 0
    x.halo.material.color.copy(tono)
    x.halo.material.opacity = f * halo
    x.halo.visible = f > 0.01
    if (x.cono) {
      x.cono.visible = f > 0.01
      x.cono.material.uniforms.color.value.copy(tono)
      x.cono.material.uniforms.fuerza.value = f * aire * Math.min(1, 28 / p.tipo.haz)
    }
    if (f <= 0.004) continue
    x.haz.intensidad = intensidad
    x.boca.getWorldPosition(x.haz.desde)
    x.haz.hacia.set(0, -1, 0).transformDirection(x.boca.matrixWorld)
    x.halo.position.copy(x.boca.worldToLocal(punto.copy(x.haz.desde).lerp(camara.position, HALO_ADELANTE)))
  }
}

/** Un aro alrededor de cada luz señalada. */
export class Aros {
  private forma = new RingGeometry(0.94, 1, 56)
  readonly material = new MeshBasicMaterial({ color: "#ffe2b8", transparent: true, depthTest: false, side: DoubleSide, toneMapped: false })
  private aros: Mesh[] = []
  constructor(private escena: Object3D) {}

  poner(marcadas: Puesta[], camara: Camera) {
    while (this.aros.length < marcadas.length) {
      const o = new Mesh(this.forma, this.material)
      o.renderOrder = 9
      this.aros.push(o)
      this.escena.add(o)
    }
    const punto = new Vector3()
    this.aros.forEach((o, i) => {
      const p = marcadas[i]
      o.visible = !!p
      if (!p) return
      o.position.set(0, 0, 0)
      for (const x of p.salidas) o.position.addScaledVector(x.boca.getWorldPosition(punto), 1 / p.salidas.length)
      o.quaternion.copy(camara.quaternion)
      o.scale.setScalar(Math.max(0.13, Math.min(0.34, p.tipo.medida * 0.72)))
    })
  }

  dispose() {
    this.forma.dispose()
    this.material.dispose()
  }
}

export function rayoDesde(lienzo: HTMLElement, camara: Camera, x: number, y: number): Raycaster {
  const r = lienzo.getBoundingClientRect()
  const rayo = new Raycaster()
  rayo.setFromCamera(new Vector2(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2), camara)
  return rayo
}

export function luzTocada(rayo: Raycaster, puestas: Map<string, Puesta>): string | null {
  const zonas = [...puestas.values()].map((p) => p.zona)
  return (rayo.intersectObjects(zonas, false)[0]?.object.userData.luz as string | undefined) ?? null
}

/** El punto del riel más cercano a donde se apunta, a cuántos metros queda y a cuántos está de la cámara. */
export function rielTocado({ ray }: Raycaster, tramos: Tramo[], base: number): { tramo: number; en: number; lejos: number; hondo: number } | null {
  let mejor: { tramo: number; en: number; lejos: number; hondo: number } | null = null
  tramos.forEach((t, i) => {
    const a = new Vector3(...t.desde).addScaledVector(new Vector3(...t.normal), Math.max(0, base))
    const b = a.clone().addScaledVector(new Vector3(...t.hacia), t.largo)
    const enRiel = new Vector3()
    const lejos = Math.sqrt(ray.distanceSqToSegment(a, b, undefined, enRiel))
    if (!mejor || lejos < mejor.lejos) mejor = { tramo: i, en: enRiel.distanceTo(a), lejos, hondo: enRiel.distanceTo(ray.origin) }
  })
  return mejor
}
