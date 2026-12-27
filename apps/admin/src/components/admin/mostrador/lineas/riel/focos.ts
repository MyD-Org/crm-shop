// La placa de video puede con pocos focos a la vez: cuando hay más luces, las parecidas y cercanas se
// iluminan como una sola. Se siguen viendo todas; lo que se junta es la luz que tiran.

export interface Foco {
  p: [number, number, number]
  /** Hacia dónde apunta, unitario. */
  d: [number, number, number]
  grados: number
  w: number
}

const lejos = (a: Foco, b: Foco) =>
  Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1], a.p[2] - b.p[2])
  + 3 * Math.hypot(a.d[0] - b.d[0], a.d[1] - b.d[1], a.d[2] - b.d[2])
  + Math.abs(a.grados - b.grados) / 12

function juntar(a: Foco, b: Foco): Foco {
  const w = a.w + b.w || 1
  const mezcla = (x: [number, number, number], y: [number, number, number]) => x.map((v, i) => (v * a.w + y[i] * b.w) / w) as [number, number, number]
  const d = mezcla(a.d, b.d)
  const n = Math.hypot(...d) || 1
  return { p: mezcla(a.p, b.p), d: d.map((v) => v / n) as Foco["d"], grados: Math.max(a.grados, b.grados), w: a.w + b.w }
}

export function agrupar(focos: Foco[], max: number): Foco[] {
  const r = [...focos]
  while (r.length > max) {
    let mejor: [number, number, number] = [0, 1, Infinity]
    for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) {
      const l = lejos(r[i], r[j])
      if (l < mejor[2]) mejor = [i, j, l]
    }
    const [i, j] = mejor
    r[i] = juntar(r[i], r[j])
    r.splice(j, 1)
  }
  return r
}
