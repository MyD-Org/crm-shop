// La luz de cada luminaria, sin juntar ninguna con otra. three.js arma el sombreado con una cantidad fija
// de focos y pocos pueden dar sombra; acá esos pocos son los suyos y el resto llega a los materiales por
// una textura con un renglón por luz, con la misma cuenta. Así se ven iguales y no hay tope.

import { DataTexture, FloatType, NearestFilter, RGBAFormat, Vector3, type Camera, type MeshStandardMaterial, type SpotLight } from "three"

const MAX = 128
const TEXELES = 3

export interface Haz {
  desde: Vector3
  /** Hacia dónde apunta, unitario. */
  hacia: Vector3
  /** Mitad del ángulo en radianes, y qué parte del borde se desvanece. */
  angulo: number
  borde: number
  intensidad: number
}

/**
 * Cuáles dan sombra: las que se orientan primero, y en el orden en que se pusieron. Depende sólo de qué
 * luces hay, nunca de adónde apuntan: mover una no puede cambiar cómo se ve otra.
 */
export function repartir<T extends { orientable: boolean }>(luces: T[], max: number): { con: T[]; sin: T[] } {
  const orden = [...luces.filter((l) => l.orientable), ...luces.filter((l) => !l.orientable)]
  return { con: orden.slice(0, max), sin: orden.slice(max) }
}

const PARS = "uniform highp sampler2D hacesTex;\nuniform int hacesCuantos;\n"
const LUZ = `
#if defined( RE_Direct )
for ( int i = 0; i < hacesCuantos; i ++ ) {
  vec4 a = texelFetch( hacesTex, ivec2( i * ${TEXELES}, 0 ), 0 );
  vec4 b = texelFetch( hacesTex, ivec2( i * ${TEXELES} + 1, 0 ), 0 );
  vec3 l = a.xyz - geometryPosition;
  float lejos = length( l );
  directLight.direction = l / lejos;
  float f = getSpotAttenuation( a.w, b.w, dot( directLight.direction, b.xyz ) );
  if ( f > 0.0 ) {
    directLight.color = texelFetch( hacesTex, ivec2( i * ${TEXELES} + 2, 0 ), 0 ).rgb * f * getDistanceAttenuation( lejos, 0.0, 2.0 );
    directLight.visible = true;
    RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  }
}
#endif
`

export class Haces {
  private datos = new Float32Array(MAX * TEXELES * 4)
  private tex = { value: new DataTexture(this.datos, MAX * TEXELES, 1, RGBAFormat, FloatType, undefined, undefined, undefined, NearestFilter, NearestFilter) }
  private cuantos = { value: 0 }

  /** Hace que un material reciba estas luces. */
  llegarA(m: MeshStandardMaterial) {
    m.onBeforeCompile = (s) => {
      s.uniforms.hacesTex = this.tex
      s.uniforms.hacesCuantos = this.cuantos
      s.fragmentShader = PARS + s.fragmentShader.replace("#include <lights_fragment_begin>", `#include <lights_fragment_begin>${LUZ}`)
    }
  }

  poner(haces: Haz[], tono: { r: number; g: number; b: number }, camara: Camera) {
    const n = Math.min(MAX, haces.length)
    const p = new Vector3()
    for (let i = 0; i < n; i++) {
      const h = haces[i]
      const k = i * TEXELES * 4
      p.copy(h.desde).applyMatrix4(camara.matrixWorldInverse).toArray(this.datos, k)
      this.datos[k + 3] = Math.cos(h.angulo)
      p.copy(h.hacia).negate().transformDirection(camara.matrixWorldInverse).toArray(this.datos, k + 4)
      this.datos[k + 7] = Math.cos(h.angulo * (1 - h.borde))
      this.datos[k + 8] = tono.r * h.intensidad
      this.datos[k + 9] = tono.g * h.intensidad
      this.datos[k + 10] = tono.b * h.intensidad
    }
    this.cuantos.value = n
    this.tex.value.needsUpdate = true
  }

  dispose() { this.tex.value.dispose() }
}

/** Lo mismo, en un foco de three.js (que además da sombra). */
export function enFoco(f: SpotLight, h: Haz | undefined, tono: { r: number; g: number; b: number }) {
  if (!h) { f.intensity = 0; return }
  f.position.copy(h.desde)
  f.target.position.copy(h.desde).add(h.hacia)
  f.angle = h.angulo
  f.penumbra = h.borde
  f.color.setRGB(tono.r, tono.g, tono.b)
  f.intensity = h.intensidad
}
