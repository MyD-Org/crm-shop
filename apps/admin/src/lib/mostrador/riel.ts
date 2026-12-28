// Armador de rieles magnéticos (puro): dónde va cada tramo en el ambiente, dónde entra cada luz y qué
// hay que comprar para que funcione. Reglas del fabricante: el riel soporta 4,2 A (200 W a 48 V) y admite
// una sola fuente por línea, así que con más luces el recorrido se separa en líneas independientes; las
// fuentes dimerizables no sirven con luces smart; el acople del Slim conduce y los de Embutir y Bold no,
// por eso llevan además un extensor eléctrico.

export const SISTEMAS = ["slim", "embutir", "bold"] as const
export type Sistema = (typeof SISTEMAS)[number]
export type ColorRiel = "negro" | "blanco"
export type Forma = "recta" | "ele" | "cuadro" | "pared"
/** Cómo se maneja la intensidad. */
export type Control = "simple" | "dimerizable" | "smart"
export type Montaje = "aplicar" | "colgar"

export type Cuerpo =
  | "difuso" | "panal" | "focal" | "spot" | "doble"
  | "colgante-opal" | "colgante-focal" | "colgante-cilindro"
  | "esfera-opal" | "esfera-focal" | "tubo" | "flexible"

export interface TipoLuz {
  id: string
  nombre: string
  cuerpo: Cuerpo
  familia: string
  /** Lo que la distingue dentro de la familia; color y control los pone el armado. */
  valores: Record<string, string>
  w: number
  /** Lo que ocupa sobre el riel, en metros. */
  ancho: number
  /** Medida del cuerpo en metros: largo de un módulo o un tubo, diámetro de un spot o una esfera. */
  medida: number
  /** Cuánto baja desde el riel, en metros, para dibujarla a escala. */
  alto?: number
  /** Apertura en grados. */
  haz: number
}

export const AMBIENTES = ["living", "cocina", "local", "dormitorio"] as const
export type AmbienteId = (typeof AMBIENTES)[number]

export interface ConfiguradorRiel {
  titulo: string
  sistemas: { id: Sistema; nombre: string; texto: string; colores: ColorRiel[]; formas: Forma[] }[]
  luces: TipoLuz[]
  /** Recorridos ya armados para empezar; el primero es el que se ve al entrar. */
  ejemplos: Ejemplo[]
  /** Id de producto por pieza; ver `piezasDe`. */
  piezas: Record<string, string>
}

export interface LuzPuesta {
  id: string
  tipo: string
  tramo: number
  /** Centro, en metros desde el comienzo del tramo. */
  en: number
  color: ColorRiel
  /** Hacia dónde apunta, en grados: giro e inclinación. */
  giro: number
  inclina: number
}

export interface Armado {
  sistema: Sistema
  color: ColorRiel
  montaje: Montaje
  forma: Forma
  /** Metros del tramo principal y del segundo (L, rectángulo o bajada por la pared). */
  a: number
  b: number
  control: Control
  luces: LuzPuesta[]
}

export interface Ejemplo {
  id: string
  nombre: string
  ambiente: AmbienteId
  armado: Omit<Armado, "luces"> & { luces: Omit<LuzPuesta, "id">[] }
}

type V3 = [number, number, number]
export interface Tramo {
  desde: V3
  /** Unitario. */
  hacia: V3
  largo: number
  /** Unitario: del techo o la pared hacia el ambiente. */
  normal: V3
  donde: "techo" | "pared"
}

/** Ambiente en metros: x a lo ancho, y hacia arriba, z hacia quien mira; el fondo está en z = 0. */
export const AMBIENTE = { ancho: 7, alto: 2.7, fondo: 5.2 }
export const LARGO = { min: 1, max: 6 }
/** Tope del segundo tramo, por forma. */
export const LARGO_B: Record<Forma, { min: number; max: number }> = {
  recta: { min: 0, max: 0 }, ele: { min: 1, max: 4 }, cuadro: { min: 1, max: 4 }, pared: { min: 1, max: 2 },
}

const ABAJO: V3 = [0, -1, 0]

