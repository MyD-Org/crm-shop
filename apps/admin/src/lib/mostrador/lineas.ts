// Catálogo de una línea de productos para mostrarle al cliente (puro).
//
// Todo lo que se ve sale de `mostrador_lineas.contenido`: sumar una línea es cargar datos y fotos
// (`scripts/cargar-linea.ts`), no programar. Cada parte es optativa: una línea de herramientas no lleva
// luces, ni haz, ni armador. Precio y stock no están acá: se leen del catálogo en el momento.

import { problemasDeRiel, type ConfiguradorRiel } from "./riel"

/** `src`: clave en el bucket de fotos al guardarse; dirección completa al llegar a la pantalla. */
export interface Medio {
  src: string
  w: number
  h: number
}

export interface Valor {
  id: string
  nombre: string
  /** Color de la muestra (terminación o color de luz). */
  muestra?: string
  /** Color con que ilumina, para el haz. */
  luz?: string
  /** Apertura del haz en grados. */
  grados?: number
}

export interface Opcion {
  id: string
  nombre: string
  valores: Valor[]
}

export interface Variante {
  /** Id del producto en el catálogo. */
  producto: string
  valores: Record<string, string>
}

export interface FotoFamilia extends Medio {
  /** Sólo cuando están elegidos estos valores (p. ej. `{ color: "negro" }`). */
  de?: Record<string, string>
  /** Sin fondo: se apoya con una sombra en lugar de fundirse con el blanco. */
  recortada?: boolean
}

export interface Familia {
  id: string
  nombre: string
  /** Debajo del nombre en la grilla. */
  corto: string
  texto: string
  grupos: string[]
  fotos: FotoFamilia[]
  datos: { valor: string; que: string }[]
  opciones: Opcion[]
  variantes: Variante[]
  /** Aperturas en grados que se pueden ver. Sin esto no se muestra el haz. */
  haz?: number[]
}

export interface ColorLuz {
  id: string
  nombre: string
  muestra: string
}

/** Una zona de la foto que se enciende por separado. Van en el orden de los canales de las máscaras. */
export interface Luz {
  id: string
  nombre: string
  /** Colores para probar; `color` es el que ya tiene la foto. */
  colores?: ColorLuz[]
  color?: string
  /** El reflejo del agua se mueve. */
  agua?: boolean
}

export interface Punto {
  x: number
  y: number
  familia: string
  /** La luz a la que pertenece: el punto se atenúa con ella. */
  luz?: string
}

export interface Escena {
  id: string
  nombre: string
  texto: string
  alt: string
  foto: Medio
  /** Qué parte queda siempre a la vista al recortar, de 0 a 1. */
  foco: [number, number]
  /** La misma escena sin sus luces. Sin ella la escena es sólo una foto. */
  noche?: Medio
  /** Una zona de luz por canal (rojo, verde, azul), en el orden de `luces`. */
  mascaras?: Medio[]
  luces: Luz[]
  /** La luz blanca se puede hacer más cálida o más fría. */
  tono?: { min: number; max: number; inicial: number }
  puntos: Punto[]
}

export interface Grupo {
  id: string
  nombre: string
  escena?: string
}

export interface Linea {
  slug: string
  nombre: string
  marca: string
  logo?: Medio
  portada: { titulo: string; texto: string; foto: Medio; foco: [number, number] }
  /** Cómo se llaman las escenas: «Obras», «Ambientes»… */
  rotuloEscenas: string
  escenas: Escena[]
  grupos: Grupo[]
  familias: Familia[]
  configurador?: ConfiguradorRiel
}

/** Lo que muestra el inicio del catálogo. */
export interface ResumenLinea {
  slug: string
  nombre: string
  marca: string
  titulo: string
  foto: Medio
  foco: [number, number]
}

export const resumir = (l: Linea): ResumenLinea => ({
  slug: l.slug, nombre: l.nombre, marca: l.marca, titulo: l.portada.titulo, foto: l.portada.foto, foco: l.portada.foco,
})

export const MAX_LUCES = 6
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
export const esSlug = (s: string) => s.length <= 60 && SLUG.test(s)

const objeto = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x)
const lista = (x: unknown): unknown[] => (Array.isArray(x) ? x : [])

/**
 * Qué le falta o le sobra a un contenido antes de guardarlo. Vacío = se puede guardar. Mira lo que
 * rompería la pantalla: medios sin medidas, referencias a algo que no existe, zonas de más.
 */
