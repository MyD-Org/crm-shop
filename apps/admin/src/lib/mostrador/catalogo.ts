// Catálogo visual del Mostrador (puro): qué filtros hay, cómo viajan en la dirección y sus rótulos.

export const GRUPOS = ["montaje", "tono", "color", "marca"] as const
export type Grupo = (typeof GRUPOS)[number]

export interface FiltrosCatalogo {
  q: string
  /** Id de la categoría: trae también las que cuelgan de ella. */
  categoria: string | null
  exterior: boolean
  conStock: boolean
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
}

export const POR_PAGINA = 24
export const MAX_DESDE = 2000

const TITULO: Record<Grupo, string> = { montaje: "Colocación", tono: "Color de luz", color: "Color del producto", marca: "Marca" }
export const tituloGrupo = (g: Grupo) => TITULO[g]

const ROTULOS: Partial<Record<Grupo, Record<string, string>>> = {
  montaje: { colgante: "Colgante", aplicar: "De aplicar", embutir: "Para embutir", riel: "En riel", din: "Riel DIN" },
  tono: { calido: "Cálida", neutro: "Neutra", frio: "Fría", rgb: "RGB", rgbw: "RGBW", ambar: "Ámbar" },
  color: { marron: "Marrón" },
}

const capitalizar = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export const rotuloOpcion = (g: Grupo, valor: string) => ROTULOS[g]?.[valor] ?? (g === "marca" ? valor : capitalizar(valor))

/** Las categorías cargadas todas en mayúsculas se muestran como las demás. */
export const nombreCategoria = (s: string) => (s === s.toUpperCase() ? capitalizar(s.toLowerCase()) : s)

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_VALORES = 20
const MAX_LARGO = 80

export const SIN_FILTROS: FiltrosCatalogo = {
  q: "",
  categoria: null,
  exterior: false,
  conStock: false,
  grupos: { montaje: [], tono: [], color: [], marca: [] },
}

/** Lo que no se entiende se ignora: una dirección vieja o mal copiada muestra más, no falla. */
export function leerFiltros(p: URLSearchParams): FiltrosCatalogo {
  const categoria = p.get("cat")
  const valores = (g: Grupo) =>
    [...new Set(p.getAll(g).map((v) => v.trim()).filter((v) => v !== "" && v.length <= MAX_LARGO))].slice(0, MAX_VALORES)
  return {
    q: p.get("q") ?? "",
    categoria: categoria && UUID.test(categoria) ? categoria : null,
    exterior: p.get("exterior") === "1",
    conStock: p.get("stock") === "1",
    grupos: { montaje: valores("montaje"), tono: valores("tono"), color: valores("color"), marca: valores("marca") },
  }
}

export function escribirFiltros(f: FiltrosCatalogo): URLSearchParams {
  const p = new URLSearchParams()
  if (f.q.trim()) p.set("q", f.q.trim())
  if (f.categoria) p.set("cat", f.categoria)
  if (f.exterior) p.set("exterior", "1")
  if (f.conStock) p.set("stock", "1")
  for (const g of GRUPOS) for (const v of f.grupos[g]) p.append(g, v)
  return p
}

export const cuantosFiltros = (f: FiltrosCatalogo) =>
  Number(f.exterior) + Number(f.conStock) + GRUPOS.reduce((n, g) => n + f.grupos[g].length, 0)

export function alternar(f: FiltrosCatalogo, g: Grupo, valor: string): FiltrosCatalogo {
  const hay = f.grupos[g]
  return { ...f, grupos: { ...f.grupos, [g]: hay.includes(valor) ? hay.filter((v) => v !== valor) : [...hay, valor] } }
}

/** Un filtro con una sola opción no separa nada, salvo que ya esté elegido (hay que poder sacarlo). */
export function opcionesVisibles(opciones: OpcionFiltro[], elegidas: string[]): OpcionFiltro[] {
  const conElegidas = [...opciones, ...elegidas.filter((v) => !opciones.some((o) => o.valor === v)).map((valor) => ({ valor, n: 0 }))]
  return conElegidas.length > 1 || elegidas.length > 0 ? conElegidas : []
}

const sinTildes = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()

/** Cómo suele pedirlo el cliente. Parten de Iluminación; sin esa categoría no hay accesos. */
export function accesosPorUso(inicio: InicioCatalogo): { rotulo: string; filtros: FiltrosCatalogo }[] {
  const luz = inicio.principales.find((c) => sinTildes(c.nombre).startsWith("iluminacion"))
  if (!luz) return []
  const base = { ...SIN_FILTROS, categoria: luz.id }
  const montaje = (rotulo: string, valor: string) => ({ rotulo, filtros: alternar(base, "montaje", valor) })
  return [
    montaje("Colgantes", "colgante"),
    { rotulo: "Para exterior", filtros: { ...base, exterior: true } },
    montaje("De aplicar", "aplicar"),
    montaje("Para embutir", "embutir"),
    montaje("En riel", "riel"),
  ]
}
