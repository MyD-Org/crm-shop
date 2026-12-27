"use client"

// El pedido que se está armando. Vive en el dispositivo (localStorage, uno por sucursal) hasta que
// se envía a la caja: agregar productos no espera a la red y no se pierde al cambiar de pantalla.

import { useMemo, useSyncExternalStore } from "react"
import type { ClienteMostrador } from "@/lib/mostrador/clientes"
import type { PapelLista } from "@/lib/mostrador/config"
import { aRenglon, MAX_RENGLONES, type PedidoMostrador, type RenglonPedido } from "@/lib/mostrador/pedido"
import type { ProductoMostrador } from "@/lib/mostrador/repo"

export interface Borrador {
  /** Id que tendrá el pedido: reintentar el envío no crea otro. */
  id: string
  nombre: string
  cliente: ClienteMostrador | null
  medio: PapelLista
  renglones: RenglonPedido[]
  /** El pedido de la caja que se está modificando. */
  editando: { numero: number; version: number } | null
}

const clave = (sucursal: string) => `mostrador-pedido-v1:${sucursal}`
const AVISO = "mostrador-pedido"

function interpretar(crudo: string | null): Borrador | null {
  if (!crudo) return null
  try {
    const b = JSON.parse(crudo) as Borrador
    return typeof b.id === "string" && Array.isArray(b.renglones) && b.renglones.length > 0 ? { ...b, cliente: b.cliente ?? null } : null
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
          { id: crypto.randomUUID(), nombre: "", cliente: null, medio: "lista" as const, renglones: [], editando: null }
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
      nombre: (nombre: string) => cambiar((b) => ({ ...b, nombre })),
      cliente: (cliente: ClienteMostrador | null) => cambiar((b) => ({ ...b, cliente })),
      medio: (medio: PapelLista) => cambiar((b) => ({ ...b, medio })),
      /** Precios y stock recién leídos, sin tocar las cantidades. */
      actualizar: (nuevos: RenglonPedido[]) => {
        const porId = new Map(nuevos.map((r) => [r.id, r]))
        cambiar((b) => ({ ...b, renglones: b.renglones.map((r) => ({ ...(porId.get(r.id) ?? r), cantidad: r.cantidad })) }))
      },
      modificar: (p: PedidoMostrador) =>
        guardar(sucursal, {
          id: p.id,
          nombre: p.nombre ?? "",
          cliente: p.cliente,
          medio: p.medio,
          renglones: p.renglones,
          editando: { numero: p.numero, version: p.version },
        }),
      vaciar: () => guardar(sucursal, null),
    }
  }, [borrador, sucursal])
}

export type ManejoBorrador = ReturnType<typeof useBorrador>
