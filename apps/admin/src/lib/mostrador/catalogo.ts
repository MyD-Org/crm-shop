// Catálogo visual del Mostrador (puro): qué filtros hay, cómo viajan en la dirección y sus rótulos.

/** En el orden en que se ofrecen. */
export const GRUPOS = [
  "caracteristica", "montaje", "tono", "potencia", "zocalo", "tension", "ip",
  "corriente", "polos", "curva", "sensibilidad", "seccion", "largo", "color", "marca",
] as const
export type Grupo = (typeof GRUPOS)[number]

/** «Solar» y «Con sensor» piden las dos cosas; en los demás grupos cada valor suma productos. */
export const GRUPO_QUE_CRUZA: Grupo = "caracteristica"

export const ORDENES = ["sugerido", "precio", "-precio", "-stock", "nombre"] as const
export type Orden = (typeof ORDENES)[number]
export const ROTULO_ORDEN: Record<Orden, string> = {
  sugerido: "Con stock primero",
  precio: "Menor precio",
  "-precio": "Mayor precio",
  "-stock": "Más stock",
  nombre: "Nombre (A a Z)",
}

/** En lugar del id de una categoría: los productos que todavía no tienen ninguna. */
export const SIN_CATEGORIA = "ninguna"

export interface FiltrosCatalogo {
  q: string
  /** Id de la categoría (trae también las que cuelgan de ella) o `SIN_CATEGORIA`. */
  categoria: string | null
  exterior: boolean
  conStock: boolean
  /** Precio de lista con IVA. */
  desde: number | null
  hasta: number | null
  orden: Orden
  /** Valores elegidos por grupo: dentro de un grupo suman, entre grupos se cruzan. */
  grupos: Record<Grupo, string[]>
}

export interface OpcionFiltro {
  valor: string
  n: number
}

export interface FacetasCatalogo {
  grupos: Record<Grupo, OpcionFiltro[]>
  /** Categorías que cuelgan de la elegida (sin elegir, las principales). */
  categorias: { id: string; nombre: string; n: number }[]
  exterior: number
  conStock: number
}

export interface CategoriaCatalogo {
  id: string
  nombre: string
  n: number
  fotoUrl: string | null
}

export interface InicioCatalogo {
  principales: { id: string; nombre: string; n: number; hijas: CategoriaCatalogo[] }[]
  sinCategoria: number
}

export const POR_PAGINA = 24
/** Hasta dónde llega el desplazamiento: más allá conviene filtrar. */
export const MAX_PRODUCTOS = 2000

const TITULO: Record<Grupo, string> = {
  caracteristica: "Características",
  montaje: "Colocación",
  tono: "Color de luz",
  potencia: "Potencia",
  zocalo: "Zócalo",
  tension: "Tensión",
  ip: "Protección",
  corriente: "Corriente",
  polos: "Polos",
  curva: "Curva",
  sensibilidad: "Sensibilidad",
  seccion: "Sección",
  largo: "Largo",
  color: "Color del producto",
  marca: "Marca",
}
export const tituloGrupo = (g: Grupo) => TITULO[g]

/**
 * Lo que sólo dice el nombre del producto. `patron` se compara con el nombre en minúsculas y sin
 * tildes, y vale igual en Postgres y en JavaScript (sin `\b` ni lookarounds).
 */
export const CARACTERISTICAS: { id: string; rotulo: string; patron: string }[] = [
  { id: "solar", rotulo: "Solar", patron: "(^|[^a-z])solar(es)?([^a-z]|$)" },
  { id: "sensor", rotulo: "Con sensor", patron: "con sensor|c/ ?sensor|sensor(es)? (de )?(mov|presencia)|microondas? de movimiento" },
  { id: "dimerizable", rotulo: "Dimerizable", patron: "(^|[^a-z])dim+(er|eriz)?able" },
  { id: "recargable", rotulo: "Recargable o a batería", patron: "recargable|(^|[^a-z])(a|con) (bateria|pila)s?" },
  { id: "smart", rotulo: "Smart o wifi", patron: "(^|[^a-z])(smart|wi-?fi|bluetooth|zigbee|tuya)([^a-z]|$)" },
  { id: "remoto", rotulo: "Control remoto", patron: "control(es)? remoto" },
  { id: "tactil", rotulo: "Táctil", patron: "(^|[^a-z])(tactil|touch)([^a-z]|$)" },
  { id: "fotocelula", rotulo: "Con fotocélula", patron: "fotocelula|fotocontrol|crepuscular" },
  { id: "magnetico", rotulo: "Magnético", patron: "(^|[^a-z])magnetic[oa]s?" },
  { id: "vintage", rotulo: "Vintage o filamento", patron: "(^|[^a-z])(vintage|filamento)([^a-z]|$)" },
  { id: "emergencia", rotulo: "De emergencia", patron: "(^|[^a-z])emergencia" },
  { id: "pileta", rotulo: "Para pileta", patron: "(^|[^a-z])(piletas?|piscinas?|sumergibles?)([^a-z]|$)" },
  { id: "usb", rotulo: "Con USB", patron: "(^|[^a-z])usb([^a-z]|$)" },
]