export function tramosDe({ forma, a, b }: Pick<Armado, "forma" | "a" | "b">): Tramo[] {
  const y = AMBIENTE.alto
  const techo = (desde: V3, hacia: V3, largo: number): Tramo => ({ desde, hacia, largo, normal: ABAJO, donde: "techo" })
  const izq = -a / 2
  if (forma === "recta") return [techo([izq, y, 2], [1, 0, 0], a)]
  if (forma === "pared") {
    // Viene por el techo hasta el fondo y baja por la pared.
    return [
      techo([0, y, a], [0, 0, -1], a),
      { desde: [0, y, 0], hacia: ABAJO, largo: b, normal: [0, 0, 1], donde: "pared" },
    ]
  }
  const z = forma === "ele" ? 1.1 : Math.max(0.7, (AMBIENTE.fondo - 0.9 - b) / 2)
  const largoA = techo([izq, y, z], [1, 0, 0], a)
  if (forma === "ele") return [largoA, techo([izq + a, y, z], [0, 0, 1], b)]
  return [
    largoA,
    techo([izq + a, y, z], [0, 0, 1], b),
    techo([izq + a, y, z + b], [-1, 0, 0], a),
    techo([izq, y, z + b], [0, 0, -1], b),
  ]
}

const BORDE = 0.06
const AIRE = 0.02

export const cuelga = (c: Cuerpo) => c.startsWith("colgante")

/** Dónde entra una luz de ese ancho lo más cerca posible de `en`; null si no hay lugar. */
export function lugarLibre(tramo: Tramo, ocupados: { en: number; ancho: number }[], ancho: number, en: number): number | null {
  const min = BORDE + ancho / 2
  const max = tramo.largo - BORDE - ancho / 2
  if (max < min) return null
  const choca = (x: number) => ocupados.some((o) => Math.abs(o.en - x) < (o.ancho + ancho) / 2 + AIRE - 1e-9)
  const acotar = (x: number) => Math.min(max, Math.max(min, x))
  const posibles = [acotar(en)]
  for (const o of ocupados) {
    const d = (o.ancho + ancho) / 2 + AIRE
    for (const x of [o.en - d, o.en + d]) if (x >= min - 1e-9 && x <= max + 1e-9) posibles.push(x)
  }
  const libres = posibles.filter((x) => !choca(x))
  return libres.length === 0 ? null : libres.reduce((m, x) => (Math.abs(x - en) < Math.abs(m - en) ? x : m))
}

/** Junto a la elegida o a la última; si no hay ninguna, en el medio del primer tramo donde entre. */
export function lugarPara(a: Armado, tipos: TipoLuz[], tipo: TipoLuz, cerca?: { tramo: number; en: number }): { tramo: number; en: number } | null {
  const tramos = tramosDe(a)
  const inicio = cerca ?? { tramo: 0, en: tramos[0].largo / 2 }
  for (const i of [inicio.tramo, ...tramos.map((_, k) => k).filter((k) => k !== inicio.tramo)]) {
    const tramo = tramos[i]
    if (!tramo || (tramo.donde === "pared" && cuelga(tipo.cuerpo))) continue
    const en = lugarLibre(tramo, ocupadosDe(a.luces, tipos, i), tipo.ancho, i === inicio.tramo ? inicio.en : tramo.largo / 2)
    if (en !== null) return { tramo: i, en: redondear(en) }
  }
  return null
}

const ocupadosDe = (luces: LuzPuesta[], tipos: TipoLuz[], tramo: number, menos?: string) =>
  luces.filter((l) => l.tramo === tramo && l.id !== menos).map((l) => ({ en: l.en, ancho: tipos.find((t) => t.id === l.tipo)?.ancho ?? 0 }))

/**
 * Dónde poner una luz más sin pasar lo que soporta el riel: cerca de lo pedido y, si esa parte ya está
 * completa, en el riel siguiente que tenga resto. Dice qué falta si no se puede.
 */
export function lugarConCarga(a: Armado, tipos: TipoLuz[], tipo: TipoLuz, cerca?: { tramo: number; en: number }): { tramo: number; en: number } | "lugar" | "carga" {
  const centros = tramosDe(a).flatMap((t, tramo) => {
    let desde = 0
    return cortes(t.largo).map((l) => ({ tramo, en: (desde += l) - l / 2 }))
  })
  let falta: "lugar" | "carga" = "lugar"
  for (const x of [cerca, ...centros]) {
    const lugar = lugarPara(a, tipos, tipo, x)
    if (!lugar) continue
    const con = { ...a, luces: [...a.luces, { id: "", tipo: tipo.id, color: a.color, giro: 0, inclina: 0, ...lugar }] }
    if (separar(con, tipos)) return lugar
    falta = "carga"
  }
  return falta
}

