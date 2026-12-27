"use client"

import { useId, useState } from "react"
import { circulo } from "@/lib/mostrador/lineas"
import estilos from "./linea.module.css"

const ANCHO = 440
const ALTO = 236
const ARRIBA = 18
const PERSONA = 1.7
const metrosTexto = (n: number) => n.toLocaleString("es-AR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })

interface HazProps {
  /** Aperturas para comparar; con una sola no se elige. */
  grados: number[]
  elegido: number
  onElegir?: (g: number) => void
  color: string
}

/** El cono de luz a escala: cuánto abarca según el ángulo y la distancia. */
export function Haz({ grados, elegido, onElegir, color }: HazProps) {
  const [metros, setMetros] = useState(3)
  const id = useId()
  // Todo a la misma escala, y lo más grande que entre.
  const pxMetro = Math.min((ALTO - ARRIBA - 16) / Math.max(metros, PERSONA), (ANCHO - 90) / Math.max(circulo(elegido, metros), 1))
  const piso = ALTO - 16
  const lampara = piso - metros * pxMetro
  const radio = (circulo(elegido, metros) / 2) * pxMetro
  const cx = ANCHO / 2
  return (
    <div className="overflow-hidden rounded-2xl bg-[#0d0d10] text-white" style={{ colorScheme: "dark" }}>
      <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} role="img" aria-label={`Con ${elegido} grados, a ${metrosTexto(metros)} metros ilumina un círculo de ${metrosTexto(circulo(elegido, metros))} metros`} className="block w-full">
        <defs>
          <linearGradient id={`${id}c`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={lampara} y2={piso}>
            <stop offset="0" stopColor={color} stopOpacity="0.95" />
            <stop offset="0.35" stopColor={color} stopOpacity="0.4" />
            <stop offset="1" stopColor={color} stopOpacity="0.14" />
          </linearGradient>
          <radialGradient id={`${id}p`}>
            <stop offset="0" stopColor={color} stopOpacity="1" />
            <stop offset="0.6" stopColor={color} stopOpacity="0.55" />
            <stop offset="1" stopColor={color} stopOpacity="0" />
          </radialGradient>
          <filter id={`${id}b`} x="-20%" y="-10%" width="140%" height="120%"><feGaussianBlur stdDeviation="3" /></filter>
        </defs>
        <line x1="0" x2={ANCHO} y1={piso} y2={piso} stroke="#fff" strokeOpacity="0.14" />
        <polygon points={`${cx - 5},${lampara} ${cx + 5},${lampara} ${cx + radio},${piso} ${cx - radio},${piso}`} fill={`url(#${id}c)`} filter={`url(#${id}b)`} />
        <ellipse cx={cx} cy={piso} rx={radio * 1.12} ry={Math.min(13, 3 + radio * 0.09)} fill={`url(#${id}p)`} />
        {/* Una persona de 1,70 m, para darse una idea del tamaño. */}
        <g transform={`translate(${Math.min(ANCHO - 20, cx + radio + 26)} ${piso}) scale(${pxMetro})`} fill="#fff" fillOpacity="0.34">
          <circle cx="0" cy="-1.57" r="0.12" />
          <path d="M-.21-1.18Q-.21-1.4 0-1.4T.21-1.18L.17-.78H.12L.1 0H.01V-.68H-.01V0H-.1L-.12-.78H-.17Z" />
        </g>
        <rect x={cx - 11} y={lampara - 12} width="22" height="13" rx="3" fill="#c9ccd1" />
      </svg>
      <div className="flex flex-col gap-1 px-4 pb-3">
        <p className="text-lg font-semibold tabular-nums">Ilumina un círculo de {metrosTexto(circulo(elegido, metros))} m</p>
        <label className="flex items-center gap-3 text-sm text-white/80">
          Distancia
          <input type="range" min={1} max={6} step={0.5} value={metros} onChange={(e) => setMetros(Number(e.target.value))} className={`${estilos.rango} min-w-0 flex-1`} />
          <span className="w-12 text-right tabular-nums">{metrosTexto(metros)} m</span>
        </label>
        {onElegir && grados.length > 1 && (
          <div role="group" aria-label="Apertura" className="flex flex-wrap gap-2 pt-1">
            {grados.map((g) => (
              <button key={g} type="button" aria-pressed={g === elegido} onClick={() => onElegir(g)} className={`${estilos.boton} h-11 min-w-14 rounded-full px-3 text-sm font-semibold tabular-nums`} style={g === elegido ? { background: "#ffe2b8", color: "#1b1204" } : { background: "rgb(255 255 255 / 0.12)" }}>{g}°</button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
