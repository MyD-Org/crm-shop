"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"
import type { Escena } from "@/lib/mostrador/lineas"
import type { Caja } from "./encuadre"
import estilos from "./linea.module.css"
import { MotorLuz, recorte, zonaEn, type EstadoLuz } from "./motorLuz"

const DESVANECER_MS = 200
const ENTRE_LUCES_MS = 230

interface EscenaLuzProps {
  escena: Escena
  /** Dónde va la foto; null mientras no se sabe el tamaño de la pantalla. */
  caja: Caja | null
  /** Una por zona y al final la del resto de la foto. */
  estados: EstadoLuz[]
  blanco: [number, number, number]
  /** Se tocó una zona de luz. */
  onZona?: (i: number) => void
  /** Se deslizó hacia un costado: 1 la siguiente, -1 la anterior. */
  onPasar?: (hacia: 1 | -1) => void
  /** Lo que va pegado a la foto: recibe cómo pasar de un punto de la foto (0..1) a un lugar en la caja. */
  children?: (ubicar: (x: number, y: number) => { left: string; top: string } | null) => ReactNode
}

/** La foto de una escena, con sus luces encendidas o apagadas por zona. */
export function EscenaLuz({ escena, caja, estados, blanco, onZona, onPasar, children }: EscenaLuzProps) {
  const lienzo = useRef<HTMLDivElement>(null)
  const motor = useRef<MotorLuz | null>(null)
  const [lista, setLista] = useState<string | null>(null)
  // Sin WebGL, o si se corta: la foto y su versión apagada, una encima de la otra.
  const [simple, setSimple] = useState(false)
  const conLuces = escena.luces.length > 0 && escena.noche !== undefined

  const hayCaja = caja !== null
  useEffect(() => {
    const lugar = lienzo.current
    if (!hayCaja || !conLuces || simple || !lugar) return
    const canvas = document.createElement("canvas")
    lugar.prepend(canvas)
    const nuevo = MotorLuz.crear(canvas)
    // La foto simple se resuelve en otro momento: acá todavía se está dibujando.
    if (!nuevo) {
      canvas.remove()
      const t = setTimeout(() => setSimple(true))
      return () => clearTimeout(t)
    }
    nuevo.quieto = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    motor.current = nuevo
    const cortado = () => setSimple(true)
    canvas.addEventListener("webglcontextlost", cortado)
    const ver = new ResizeObserver(() => nuevo.medir())
    ver.observe(canvas)
    return () => {
      canvas.removeEventListener("webglcontextlost", cortado)
      ver.disconnect()
      nuevo.destruir()
      canvas.remove()
      motor.current = null
      setLista(null)
    }
  }, [hayCaja, conLuces, simple])

  useEffect(() => {
    const m = motor.current
    if (!hayCaja || !conLuces || simple || !m) return
    let vigente = true
    // La escena anterior se va a negro antes de cambiar la foto.
    const t = setTimeout(() => {
      m.cargar(escena, () => vigente).then((ok) => ok && setLista(escena.id), () => vigente && setSimple(true))
    }, m.vacio ? 0 : DESVANECER_MS)
    return () => {
      vigente = false
      clearTimeout(t)
    }
  }, [escena, hayCaja, conLuces, simple])

  useEffect(() => {
    if (lista === escena.id) motor.current?.poner(estados, blanco, ENTRE_LUCES_MS)
  }, [lista, escena.id, estados, blanco])

  const visto = caja && recorte(escena.foto, escena.foco, caja.w, caja.h)

  const inicio = useRef<{ x: number; y: number } | null>(null)
  function soltar(e: React.PointerEvent<HTMLDivElement>) {
    const i = inicio.current
    inicio.current = null
    if (!i || !visto) return
    const [dx, dy] = [e.clientX - i.x, e.clientY - i.y]
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) return onPasar?.(dx < 0 ? 1 : -1)
    if (Math.hypot(dx, dy) > 10 || !onZona || !conLuces) return
    const r = e.currentTarget.getBoundingClientRect()
    const x = visto.x + ((e.clientX - r.left) / r.width) * visto.w
    const y = visto.y + ((e.clientY - r.top) / r.height) * visto.h
    zonaEn(escena, x, y).then((z) => z !== null && onZona(z), () => {})
  }

  function ubicar(x: number, y: number) {
    if (!visto) return null
    const [a, b] = [(x - visto.x) / visto.w, (y - visto.y) / visto.h]
    return a < 0.01 || a > 0.99 || b < 0.01 || b > 0.99 ? null : { left: `${a * 100}%`, top: `${b * 100}%` }
  }

  const fuerza = estados.length > 0 ? Math.max(...estados.map((e) => e.fuerza)) : 1
  const enfoque = { objectPosition: `${escena.foco[0] * 100}% ${escena.foco[1] * 100}%` }
  const img = "absolute inset-0 h-full w-full object-cover"
  return (
    <div className="absolute inset-0 isolate overflow-hidden">
      {/* La misma foto, borrosa, sigue más allá de los bordes: la pantalla no queda con franjas negras. */}
      {caja && caja.modo !== "entera" && (
        // eslint-disable-next-line @next/next/no-img-element -- el host es R2, fuera de los dominios de next/image
        <img key={escena.id} src={escena.foto.src} alt="" aria-hidden draggable={false} className={estilos.lejos} style={{ opacity: 0.14 + fuerza * 0.36 }} />
      )}
      {caja && (
        <div
          ref={lienzo}
          data-modo={caja.modo}
          data-lista={lista === escena.id}
          className={`${estilos.escena} absolute touch-pan-y select-none`}
          style={{ left: caja.x, top: caja.y, width: caja.w, height: caja.h }}
          onPointerDown={(e) => { inicio.current = { x: e.clientX, y: e.clientY } }}
          onPointerCancel={() => { inicio.current = null }}
          onPointerUp={soltar}
        >
          {(!conLuces || simple) && (
            <>
              {/* eslint-disable @next/next/no-img-element -- el host es R2, fuera de los dominios de next/image */}
              {escena.noche && <img src={escena.noche.src} alt="" draggable={false} className={img} style={enfoque} />}
              <img src={escena.foto.src} alt="" draggable={false} className={`${img} transition-opacity duration-500`} style={{ ...enfoque, opacity: conLuces ? fuerza : 1 }} />
              {/* eslint-enable @next/next/no-img-element */}
            </>
          )}
          <span role="img" aria-label={escena.alt} className="absolute inset-0" />
          {children?.(ubicar)}
        </div>
      )}
    </div>
  )
}