/** La lleva hasta donde se arrastró, sin encimarla ni pasarse de carga; si ahí no va, queda donde estaba. */
export function moverLuz(a: Armado, tipos: TipoLuz[], id: string, tramo: number, en: number): Armado {
  const luz = a.luces.find((l) => l.id === id)
  const tipo = tipos.find((t) => t.id === luz?.tipo)
  const destino = tramosDe(a)[tramo]
  if (!luz || !tipo || !destino || (destino.donde === "pared" && cuelga(tipo.cuerpo))) return a
  const libre = lugarLibre(destino, ocupadosDe(a.luces, tipos, tramo, id), tipo.ancho, en)
  if (libre === null || (tramo === luz.tramo && redondear(libre) === luz.en)) return a
  const movida = { ...a, luces: a.luces.map((l) => (l.id === id ? { ...l, tramo, en: redondear(libre) } : l)) }
  return separar(movida, tipos) ? movida : a
}

const redondear = (n: number) => Math.round(n * 1000) / 1000

/** Vuelve a acomodar las luces cuando cambia el recorrido; las que ya no entran se van. */
export function acomodar(armado: Armado, tipos: TipoLuz[]): Armado {
  const tramos = tramosDe(armado)
  const puestas: LuzPuesta[] = []
  for (const l of armado.luces) {
    const tipo = tipos.find((t) => t.id === l.tipo)
    if (!tipo) continue
    const orden = [l.tramo, ...tramos.map((_, i) => i).filter((i) => i !== l.tramo)]
    for (const i of orden) {
      const tramo = tramos[i]
      if (!tramo || (tramo.donde === "pared" && cuelga(tipo.cuerpo))) continue
      const ocupados = puestas.filter((p) => p.tramo === i).map((p) => ({ en: p.en, ancho: tipos.find((t) => t.id === p.tipo)!.ancho }))
      const en = lugarLibre(tramo, ocupados, tipo.ancho, Math.min(l.en, tramo.largo))
      if (en === null) continue
      puestas.push({ ...l, tramo: i, en: redondear(en) })
      break
    }
  }
  return { ...armado, luces: puestas }
}

/** Rieles enteros para cubrir un largo: los menos posibles. */
export function cortes(metros: number): number[] {
  const r: number[] = []
  for (let m = Math.round(metros); m > 0; ) {
    const n = Math.min(3, m)
    r.push(n)
    m -= n
  }
  return r
}

const FUENTES: Record<"simple" | "dimerizable", number[]> = { simple: [50, 100, 200], dimerizable: [100, 200] }
/** Lo que soporta una línea de riel. */
export const MAX_W = 200
/** Se elige una fuente que quede al 80 % como mucho; si no hay más grande, la de 200 W. */
const RESERVA = 0.8

const vatios = (l: LuzPuesta, tipos: TipoLuz[]) => tipos.find((t) => t.id === l.tipo)?.w ?? 0
export const potencia = (a: Armado, tipos: TipoLuz[]) => a.luces.reduce((s, l) => s + vatios(l, tipos), 0)

export function fuentePara(w: number, control: Control): number | null {
  if (w > MAX_W) return null
  const opciones = FUENTES[control === "dimerizable" ? "dimerizable" : "simple"]
  return opciones.find((f) => w <= f * RESERVA) ?? MAX_W
}

type Junta = "recta" | "esquina" | "vertical"
interface Union {
  tipo: Junta
  /** Dónde arranca el riel que sigue. */
  tramo: number
  en: number
}

export interface Separacion {
  /** Vatios de cada línea independiente, en el orden del recorrido. */
  lineas: number[]
  /** Uniones por las que pasa corriente y uniones donde se corta, por tipo. */
  unidas: Record<Junta, number>
  cortadas: Record<Junta, number>
  /** Dónde se separa una línea de la otra. */
  cortes: { tramo: number; en: number }[]
}

