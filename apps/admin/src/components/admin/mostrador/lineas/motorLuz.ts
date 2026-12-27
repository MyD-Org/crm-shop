// Dibuja una escena con cada luz encendida o apagada (WebGL, sin librerías).
//
// Parte de tres fotos: la original con todo encendido, la misma sin luces («noche») y las máscaras que
// dicen qué parte ilumina cada zona. La luz se suma como en la realidad: con todo encendido se ve la
// foto original, sin tocar. El color de una zona se cambia sobre su propia luz, así las sombras y la
// textura de la pared quedan como estaban.

import { MAX_LUCES, type Escena } from "@/lib/mostrador/lineas"

const VERTICE = `
attribute vec2 p;
varying vec2 v;
void main() { v = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }`

// La zona MAX_LUCES es el resto de la foto: lo que no está en ninguna máscara.
const FRAGMENTO = `
precision highp float;
#define N ${MAX_LUCES + 1}
varying vec2 v;
uniform sampler2D foto, noche, masA, masB;
uniform vec4 marco;
uniform float fuerza[N];
uniform vec4 color[N];
uniform vec3 blanco;
uniform float agua[N];
uniform float t;

vec3 tenir(vec3 c, vec4 k) {
  float l = max(c.r, max(c.g, c.b));
  float gris = dot(c, vec3(.299, .587, .114));
  // Lo más brillante tira a blanco, como cuando la cámara se encandila.
  vec3 n = mix(k.rgb * mix(l, gris, .35) * 1.15, vec3(l), smoothstep(.82, 1., gris) * .75);
  return mix(c, n, k.a);
}

// Red de luz que hace el agua en movimiento.
float reflejos(vec2 p) {
  vec2 i = p;
  float c = 1.;
  for (int n = 1; n < 5; n++) {
    float s = t * .55 * (1. - 3.5 / float(n));
    i = p + vec2(cos(s - i.x) + sin(s + i.y), sin(s - i.y) + cos(s + i.x));
    c += 1. / length(vec2(p.x * .005 / sin(i.x + s), p.y * .005 / cos(i.y + s)));
  }
  return pow(abs(1.17 - pow(c / 4., 1.4)), 8.);
}

void main() {
  vec2 uv = marco.xy + vec2(v.x, 1. - v.y) * marco.zw;
  vec3 a = texture2D(masA, uv).rgb;
  vec3 b = texture2D(masB, uv).rgb;
  float m[N];
  m[0] = a.r; m[1] = a.g; m[2] = a.b; m[3] = b.r; m[4] = b.g; m[5] = b.b;
  float suma = a.r + a.g + a.b + b.r + b.g + b.b;
  m[6] = max(0., 1. - suma);
  float escala = 1. / max(1., suma);

  float olas = 0.;
  for (int i = 0; i < N; i++) olas += m[i] * agua[i] * fuerza[i];
  // Más lejos, las olas se ven más juntas.
  float lejos = 1. / max(.08, uv.y - .5);
  vec2 q = vec2((uv.x - .5) * lejos * 5., lejos * 7.);
  vec2 onda = olas * vec2(sin(q.y * 2.1 + t * 1.3) + .7 * sin(q.x * 1.7 - q.y + t), cos(q.x * 1.3 + q.y * 1.9 - t * 1.1)) * vec2(.0016, .0011);

  vec3 on = texture2D(foto, uv + onda).rgb;
  vec3 off = texture2D(noche, uv).rgb;
  vec3 luz = max(on - off, 0.);
  vec3 sombra = min(on - off, 0.);

  vec3 c = off;
  for (int i = 0; i < N; i++) {
    float f = m[i] * escala * fuerza[i];
    c += (tenir(luz, color[i]) * blanco + sombra) * f;
  }
  if (olas > .01) c *= 1. + olas * (.55 * min(1., reflejos(mod(q * 1.4, 6.28318) - 250.)) - .06);
  gl_FragColor = vec4(c, 1.);
}`

export interface EstadoLuz {
  /** De 0 a 1. */
  fuerza: number
  /** Color nuevo; null = el de la foto. */
  color: string | null
}

const cargarImagen = (src: string) =>
  new Promise<HTMLImageElement>((listo, falla) => {
    const img = new Image()
    img.crossOrigin = "anonymous"
    img.onload = () => listo(img)
    img.onerror = () => falla(new Error("foto"))
    img.src = src
  })

const recordadas = new Map<string, Promise<HTMLImageElement>>()
/** Las fotos ya pedidas se reutilizan: pasar de una escena a otra no espera a la red. */
export function imagen(src: string): Promise<HTMLImageElement> {
  const ya = recordadas.get(src)
  if (ya) return ya
  const p = cargarImagen(src)
  p.catch(() => recordadas.delete(src))
  recordadas.set(src, p)
  return p
}

