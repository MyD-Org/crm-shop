"use client"

import { useEffect, useRef, useState } from "react"
import { Lightbulb, LightbulbOff, Pause, Play, X } from "lucide-react"
import type { Escena, Luz } from "@/lib/mostrador/lineas"
import estilos from "./linea.module.css"
import type { Luces } from "./luces"

const CALIDA = "#ffd9a0"
const PASO_MS = 2200

const muestraDe = (z: Luz, id: string | null) => z.colores?.find((c) => c.id === id)?.muestra ?? CALIDA

interface TableroLucesProps {
  /** En una columna angosta: las zonas van de a dos. */
  compacto?: boolean
  escena: Escena
  luces: Luces
  /** La zona que se tocó por última vez. */
  tocada: string | null
  onTocar: (id: string) => void
  onListo: () => void
}

/** Encender, apagar, atenuar y cambiar el color de las luces de una escena. */
export function TableroLuces({ compacto = false, escena, luces, tocada, onTocar, onListo }: TableroLucesProps) {
  const abierta = escena.luces.find((z) => z.id === tocada && z.colores)
  const { algunaPrendida } = luces

  return (
    <div className="flex flex-col items-start gap-3 max-md:items-stretch">
      {abierta && <Paleta key={abierta.id} luz={abierta} luces={luces} onCerrar={onListo} />}
      <div className={compacto ? "grid w-full grid-cols-2 gap-2" : `${estilos.sinBarra} flex gap-2 max-md:-mx-5 max-md:overflow-x-auto max-md:px-5 md:max-w-full md:flex-wrap`}>
        <button
          type="button"
          onClick={() => luces.todas(!algunaPrendida)}
          className={`${estilos.boton} flex h-12 shrink-0 items-center gap-2.5 rounded-full px-5 font-semibold`}
          style={algunaPrendida ? { background: "#fff", color: "#0a0a0c" } : { background: "var(--linea-luz)", color: "#1b1204" }}
        >
          {algunaPrendida ? <LightbulbOff size={20} aria-hidden /> : <Lightbulb size={20} aria-hidden />}
          {algunaPrendida ? "Apagar" : "Encender"}
        </button>
        {escena.luces.length > 1 && escena.luces.map((z) => {
          const prendida = luces.prendida(z.id)
          const color = muestraDe(z, luces.color(z.id))
          return (
            <button
              key={z.id}
              type="button"
              aria-pressed={prendida}
              onClick={() => onTocar(z.id)}
              className={`${estilos.boton} ${estilos.vidrio} flex h-12 shrink-0 items-center gap-2.5 rounded-full px-4 font-medium whitespace-nowrap ${compacto ? "text-sm" : ""}`}
              style={{ borderColor: z.id === tocada ? "#fff" : undefined }}
            >
              <span aria-hidden className="h-3 w-3 shrink-0 rounded-full transition-all duration-300" style={prendida ? { background: color, boxShadow: `0 0 12px 2px ${color}` } : { background: "rgb(255 255 255 / 0.22)" }} />
              <span style={{ opacity: prendida ? 1 : 0.66 }}>{z.nombre}</span>
            </button>
          )
        })}
      </div>
      <div className="flex flex-wrap items-center gap-x-7 gap-y-1 text-sm transition-opacity" style={{ opacity: algunaPrendida ? 1 : 0.4 }}>
        <label className="flex items-center gap-3">
          Intensidad
          <input type="range" min={15} max={100} value={Math.round(luces.nivel * 100)} disabled={!algunaPrendida} onChange={(e) => luces.intensidad(Number(e.target.value) / 100)} className={`${estilos.rango} w-40`} />
        </label>
        {escena.tono && luces.kelvin !== null && (
          <label className="flex items-center gap-3">
            Tono
            <input
              type="range"
              min={escena.tono.min}
              max={escena.tono.max}
              step={100}
              value={luces.kelvin}
              disabled={!algunaPrendida}
              onChange={(e) => luces.temperatura(Number(e.target.value))}
              className={`${estilos.rango} w-40`}
              style={{ "--pista": "linear-gradient(to right,#ff9a3c,#ffd9a6,#fff,#cfe0ff)" } as React.CSSProperties}
            />
            <span className="w-14 tabular-nums">{luces.kelvin} K</span>
          </label>
        )}
      </div>
    </div>
  )
}

function Paleta({ luz, luces, onCerrar }: { luz: Luz; luces: Luces; onCerrar: () => void }) {
  const [sola, setSola] = useState(false)
  const colores = luz.colores ?? []
  const actual = luces.color(luz.id)
  const estado = useRef({ colores, actual, pintar: luces.pintar })
  useEffect(() => {
    estado.current = { colores, actual, pintar: luces.pintar }
  })
  // Como un controlador de RGB: pasa de un color al siguiente.
  useEffect(() => {
    if (!sola) return
    const seguir = () => {
      const { colores: c, actual: a, pintar } = estado.current
      pintar(luz.id, c[(c.findIndex((x) => x.id === a) + 1) % c.length].id)
    }
    seguir()
    const t = setInterval(seguir, PASO_MS)
    return () => clearInterval(t)
  }, [sola, luz.id])

  return (
    <div role="group" aria-label={`Color de ${luz.nombre.toLowerCase()}`} className={`${estilos.vidrio} ${estilos.velo} flex max-w-full flex-wrap items-center gap-1 rounded-[26px] p-1.5`}>
      <span className="px-3 text-sm font-medium max-sm:hidden">{luz.nombre}</span>
      {colores.map((c) => (
        <button
          key={c.id}
          type="button"
          aria-label={c.nombre}
          aria-pressed={actual === c.id}
          title={c.nombre}
          onClick={() => { setSola(false); luces.pintar(luz.id, c.id) }}
          className={`${estilos.boton} flex h-11 w-11 items-center justify-center rounded-full`}
          style={{ boxShadow: actual === c.id ? "inset 0 0 0 2px #fff" : undefined }}
        >
          <span aria-hidden className="h-7 w-7 rounded-full" style={{ background: c.muestra }} />
        </button>
      ))}
      <button type="button" aria-pressed={sola} onClick={() => setSola((s) => !s)} className={`${estilos.boton} flex h-11 items-center gap-2 rounded-full px-3 text-sm font-medium`}>
        {sola ? <Pause size={16} aria-hidden /> : <Play size={16} aria-hidden />} {sola ? "Detener" : "Cambiar solo"}
      </button>
      <button type="button" aria-label="Cerrar colores" onClick={onCerrar} className={`${estilos.boton} flex h-11 w-11 items-center justify-center rounded-full`}>
        <X size={18} aria-hidden />
      </button>
    </div>
  )
}
