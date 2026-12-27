"use client"

// Mantiene en el servidor el pedido que se arma en este dispositivo, para que lo vea y lo pueda seguir
// otro vendedor. Lo guarda solo, un momento después de cada cambio; las llamadas van de a una y en
// orden, y siempre mandan lo último que hay en el dispositivo.

import { useCallback, useEffect, useRef, useState } from "react"
import type { PedidoMostrador } from "@/lib/mostrador/pedido"
import { accionPedido, guardarPedido, type Guardado } from "./api"
import { contenido, datosDe, type Borrador, type ManejoBorrador } from "./borrador"

const ESPERA_MS = 700
const REINTENTO_MS = 15_000

type Falla = Extract<Guardado, { ok: false }>
type Resultado = { ok: true } | { ok: false; error: string }

/** Lo que quedó de un guardado que no salió; vale sólo para ese contenido de esa toma. */
interface Tropiezo {
  toma: string
  contenido: string
  falla: Falla
}

export function useSesionPedido(sucursal: string, manejo: ManejoBorrador) {
  const { borrador } = manejo
  const [tropiezo, setTropiezo] = useState<Tropiezo | null>(null)
  const [vuelta, setVuelta] = useState(0)
  const cola = useRef<Promise<unknown>>(Promise.resolve())

  const enOrden = useCallback(<T,>(tarea: () => Promise<T>): Promise<T> => {
    const r = cola.current.then(tarea)
    cola.current = r.catch(() => {})
    return r
  }, [])

  const mandar = useCallback(async (b: Borrador, enviar: boolean): Promise<Guardado> => {
    const texto = contenido(b)
    const r = await guardarPedido(sucursal, b.id, { ...datosDe(b), toma: b.toma, enviar })
    if (r.ok) manejo.confirmar(b.toma, r.pedido.numero, texto)
    setTropiezo(r.ok ? null : { toma: b.toma, contenido: texto, falla: r })
    return r
  }, [sucursal, manejo])

  const actual = borrador && contenido(borrador)
  const tropezo = tropiezo !== null && borrador?.toma === tropiezo.toma ? tropiezo : null
  // Otro vendedor lo siguió o ya está en la caja: se deja de guardar hasta que se decida qué hacer.
  const perdido = tropezo?.falla.code === "conflicto" ? tropezo.falla : null
  const fallo = tropezo && !perdido && tropezo.contenido === actual ? tropezo.falla : null
  const pendiente = borrador !== null && actual !== borrador.guardado && !perdido
  // Sin conexión se reintenta; lo que rechazó el servidor espera a que cambie el pedido.
  const espera = !fallo ? ESPERA_MS : fallo.code === "error" ? REINTENTO_MS : null

  useEffect(() => {
    if (!pendiente || espera === null) return
    const guardar = () =>
      enOrden(async () => {
        const b = manejo.leer()
        if (b && contenido(b) !== b.guardado) await mandar(b, false)
        setVuelta((n) => n + 1)
      })
    const t = setTimeout(guardar, espera)
    window.addEventListener("online", guardar)
    return () => {
      clearTimeout(t)
      window.removeEventListener("online", guardar)
    }
  }, [pendiente, actual, espera, vuelta, manejo, enOrden, mandar])

  /** Lo que haya armado acá queda guardado y en espera. */
  const soltar = async (): Promise<Resultado> => {
    const b = manejo.leer()
    if (!b) return { ok: true }
    if (contenido(b) !== b.guardado) {
      const r = await mandar(b, false)
      if (!r.ok) return r
    }
    const r = await accionPedido(sucursal, b.id, "soltar", b.toma)
    // Sin toma y abierto: ya estaba en espera (se había perdido la respuesta).
    if (!r.ok && !(r.pedido?.estado === "abierto" && r.pedido.toma === null)) return r
    manejo.vaciar()
    return { ok: true }
  }

  return {
    /** Ya no lo arma este dispositivo; `pedido`: cómo está ahora. */
    perdido: perdido && { pedido: perdido.pedido, sinGuardar: actual !== borrador?.guardado },
    /** Por qué no se pudo guardar lo último. */
    fallo: fallo?.error ?? null,
    guardado: borrador !== null && !pendiente && !perdido,
    /** Pregunta al servidor si este dispositivo lo sigue teniendo. */
    comprobar: () => enOrden(async () => {
      const b = manejo.leer()
      if (b) await mandar(b, false)
    }),
    enviar: () => enOrden(async (): Promise<Guardado | null> => {
      const b = manejo.leer()
      if (!b) return null
      const r = await mandar(b, true)
      if (r.ok) manejo.vaciar()
      return r
    }),
    dejarEnEspera: () => enOrden(soltar),
    /** Sigue acá uno en espera, de otro dispositivo o de la caja. El que hubiera queda en espera. */
    seguir: (p: PedidoMostrador) => enOrden(async (): Promise<Resultado> => {
      const b = manejo.leer()
      if (b && b.id !== p.id && !(perdido && b.toma === tropezo?.toma)) {
        const r = await soltar()
        if (!r.ok) return { ok: false, error: `No se pudo guardar el pedido que estaba armando. ${r.error}` }
      }
      const toma = crypto.randomUUID()
      const r = await accionPedido(sucursal, p.id, "tomar", toma)
      if (!r.ok) return r
      manejo.seguir(r.pedido, toma)
      setTropiezo(null)
      return { ok: true }
    }),
    /** Se borra acá al instante; false: el servidor no se enteró y queda entre los abiertos. */
    descartar: async (): Promise<boolean> => {
      const b = manejo.leer()
      manejo.vaciar()
      return b === null || (await enOrden(() => accionPedido(sucursal, b.id, "descartar", b.toma))).ok
    },
  }
}

export type SesionPedido = ReturnType<typeof useSesionPedido>