/** Los rieles del recorrido, uno detrás del otro, con los vatios que cuelgan de cada uno y cómo se unen. */
function cadena(a: Armado, tipos: TipoLuz[]) {
  const w: number[] = []
  const juntas: Union[] = []
  tramosDe(a).forEach((t, i) => {
    let desde = 0
    cortes(t.largo).forEach((largo, k, todos) => {
      if (w.length > 0) juntas.push({ tipo: k > 0 ? "recta" : t.donde === "pared" ? "vertical" : "esquina", tramo: i, en: desde })
      const hasta = k === todos.length - 1 ? Infinity : desde + largo
      w.push(a.luces.reduce((s, l) => (l.tramo === i && l.en >= desde && l.en < hasta ? s + vatios(l, tipos) : s), 0))
      desde = hasta
    })
  })
  const cerrada = a.forma === "cuadro"
  if (cerrada) juntas.push({ tipo: "esquina", tramo: 0, en: 0 })
  return { w, juntas, cerrada }
}

/**
 * Cómo repartir el recorrido para que ninguna línea pase de lo que soporta: las menos posibles, cortando
 * en las uniones rectas antes que en las esquinas y dejando las cargas parejas. null si ni así alcanza:
 * hay más de 200 W sobre un mismo riel.
 */
export function separar(a: Armado, tipos: TipoLuz[]): Separacion | null {
  const { w, juntas, cerrada } = cadena(a, tipos)
  let mejor: { puntaje: [number, number, number]; lineas: number[]; corta: boolean[] } | null = null
  for (let bits = 0; bits < 1 << juntas.length; bits++) {
    const corta = juntas.map((_, i) => (bits >> i) % 2 === 1)
    const cuantas = corta.filter(Boolean).length
    // Un anillo cortado en un solo lugar sigue siendo una línea.
    if (cerrada && cuantas === 1) continue
    // En un anillo la primera línea empieza después de un corte.
    const inicio = cerrada && cuantas > 0 ? (corta.lastIndexOf(true) + 1) % w.length : 0
    const lineas = [0]
    for (let k = 0; k < w.length; k++) {
      const i = (inicio + k) % w.length
      if (k > 0 && corta[(i - 1 + juntas.length) % juntas.length]) lineas.push(0)
      lineas[lineas.length - 1] += w[i]
    }
    if (lineas.some((x) => x > MAX_W)) continue
    const puntaje: [number, number, number] = [lineas.length, corta.filter((x, i) => x && juntas[i].tipo !== "recta").length, Math.max(...lineas)]
    if (!mejor || menor(puntaje, mejor.puntaje)) mejor = { puntaje, lineas, corta }
  }
  if (!mejor) return null
  const { lineas, corta } = mejor
  const contar = (cortadas: boolean) => {
    const r: Record<Junta, number> = { recta: 0, esquina: 0, vertical: 0 }
    juntas.forEach((j, i) => { if (corta[i] === cortadas) r[j.tipo] += 1 })
    return r
  }
  return {
    lineas, unidas: contar(false), cortadas: contar(true),
    cortes: juntas.flatMap(({ tramo, en }, i) => (corta[i] ? [{ tramo, en }] : [])),
  }
}

function menor(a: number[], b: number[]): boolean {
  const i = a.findIndex((x, k) => x !== b[k])
  return i >= 0 && a[i] < b[i]
}

/** Clave de `piezas` → cuántas. Sin las luces. */
export function piezasDe(a: Armado, tipos: TipoLuz[]): Record<string, number> {
  const r: Record<string, number> = {}
  const sumar = (clave: string, n: number) => { if (n > 0) r[clave] = (r[clave] ?? 0) + n }
  const rieles = tramosDe(a).flatMap((t) => cortes(t.largo))
  for (const m of rieles) sumar(`${a.sistema}.${a.color}.riel${m}`, 1)
  const s = separar(a, tipos)
  // Sin reparto posible se cuenta como una sola línea, y sin fuente.
  const { unidas, cortadas, lineas } = s ?? { ...separar({ ...a, luces: [] }, tipos)!, lineas: [] }
  // El acople del Slim lleva la corriente: donde se separan las líneas, no va. Los otros sólo sujetan.
  const acoples = (j: Junta) => unidas[j] + (a.sistema === "slim" ? 0 : cortadas[j])
  sumar(`${a.sistema}.${a.color}.union`, acoples("recta"))
  sumar(`${a.sistema}.${a.color}.esquina`, acoples("esquina"))
  sumar(`${a.sistema}.${a.color}.vertical`, acoples("vertical"))
  if (a.sistema !== "slim") {
    sumar(`conductor.${a.color}.recto`, unidas.recta)
    // En un recorrido cerrado de una sola línea, la última esquina no hace falta alimentarla.
    const sobra = a.forma === "cuadro" && lineas.length <= 1 ? 1 : 0
    sumar(`conductor.${a.color}.ele`, unidas.vertical + unidas.esquina - sobra)
  }
  if (a.sistema === "bold") sumar(a.montaje === "colgar" ? "bold.colgar" : "bold.aplicar", rieles.length)
  for (const w of lineas) {
    if (w > 0) sumar(`fuente.${a.control === "dimerizable" ? "dimerizable" : "simple"}.${a.color}.${fuentePara(w, a.control)}`, 1)
  }
  return r
}

