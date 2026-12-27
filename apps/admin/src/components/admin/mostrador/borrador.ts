"use client"

// El pedido que se está armando en este dispositivo (localStorage, uno por sucursal): agregar
// productos no espera a la red ni se pierde al cambiar de pantalla. `sesion.ts` lo va guardando en el
// servidor, donde lo ven los demás vendedores.

import { useMemo, useSyncExternalStore } from "react"
import type { ClienteMostrador } from "@/lib/mostrador/clientes"
import type { PapelLista } from "@/lib/mostrador/config"
import { aRenglon, MAX_RENGLONES, type PedidoMostrador, type RenglonPedido } from "@/lib/mostrador/pedido"
import type { ProductoMostrador } from "@/lib/mostrador/repo"

export interface Borrador {
  /** Id que tendrá el pedido: reintentar no crea otro. */
  id: string
  /** Identifica a este dispositivo ante el servidor: si otro sigue el pedido, ésta deja de valer. */
  toma: string
  /** null: todavía no se guardó en el servidor. */
  numero: number | null
  /** Lo último que confirmó el servidor (`contenido`). */
  guardado: string | null
  cliente: ClienteMostrador | null
  medio: PapelLista
  renglones: RenglonPedido[]
}

export type DatosBorrador = Pick<Borrador, "medio" | "renglones"> & { cliente: { id: string } | null }

/** Lo que se guarda en el servidor: los precios los pone él. */
export const datosDe = (b: DatosBorrador) => ({
  cliente: b.cliente?.id ?? null,
  medio: b.medio,
  items: b.renglones.map(({ id, cantidad }) => ({ id, cantidad })),
})

export const contenido = (b: DatosBorrador) => JSON.stringify(datosDe(b))

const clave = (sucursal: string) => `mostrador-pedido-v1:${sucursal}`
const AVISO = "mostrador-pedido"

function interpretar(crudo: string | null): Borrador | null {
  if (!crudo) return null
  try {
    const b = JSON.parse(crudo) as Borrador
    if (typeof b.id !== "string" || !Array.isArray(b.renglones) || b.renglones.length === 0) return null
    // Uno armado antes de que los pedidos se guardaran en el servidor no tiene toma: vale su id.
    return { ...b, cliente: b.cliente ?? null, toma: b.toma ?? b.id, numero: b.numero ?? null, guardado: b.guardado ?? null }
  } catch {
    return null
  }
}

function crudoDe(sucursal: string): string | null {
  try {
    return localStorage.getItem(clave(sucursal))
  } catch {
    return null
  }
}

function guardar(sucursal: string, b: Borrador | null) {
  try {
    if (b && b.renglones.length > 0) localStorage.setItem(clave(sucursal), JSON.stringify(b))
    else localStorage.removeItem(clave(sucursal))
  } catch {
    // Sin almacenamiento (modo privado): no hay dónde guardarlo.
  }
  window.dispatchEvent(new Event(AVISO))
}

function suscribir(avisar: () => void) {
  window.addEventListener(AVISO, avisar)
  window.addEventListener("storage", avisar)
  return () => {
    window.removeEventListener(AVISO, avisar)
    window.removeEventListener("storage", avisar)
  }
}

export function useBorrador(sucursal: string) {
  const crudo = useSyncExternalStore(suscribir, () => crudoDe(sucursal), () => null)
  const borrador = useMemo(() => interpretar(crudo), [crudo])

  return useMemo(() => {
    const cambiar = (f: (b: Borrador) => Borrador) => {
      const actual = interpretar(crudoDe(sucursal))
      if (actual) guardar(sucursal, f(actual))
    }
    return {
      borrador,
      /** Suma a lo que ya hay de ese producto. false: el pedido llegó al máximo de productos. */
      agregar(p: ProductoMostrador, cantidad: number): boolean {
        const b = interpretar(crudoDe(sucursal)) ??
          { id: crypto.randomUUID(), toma: crypto.randomUUID(), numero: null, guardado: null, cliente: null, medio: "lista" as const, renglones: [] }
        const previo = b.renglones.find((r) => r.id === p.id)
        if (!previo && b.renglones.length >= MAX_RENGLONES) return false
        const nuevo = aRenglon(p, Math.round((cantidad + (previo?.cantidad ?? 0)) * 100) / 100)
        guardar(sucursal, {
          ...b,
          renglones: previo ? b.renglones.map((r) => (r.id === p.id ? nuevo : r)) : [...b.renglones, nuevo],
        })
        return true
      },
      cantidad: (id: string, cantidad: number) =>
        cambiar((b) => ({ ...b, renglones: b.renglones.map((r) => (r.id === id ? { ...r, cantidad } : r)) })),
      quitar: (id: string) => cambiar((b) => ({ ...b, renglones: b.renglones.filter((r) => r.id !== id) })),
      cliente: (cliente: ClienteMostrador | null) => cambiar((b) => ({ ...b, cliente })),
      medio: (medio: PapelLista) => cambiar((b) => ({ ...b, medio })),
      /** Precios y stock recién leídos, sin tocar las cantidades. */
      actualizar: (nuevos: RenglonPedido[]) => {
        const porId = new Map(nuevos.map((r) => [r.id, r]))
        cambiar((b) => ({ ...b, renglones: b.renglones.map((r) => ({ ...(porId.get(r.id) ?? r), cantidad: r.cantidad })) }))
      },
      /** Pasa a armarse en este dispositivo, tal como está en el servidor. */
      seguir: (p: PedidoMostrador, toma: string) =>
        guardar(sucursal, {
          id: p.id,
          toma,
          numero: p.numero,
          guardado: contenido(p),
          cliente: p.cliente,
          medio: p.medio,
          renglones: p.renglones,
        }),
      /** El servidor confirmó ese contenido; si mientras tanto cambió algo, falta guardarlo. */
      confirmar: (toma: string, numero: number, guardado: string) =>
        cambiar((b) => (b.toma === toma ? { ...b, numero, guardado } : b)),
      /** El de este momento, aunque la pantalla todavía no se haya vuelto a dibujar. */
      leer: () => interpretar(crudoDe(sucursal)),
      vaciar: () => guardar(sucursal, null),
    }
  }, [borrador, sucursal])
}

export type ManejoBorrador = ReturnType<typeof useBorrador>