export function problemasDeLinea(x: unknown): string[] {
  if (!objeto(x)) return ["El contenido no es un objeto."]
  const l = x as unknown as Linea
  const p: string[] = []
  const texto = (v: unknown, donde: string) => { if (typeof v !== "string" || v.trim() === "") p.push(`${donde}: falta el texto.`) }
  const medio = (v: unknown, donde: string) => {
    if (!objeto(v) || typeof v.src !== "string" || v.src === "" || !(Number(v.w) > 0) || !(Number(v.h) > 0)) p.push(`${donde}: falta el archivo o sus medidas.`)
  }
  const unicos = (ids: string[], donde: string) => { if (new Set(ids).size !== ids.length) p.push(`${donde}: hay identificadores repetidos.`) }

  if (typeof l.slug !== "string" || !esSlug(l.slug)) p.push("slug: sólo minúsculas, números y guiones.")
  for (const k of ["nombre", "marca", "rotuloEscenas"] as const) texto(l[k], k)
  if (!objeto(l.portada)) p.push("Falta la portada.")
  else {
    texto(l.portada.titulo, "portada")
    medio(l.portada.foto, "portada")
  }
  if (l.logo) medio(l.logo, "logo")

  const familias = lista(l.familias) as Familia[]
  const escenas = lista(l.escenas) as Escena[]
  const grupos = lista(l.grupos) as Grupo[]
  if (familias.length === 0) p.push("No hay productos.")
  unicos(familias.map((f) => f.id), "familias")
  unicos(escenas.map((e) => e.id), "escenas")
  unicos(grupos.map((g) => g.id), "grupos")

  for (const e of escenas) {
    const donde = `escena ${e.id}`
    texto(e.nombre, donde)
    texto(e.alt, donde)
    medio(e.foto, donde)
    const luces = lista(e.luces) as Luz[]
    unicos(luces.map((z) => z.id), donde)
    if (luces.length > MAX_LUCES) p.push(`${donde}: hasta ${MAX_LUCES} luces.`)
    if (luces.length > 0) {
      medio(e.noche, `${donde}, noche`)
      if (lista(e.mascaras).length !== Math.ceil(luces.length / 3)) p.push(`${donde}: las máscaras no alcanzan para sus luces.`)
      lista(e.mascaras).forEach((m) => medio(m, `${donde}, máscara`))
    }
    for (const z of luces) if (z.colores && !z.colores.some((c) => c.id === z.color)) p.push(`${donde}: «${z.id}» no dice qué color tiene la foto.`)
    for (const q of lista(e.puntos) as Punto[]) {
      if (!familias.some((f) => f.id === q.familia)) p.push(`${donde}: un punto lleva a «${q.familia}», que no existe.`)
      if (!(q.x >= 0 && q.x <= 1 && q.y >= 0 && q.y <= 1)) p.push(`${donde}: un punto queda fuera de la foto.`)
    }
  }
  for (const g of grupos) if (g.escena && !escenas.some((e) => e.id === g.escena)) p.push(`grupo ${g.id}: la escena «${g.escena}» no existe.`)
  for (const f of familias) {
    const donde = `producto ${f.id}`
    texto(f.nombre, donde)
    lista(f.fotos).forEach((m) => medio(m, donde))
    for (const g of lista(f.grupos)) if (!grupos.some((x) => x.id === g)) p.push(`${donde}: el grupo «${String(g)}» no existe.`)
    if (lista(f.variantes).length === 0) p.push(`${donde}: no tiene variantes.`)
    for (const v of lista(f.variantes) as Variante[]) {
      if (typeof v.producto !== "string" || v.producto === "") p.push(`${donde}: una variante no dice qué producto es.`)
      for (const o of lista(f.opciones) as Opcion[]) {
        if (!o.valores.some((x) => x.id === v.valores?.[o.id])) p.push(`${donde}: la variante ${v.producto} no tiene un valor válido de «${o.id}».`)
      }
    }
  }
  if (l.configurador) p.push(...problemasDeRiel(l.configurador, new Set(familias.map((f) => f.id))))
  return p
}

/** Aplica `f` a cada dirección de foto o máscara. */
export function conMedios(l: Linea, f: (src: string) => string): Linea {
  const m = <T extends Medio>(x: T): T => ({ ...x, src: f(x.src) })
  return {
    ...l,
    ...(l.logo && { logo: m(l.logo) }),
    portada: { ...l.portada, foto: m(l.portada.foto) },
    escenas: l.escenas.map((e) => ({
      ...e,
      foto: m(e.foto),
      ...(e.noche && { noche: m(e.noche) }),
      ...(e.mascaras && { mascaras: e.mascaras.map(m) }),
    })),
    familias: l.familias.map((x) => ({ ...x, fotos: x.fotos.map(m) })),
  }
}