export const mediosDe = (e: Escena) => [e.foto, ...(e.noche ? [e.noche] : []), ...(e.mascaras ?? [])].map((m) => m.src)

/** Qué parte de la foto se ve al llenar un rectángulo, en coordenadas de la foto. */
export function recorte(foto: { w: number; h: number }, foco: [number, number], ancho: number, alto: number) {
  const r = (ancho / alto) / (foto.w / foto.h)
  const w = Math.min(1, r)
  const h = Math.min(1, 1 / r)
  return { x: (1 - w) * foco[0], y: (1 - h) * foco[1], w, h }
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)

/** Luz blanca de cierta temperatura, relativa a la de la foto (aproximación de Tanner Helland). */
export function tinteBlanco(k: number, base: number): [number, number, number] {
  const de = (kelvin: number) => {
    const x = kelvin / 100
    return [
      x <= 66 ? 255 : 329.7 * (x - 60) ** -0.1332,
      x <= 66 ? 99.47 * Math.log(x) - 161.12 : 288.12 * (x - 60) ** -0.0755,
      x >= 66 ? 255 : x <= 19 ? 0 : 138.52 * Math.log(x - 10) - 305.04,
    ].map((c) => (Math.min(255, Math.max(1, c)) / 255) ** 1.1)
  }
  const [a, b] = [de(k), de(base)]
  return [a[0] / b[0], a[1] / b[1], a[2] / b[2]]
}

const N = MAX_LUCES + 1
const SUBIDA_MS = 1100
const BAJADA_MS = 420
/** Enciende rápido al principio y se asienta, como una lámpara. */
const curva = (x: number) => 1 - (1 - x) ** 3

export class MotorLuz {
  private gl: WebGLRenderingContext
  private u: Record<string, WebGLUniformLocation | null> = {}
  private texturas: WebGLTexture[] = []
  private escena: Escena | null = null
  private ahora = new Float32Array(N)
  private anim = Array.from({ length: N }, () => ({ de: 0, a: 0, desde: 0, dura: 1 }))
  private colores = Array.from({ length: N }, () => ({ rgb: [1, 1, 1], va: [1, 1, 1], a: 0, meta: 0 }))
  private blanco: [number, number, number] = [1, 1, 1]
  private cuadro = 0
  private ultimo = 0
  private vivo = true
  /** Sin animaciones: los cambios se ven de golpe. */
  quieto = false

  /** null: este dispositivo no puede. */
  static crear(canvas: HTMLCanvasElement): MotorLuz | null {
    try {
      const gl = canvas.getContext("webgl", { alpha: false, antialias: false, powerPreference: "low-power" })
      return gl ? new MotorLuz(canvas, gl) : null
    } catch {
      return null
    }
  }