/** Los valores de la familia que le tocan a una luz puesta. */
export const valoresDe = (tipo: TipoLuz, l: Pick<LuzPuesta, "color">, control: Control): Record<string, string> => ({
  ...tipo.valores, color: l.color, control: control === "smart" ? "smart" : "dimerizable",
})

const NOMBRE_SISTEMA: Record<Sistema, string> = { slim: "Slim", embutir: "Embutir", bold: "Bold" }
const NOMBRE_PIEZA: Record<string, string> = {
  riel1: "Riel de 1 m", riel2: "Riel de 2 m", riel3: "Riel de 3 m", union: "Unión recta", esquina: "Esquina", vertical: "Esquina de techo a pared",
}

/** Cómo se llama una pieza de `piezasDe` en la lista. */
export function nombrePieza(clave: string): string {
  const [a, b, c] = clave.split(".")
  if (a === "conductor") return `Conexión eléctrica ${c === "ele" ? "de esquina" : "recta"}, ${b}`
  if (a === "bold" && c === undefined) return b === "colgar" ? "Kit para colgar" : "Kit para aplicar al techo"
  if (a === "fuente") return `Fuente ${b === "dimerizable" ? "dimerizable " : ""}de ${clave.split(".")[3]} W, ${c}`
  return `${NOMBRE_PIEZA[c] ?? c} ${NOMBRE_SISTEMA[a as Sistema] ?? a}, ${b}`
}

/** Lo que impediría armar o cobrar bien un riel, dicho para quien carga la línea. */
export function problemasDeRiel(c: ConfiguradorRiel, familias: ReadonlySet<string>): string[] {
  const p: string[] = []
  const tipos = new Set(c.luces.map((t) => t.id))
  if (c.ejemplos.length === 0) p.push("armador: hace falta al menos un ejemplo.")
  if (tipos.size !== c.luces.length) p.push("armador: hay luces repetidas.")
  for (const t of c.luces) {
    if (!familias.has(t.familia)) p.push(`armador: la luz «${t.id}» es de «${t.familia}», que no existe.`)
    if (!(t.w > 0 && t.ancho > 0 && t.medida > 0 && t.haz > 0)) p.push(`armador: a la luz «${t.id}» le falta una medida.`)
  }
  for (const e of c.ejemplos) {
    const s = c.sistemas.find((x) => x.id === e.armado.sistema)
    if (!s || !s.colores.includes(e.armado.color) || !s.formas.includes(e.armado.forma)) p.push(`armador: el ejemplo «${e.id}» pide un riel que no se ofrece.`)
    if (!AMBIENTES.includes(e.ambiente)) p.push(`armador: el ambiente «${e.ambiente}» no existe.`)
    for (const l of e.armado.luces) if (!tipos.has(l.tipo)) p.push(`armador: el ejemplo «${e.id}» usa la luz «${l.tipo}», que no existe.`)
  }
  // Se arma cada caso posible: si a alguno le falta una pieza, el pedido saldría incompleto.
  const faltan = new Set<string>()
  const luz = c.luces[0]
  for (const s of c.sistemas) for (const color of s.colores) for (const forma of s.formas) for (const a of [1, 2, 3, 6]) for (const control of ["simple", "dimerizable", "smart"] as const) {
    const armado: Armado = { sistema: s.id, color, montaje: "aplicar", forma, a, b: forma === "recta" ? 0 : 1, control, luces: luz ? [{ id: "x", tipo: luz.id, tramo: 0, en: 0.5, color, giro: 0, inclina: 0 }] : [] }
    for (const montaje of s.id === "bold" ? (["aplicar", "colgar"] as const) : (["aplicar"] as const)) {
      for (const clave of Object.keys(piezasDe({ ...armado, montaje }, c.luces))) if (!c.piezas[clave]) faltan.add(clave)
    }
  }
  for (const clave of faltan) p.push(`armador: falta el producto de «${clave}».`)
  return p
}