/** Desde (sin incluir) y hasta (incluido), en watts. */
export const POTENCIAS: { id: string; rotulo: string; desde: number; hasta: number | null }[] = [
  { id: "5", rotulo: "Hasta 5 W", desde: 0, hasta: 5 },
  { id: "10", rotulo: "6 a 10 W", desde: 5, hasta: 10 },
  { id: "20", rotulo: "11 a 20 W", desde: 10, hasta: 20 },
  { id: "50", rotulo: "21 a 50 W", desde: 20, hasta: 50 },
  { id: "100", rotulo: "51 a 100 W", desde: 50, hasta: 100 },
  { id: "200", rotulo: "101 a 200 W", desde: 100, hasta: 200 },
  { id: "mas", rotulo: "Más de 200 W", desde: 200, hasta: null },
]

/** Las tensiones que se piden, con las que valen lo mismo. */
export const TENSIONES: { valor: number; iguales: number[] }[] = [
  { valor: 12, iguales: [12] },
  { valor: 24, iguales: [24] },
  { valor: 48, iguales: [48] },
  { valor: 220, iguales: [220, 230] },
  { valor: 380, iguales: [380, 400, 415] },
]

const ROTULOS: Partial<Record<Grupo, Record<string, string>>> = {
  caracteristica: Object.fromEntries(CARACTERISTICAS.map((c) => [c.id, c.rotulo])),
  potencia: Object.fromEntries(POTENCIAS.map((p) => [p.id, p.rotulo])),
  montaje: { colgante: "Colgante", aplicar: "De aplicar", embutir: "Para embutir", riel: "En riel", din: "Riel DIN" },
  tono: { calido: "Cálida", neutro: "Neutra", frio: "Fría", rgb: "RGB", rgbw: "RGBW", ambar: "Ámbar" },
  color: { marron: "Marrón" },
}
/** Grupos cuyos valores son números: se leen con su unidad y van de menor a mayor. */
const UNIDAD: Partial<Record<Grupo, (n: string) => string>> = {
  tension: (n) => `${n} V`,
  ip: (n) => `IP${n.padStart(2, "0")}`,
  corriente: (n) => `${n} A`,
  polos: (n) => (n === "1" ? "1 polo" : `${n} polos`),
  sensibilidad: (n) => `${n} mA`,
  seccion: (n) => `${n} mm²`,
  largo: (n) => `${n} m`,
}

const capitalizar = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export function rotuloOpcion(g: Grupo, valor: string): string {
  const unidad = UNIDAD[g]
  if (unidad) return unidad(valor.replace(".", ","))
  if (g === "zocalo" || g === "curva") return valor.toUpperCase()
  return ROTULOS[g]?.[valor] ?? (g === "marca" ? valor : capitalizar(valor))
}

const FIJOS: Partial<Record<Grupo, string[]>> = { caracteristica: CARACTERISTICAS.map((c) => c.id), potencia: POTENCIAS.map((p) => p.id) }

/** Números y tramos, en su orden; el resto queda como vino (de más a menos productos). */
export function ordenarOpciones(g: Grupo, opciones: OpcionFiltro[]): OpcionFiltro[] {
  const fijo = FIJOS[g]
  if (fijo) return [...opciones].sort((a, b) => fijo.indexOf(a.valor) - fijo.indexOf(b.valor))
  return UNIDAD[g] ? [...opciones].sort((a, b) => Number(a.valor) - Number(b.valor)) : opciones
}