  private constructor(private canvas: HTMLCanvasElement, gl: WebGLRenderingContext) {
    this.gl = gl
    const programa = gl.createProgram()
    for (const [tipo, codigo] of [[gl.VERTEX_SHADER, VERTICE], [gl.FRAGMENT_SHADER, FRAGMENTO]] as const) {
      const s = gl.createShader(tipo)!
      gl.shaderSource(s, codigo)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "sombreador")
      gl.attachShader(programa, s)
    }
    gl.linkProgram(programa)
    if (!gl.getProgramParameter(programa, gl.LINK_STATUS)) throw new Error("programa")
    gl.useProgram(programa)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const p = gl.getAttribLocation(programa, "p")
    gl.enableVertexAttribArray(p)
    gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0)
    for (const n of ["foto", "noche", "masA", "masB", "marco", "fuerza", "color", "blanco", "agua", "t"]) this.u[n] = gl.getUniformLocation(programa, n)
    ;["foto", "noche", "masA", "masB"].forEach((n, i) => gl.uniform1i(this.u[n], i))
  }

  private textura(i: number, img: HTMLImageElement | null) {
    const { gl } = this
    gl.activeTexture(gl.TEXTURE0 + i)
    this.texturas[i] ??= gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, this.texturas[i])
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
    if (img) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img)
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0]))
  }

  get vacio() {
    return this.escena === null
  }

  /** Cambia de escena, a oscuras. false: mientras cargaba dejó de hacer falta (`vigente`). */
  async cargar(escena: Escena, vigente: () => boolean = () => true): Promise<boolean> {
    const [foto, noche, a, b] = await Promise.all([
      imagen(escena.foto.src), imagen(escena.noche!.src), imagen(escena.mascaras![0].src), escena.mascaras![1] ? imagen(escena.mascaras![1].src) : null,
    ])
    if (!this.vivo || !vigente()) return false
    ;[foto, noche, a, b].forEach((img, i) => this.textura(i, img))
    this.escena = escena
    this.ahora.fill(0)
    this.anim.forEach((x) => Object.assign(x, { de: 0, a: 0 }))
    this.colores.forEach((c) => Object.assign(c, { a: 0, meta: 0 }))
    this.gl.uniform1fv(this.u.agua, Array.from({ length: N }, (_, i) => (escena.luces[i]?.agua && !this.quieto ? 1 : 0)))
    this.medir()
    return true
  }

  medir() {
    const { canvas, gl, escena } = this
    if (!escena || canvas.clientWidth === 0) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2, 2200 / canvas.clientWidth)
    const w = Math.round(canvas.clientWidth * dpr)
    const h = Math.round(canvas.clientHeight * dpr)
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
      gl.viewport(0, 0, w, h)
    }
    const m = recorte(escena.foto, escena.foco, w, h)
    gl.uniform4f(this.u.marco, m.x, m.y, m.w, m.h)
    this.pedir()
  }

  /** Una luz por zona y al final la del resto de la foto. Si cambian varias, `espera` ms entre una y otra. */
  poner(estados: EstadoLuz[], blanco: [number, number, number], espera = 0) {
    const t = performance.now()
    this.blanco = blanco
    const ultima = N - 1
    let orden = 0
    for (let i = 0; i < N; i++) {
      const e = i === ultima ? estados[estados.length - 1] : i < estados.length - 1 ? estados[i] : undefined
      const meta = e?.fuerza ?? 0
      const x = this.anim[i]
      if (x.a !== meta) {
        Object.assign(x, { de: this.ahora[i], a: meta, desde: t + (i === ultima ? 0 : orden++ * espera), dura: this.quieto ? 1 : meta > this.ahora[i] ? SUBIDA_MS : BAJADA_MS })
      }
      const c = this.colores[i]
      if (e?.color) {
        c.va = rgb(e.color)
        // Desde el color de la foto entra directo; entre dos colores pasa de uno al otro.
        if (c.a === 0) c.rgb = c.va
      }
      c.meta = e?.color ? 1 : 0
    }
    this.pedir()
  }

  private pedir() {
    if (this.vivo && this.cuadro === 0) this.cuadro = requestAnimationFrame(this.dibujar)
  }

  private dibujar = (t: number) => {
    this.cuadro = 0
    const { gl, escena } = this
    if (!this.vivo || !escena || gl.isContextLost()) return
    let sigue = false
    const hayAgua = !this.quieto && escena.luces.some((z, i) => z.agua && this.ahora[i] > 0.01)
    const paso = Math.min(1, (t - this.ultimo) / 260)
    this.anim.forEach((x, i) => {
      const avance = Math.min(1, Math.max(0, (t - x.desde) / x.dura))
      this.ahora[i] = x.de + (x.a - x.de) * curva(avance)
      if (avance < 1) sigue = true
    })
    const color = new Float32Array(N * 4)
    this.colores.forEach((c, i) => {
      c.a = this.quieto || Math.abs(c.meta - c.a) < 0.01 ? c.meta : c.a + (c.meta - c.a) * paso
      const lejos = c.va.some((x, k) => Math.abs(x - c.rgb[k]) > 0.004)
      c.rgb = lejos && !this.quieto ? c.rgb.map((x, k) => x + (c.va[k] - x) * paso) : c.va
      if (c.a !== c.meta || lejos) sigue = true
      color.set([...c.rgb, c.a], i * 4)
    })
    this.ultimo = t
    gl.uniform1fv(this.u.fuerza, this.ahora)
    gl.uniform4fv(this.u.color, color)
    gl.uniform3fv(this.u.blanco, this.blanco)
    // Las olas usan senos: con el tiempo acotado no pierden precisión después de un rato.
    gl.uniform1f(this.u.t, (t / 1000) % 628.318)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    if (sigue || hayAgua) this.pedir()
  }

  destruir() {
    this.vivo = false
    cancelAnimationFrame(this.cuadro)
    // Los navegadores admiten pocos lienzos así a la vez: se devuelve en el momento.
    this.gl.getExtension("WEBGL_lose_context")?.loseContext()
  }
}

/** Qué zona se tocó: lee la máscara en ese punto. null: ninguna. */
export async function zonaEn(escena: Escena, x: number, y: number): Promise<number | null> {
  const partes = await Promise.all((escena.mascaras ?? []).map((m) => imagen(m.src)))
  const lienzo = document.createElement("canvas")
  lienzo.width = lienzo.height = 1
  const ctx = lienzo.getContext("2d", { willReadFrequently: true })
  if (!ctx) return null
  let mejor: number | null = null
  let valor = 90
  partes.forEach((img, i) => {
    ctx.drawImage(img, x * img.naturalWidth, y * img.naturalHeight, 1, 1, 0, 0, 1, 1)
    const px = ctx.getImageData(0, 0, 1, 1).data
    for (let k = 0; k < 3; k++) if (px[k] > valor && i * 3 + k < escena.luces.length) [mejor, valor] = [i * 3 + k, px[k]]
  })
  return mejor
}