/** Aplica `f` a cada producto que nombra la línea. */
export function conProductos(l: Linea, f: (producto: string) => string): Linea {
  return {
    ...l,
    familias: l.familias.map((x) => ({ ...x, variantes: x.variantes.map((v) => ({ ...v, producto: f(v.producto) })) })),
    ...(l.configurador && {
      configurador: { ...l.configurador, piezas: Object.fromEntries(Object.entries(l.configurador.piezas).map(([k, v]) => [k, f(v)])) },
    }),
  }
}

export interface ProductoPorCodigo {
  id: string
  codigo: string | null
  /** Clave de la variante; null si el producto no tiene variantes. */
  variante: string | null
}

const POR_CODIGO = /^codigo:([^#]+)(?:#(.+))?$/

/**
 * «codigo:ABC» o «codigo:ABC#blanco frio» → id del producto vigente. El id cambia de una base a otra
 * (y cuando dos cuentas se unifican); el código no. null: no hay, o hay más de uno. Un id queda igual.
 */
export function resolverProducto(producto: string, vigentes: readonly ProductoPorCodigo[]): string | null {
  const m = POR_CODIGO.exec(producto)
  if (!m) return vigentes.some((p) => p.id === producto) ? producto : null
  const hay = vigentes.filter((p) => p.codigo === m[1] && p.variante === (m[2] ?? null))
  return hay.length === 1 ? hay[0].id : null
}

/** Todos los productos que nombra la línea, sin repetir. */
export function productosDeLinea(l: Linea): string[] {
  const ids = new Set(l.familias.flatMap((f) => f.variantes.map((v) => v.producto)))
  for (const id of Object.values(l.configurador?.piezas ?? {})) ids.add(id)
  return [...ids]
}

/**
 * La línea con lo que hoy se puede vender: se van las variantes que ya no están, los valores que no
 * llevan a ninguna, y los productos que quedan vacíos.
 */
export function soloVendibles(l: Linea, vendibles: ReadonlySet<string>): Linea {
  const familias = l.familias.flatMap((f) => {
    const variantes = f.variantes.filter((v) => vendibles.has(v.producto))
    if (variantes.length === 0) return []
    const opciones = f.opciones
      .map((o) => ({ ...o, valores: o.valores.filter((x) => variantes.some((v) => v.valores[o.id] === x.id)) }))
    return [{ ...f, variantes, opciones }]
  })
  const hay = new Set(familias.map((f) => f.id))
  return {
    ...l,
    familias,
    grupos: l.grupos.filter((g) => familias.some((f) => f.grupos.includes(g.id))),
    escenas: l.escenas.map((e) => ({ ...e, puntos: e.puntos.filter((p) => hay.has(p.familia)) })),
  }
}

/** La que cumple con todo lo pedido, o la más parecida que tenga el valor `fijo`. */
export function varianteMasCercana(f: Familia, pedido: Record<string, string>, fijo?: string): Variante | null {
  const candidatas = fijo === undefined ? f.variantes : f.variantes.filter((v) => v.valores[fijo] === pedido[fijo])
  let mejor: Variante | null = null
  let puntaje = -1
  for (const v of candidatas) {
    const n = f.opciones.filter((o) => v.valores[o.id] === pedido[o.id]).length
    if (n > puntaje) [mejor, puntaje] = [v, n]
  }
  return mejor
}

/** De qué familia es un producto y con qué valores. */
export function dondeEsta(familias: Familia[], producto: string): { familia: Familia; valores: Record<string, string> } | null {
  for (const familia of familias) {
    const v = familia.variantes.find((x) => x.producto === producto)
    if (v) return { familia, valores: v.valores }
  }
  return null
}

/** Las fotos de lo elegido: primero las propias de esos valores, después las generales. */
export function fotosDe(f: Familia, valores: Record<string, string>): FotoFamilia[] {
  const va = (x: FotoFamilia) => Object.entries(x.de ?? {}).every(([k, v]) => valores[k] === v)
  const propias = f.fotos.filter((x) => x.de && va(x))
  return propias.length > 0 ? [...propias, ...f.fotos.filter((x) => !x.de)] : f.fotos.filter((x) => !x.de)
}

/** Diámetro en metros del círculo que ilumina un haz a cierta distancia. */
export const circulo = (grados: number, metros: number) => 2 * metros * Math.tan((grados * Math.PI) / 360)