/** Las categorías cargadas todas en mayúsculas se muestran como las demás. */
export const nombreCategoria = (s: string) => (s === s.toUpperCase() ? capitalizar(s.toLowerCase()) : s)

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_VALORES = 20
const MAX_LARGO = 80

/** Un valor por cada grupo. */
export function porGrupo<T>(f: (g: Grupo) => T): Record<Grupo, T> {
  return Object.fromEntries(GRUPOS.map((g) => [g, f(g)])) as Record<Grupo, T>
}

export const SIN_FILTROS: FiltrosCatalogo = {
  q: "",
  categoria: null,
  exterior: false,
  conStock: false,
  desde: null,
  hasta: null,
  orden: "sugerido",
  grupos: porGrupo(() => []),
}

/** «150.000» o «$ 150000»: pesos enteros. */
export function importe(texto: string | null): number | null {
  const n = Number((texto ?? "").replace(/,.*$/, "").replace(/\D/g, ""))
  return n > 0 && n <= 1e11 ? n : null
}

/** Lo que no se entiende se ignora: una dirección vieja o mal copiada muestra más, no falla. */
export function leerFiltros(p: URLSearchParams): FiltrosCatalogo {
  const categoria = p.get("cat")
  const valores = (g: Grupo) =>
    [...new Set(p.getAll(g).map((v) => v.trim()).filter((v) => v !== "" && v.length <= MAX_LARGO))].slice(0, MAX_VALORES)
  return {
    q: p.get("q") ?? "",
    categoria: categoria && (UUID.test(categoria) || categoria === SIN_CATEGORIA) ? categoria : null,
    exterior: p.get("exterior") === "1",
    conStock: p.get("stock") === "1",
    desde: importe(p.get("desdePrecio")),
    hasta: importe(p.get("hastaPrecio")),
    orden: ORDENES.find((o) => o === p.get("orden")) ?? "sugerido",
    grupos: porGrupo(valores),
  }
}

export function escribirFiltros(f: FiltrosCatalogo): URLSearchParams {
  const p = new URLSearchParams()
  if (f.q.trim()) p.set("q", f.q.trim())
  if (f.categoria) p.set("cat", f.categoria)
  if (f.exterior) p.set("exterior", "1")
  if (f.conStock) p.set("stock", "1")
  if (f.desde !== null) p.set("desdePrecio", String(f.desde))
  if (f.hasta !== null) p.set("hastaPrecio", String(f.hasta))
  if (f.orden !== "sugerido") p.set("orden", f.orden)
  for (const g of GRUPOS) for (const v of f.grupos[g]) p.append(g, v)
  return p
}

export const cuantosFiltros = (f: FiltrosCatalogo) =>
  Number(f.exterior) + Number(f.conStock) + Number(f.desde !== null || f.hasta !== null) + GRUPOS.reduce((n, g) => n + f.grupos[g].length, 0)

export function alternar(f: FiltrosCatalogo, g: Grupo, valor: string): FiltrosCatalogo {
  const hay = f.grupos[g]
  return { ...f, grupos: { ...f.grupos, [g]: hay.includes(valor) ? hay.filter((v) => v !== valor) : [...hay, valor] } }
}

/** Un dato que tiene menos de esta parte de los productos escondería casi todo al elegirlo. */
const COBERTURA_MINIMA = 0.05

/**
 * Las opciones de un grupo que vale la pena ofrecer. Una sola no separa nada, y un dato que casi
 * ninguno tiene cargado, tampoco. Lo elegido queda siempre a la vista: hay que poder sacarlo.
 */
export function opcionesVisibles(g: Grupo, opciones: OpcionFiltro[], elegidas: string[], total: number): OpcionFiltro[] {
  const todas = ordenarOpciones(g, [...opciones, ...elegidas.filter((v) => !opciones.some((o) => o.valor === v)).map((valor) => ({ valor, n: 0 }))])
  if (elegidas.length > 0 || g === GRUPO_QUE_CRUZA) return todas
  const conDato = opciones.reduce((n, o) => n + o.n, 0)
  return todas.length > 1 && conDato >= total * COBERTURA_MINIMA ? todas : []
}
