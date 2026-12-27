"use client"

import { useEffect, useState } from "react"
import { listarPedidos, type Pedidos, type Respuesta } from "./api"

const CADA_MS = 10_000

/** Los pedidos de la sucursal. Se actualizan solos mientras están a la vista; si falla una vuelta queda lo último que se leyó. */
export function usePedidos(sucursal: string) {
  const [r, setR] = useState<Respuesta<Pedidos> | null>(null)
  const [vuelta, setVuelta] = useState(0)

  useEffect(() => {
    const corte = new AbortController()
    const leer = () => {
      if (document.visibilityState !== "visible") return
      listarPedidos(sucursal, corte.signal).then((n) => setR((previo) => (n.ok || !previo?.ok || n.motivo === "sesion" ? n : previo)), () => {})
    }
    leer()
    const t = setInterval(leer, CADA_MS)
    document.addEventListener("visibilitychange", leer)
    return () => {
      corte.abort()
      clearInterval(t)
      document.removeEventListener("visibilitychange", leer)
    }
  }, [sucursal, vuelta])

  return {
    r,
    poner: (valor: Pedidos) => setR({ ok: true, valor }),
    releer: () => setVuelta((n) => n + 1),
    /** De cero, como al entrar. */
    reintentar: () => {
      setR(null)
      setVuelta((n) => n + 1)
    },
  }
}
