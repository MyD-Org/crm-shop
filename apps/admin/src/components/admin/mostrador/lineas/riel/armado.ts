// Lo que se está armando y qué productos son: junta el recorrido (puro) con el catálogo de hoy.

import type { Familia, Linea } from "@/lib/mostrador/lineas"
import type { ProductoMostrador } from "@/lib/mostrador/repo"
import {
  acomodar, MAX_W, nombrePieza, piezasDe, potencia, valoresDe,
  type AmbienteId, type Armado, type ColorRiel, type ConfiguradorRiel, type Control, type Ejemplo, type LuzPuesta, type TipoLuz,
} from "@/lib/mostrador/riel"

export type Productos = ReadonlyMap<string, ProductoMostrador>

export interface Proyecto {
  armado: Armado
  ambiente: AmbienteId
}

let cuenta = 0
export const idNuevo = () => `luz-${++cuenta}`

/** El producto que corresponde a una luz con ese color y ese control; null si no viene así. */
export function productoDe(linea: Linea, productos: Productos, tipo: TipoLuz, color: ColorRiel, control: Control): ProductoMostrador | null {
  const f = linea.familias.find((x) => x.id === tipo.familia)
  const pedido = valoresDe(tipo, { color }, control)
  const v = f?.variantes.find((x) => Object.entries(x.valores).every(([k, valor]) => pedido[k] === undefined || pedido[k] === valor))
  return (v && productos.get(v.producto)) ?? null
}

export function desdeEjemplo(e: Ejemplo, conf: ConfiguradorRiel): Proyecto {
  const armado: Armado = { ...e.armado, luces: e.armado.luces.map((l) => ({ ...l, id: idNuevo() })) }
  return { ambiente: e.ambiente, armado: acomodar(armado, conf.luces) }
}

/**
 * Aplica un cambio de riel y deja todo coherente: el color y la forma que ese sistema admite, las luces
 * en su lugar y sólo las que existen con ese control. Dice cuántas hubo que sacar.
 */
export function cambiarRiel(a: Armado, cambio: Partial<Armado>, conf: ConfiguradorRiel, hay: (t: TipoLuz, c: ColorRiel, control: Control) => boolean): { armado: Armado; salieron: number } {
  const r: Armado = { ...a, ...cambio }
  const s = conf.sistemas.find((x) => x.id === r.sistema) ?? conf.sistemas[0]
  if (!s.colores.includes(r.color)) r.color = s.colores[0]
  if (!s.formas.includes(r.forma)) r.forma = s.formas[0]
  if (r.forma === "ele" || r.forma === "cuadro") r.b = Math.min(4, Math.max(1, r.b))
  if (r.forma === "pared") r.b = Math.min(2, Math.max(1, r.b))
  // Las luces del color del riel cambian con él; las que se eligieron de otro color quedan.
  if (r.color !== a.color) r.luces = r.luces.map((l) => (l.color === a.color ? { ...l, color: r.color } : l))
  r.luces = r.luces.flatMap((l) => {
    const t = conf.luces.find((x) => x.id === l.tipo)
    if (!t) return []
    if (hay(t, l.color, r.control)) return [l]
    // Misma familia en otra medida o apertura antes que perderla.
    const otra = conf.luces.find((x) => x.familia === t.familia && hay(x, l.color, r.control))
    return otra ? [{ ...l, tipo: otra.id }] : []
  })
  const armado = acomodar(r, conf.luces)
  return { armado, salieron: a.luces.length - armado.luces.length }
}

export const entraEnLaFuente = (a: Armado, tipos: TipoLuz[], suma: number) => potencia(a, tipos) + suma <= MAX_W

export interface Renglon {
  clave: string
  nombre: string
  cantidad: number
  producto: ProductoMostrador | null
  luz: boolean
}

/** Todo lo que hay que llevar, luces primero. Lo que hoy no está en el catálogo queda sin producto. */
export function listaDe(linea: Linea, conf: ConfiguradorRiel, productos: Productos, a: Armado): Renglon[] {
  const r = new Map<string, Renglon>()
  const sumar = (x: Renglon) => {
    const ya = r.get(x.clave)
    if (ya) ya.cantidad += x.cantidad
    else r.set(x.clave, x)
  }
  for (const l of a.luces) {
    const t = conf.luces.find((x) => x.id === l.tipo)
    if (!t) continue
    const producto = productoDe(linea, productos, t, l.color, a.control)
    sumar({ clave: producto?.id ?? `${t.id}.${l.color}`, nombre: `${nombreFamilia(linea.familias, t)}, ${l.color}`, cantidad: 1, producto, luz: true })
  }
  for (const [clave, cantidad] of Object.entries(piezasDe(a, conf.luces))) {
    sumar({ clave, nombre: nombrePieza(clave), cantidad, producto: productos.get(conf.piezas[clave]) ?? null, luz: false })
  }
  return [...r.values()]
}

export const nombreFamilia = (familias: Familia[], t: TipoLuz) => `${familias.find((f) => f.id === t.familia)?.nombre ?? t.id} ${t.nombre}`
export const totalDe = (r: Renglon[]) => r.reduce((s, x) => s + (x.producto?.precios.lista ?? 0) * x.cantidad, 0)

/** Giro y apertura con que entra una luz nueva: las que se orientan miran a la pared. */
export const posturaInicial = (t: TipoLuz): Pick<LuzPuesta, "giro" | "inclina"> => ({ giro: 0, inclina: t.cuerpo === "spot" || t.cuerpo === "doble" || t.cuerpo === "esfera-focal" ? 32 : 0 })
export const seInclina = (t: TipoLuz) => ["spot", "doble", "esfera-focal", "esfera-opal"].includes(t.cuerpo)
export const seGira = (t: TipoLuz) => ["spot", "esfera-focal", "esfera-opal", "tubo", "colgante-focal", "colgante-opal"].includes(t.cuerpo)
