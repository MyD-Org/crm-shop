"use client"

import { useState } from "react"
import { Check, ChevronDown, Info, Minus, Package, Plus, SlidersHorizontal, Trash2 } from "lucide-react"
import { precio } from "@/lib/mostrador/rotulos"
import { fuentePara, MAX_W, type Control } from "@/lib/mostrador/riel"
import estilos from "../linea.module.css"
import type { Renglon } from "./armado"

interface PanelListaProps {
  renglones: Renglon[]
  /** Vatios de cada línea independiente. */
  lineas: number[]
  control: Control
  /** Claves de lo que el cliente ya tiene. */
  yaTiene: string[]
  /** El renglón abierto: sus luces quedan señaladas en el ambiente. */
  abierto: string | null
  onAbrir: (clave: string | null) => void
  onSumar: (r: Renglon) => void
  onRestar: (r: Renglon) => void
  onQuitar: (r: Renglon) => void
  onAjustar: (r: Renglon) => void
  onYaTiene: (clave: string) => void
  onFicha: (familia: string, producto: string) => void
}

export function PanelLista({ renglones, lineas, control, ...fila }: PanelListaProps) {
  const [luces, resto] = [renglones.filter((r) => r.luces.length > 0), renglones.filter((r) => r.luces.length === 0)]
  return (
    <div className="flex flex-col gap-6">
      <Consumo lineas={lineas} control={control} />
      <Parte titulo="Luces" renglones={luces} {...fila} />
      <Parte titulo="Riel y fuente" renglones={resto} {...fila} />
    </div>
  )
}

function Consumo({ lineas, control }: { lineas: number[]; control: Control }) {
  const cargadas = lineas.filter((w) => w > 0)
  if (cargadas.length === 0) return null
  const varias = lineas.length > 1
  return (
    <section aria-label="Consumo" className="flex flex-col gap-3">
      {cargadas.map((w, i) => {
        const fuente = fuentePara(w, control) ?? MAX_W
        return (
          <div key={i}>
            <p className="flex justify-between gap-3 text-sm"><span className="text-white/65">{varias ? `Línea ${i + 1}` : "Consumo"}</span><span className="tabular-nums">{w} W con fuente de {fuente} W</span></p>
            <div aria-hidden className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/15"><div className="h-full rounded-full bg-[#ffe2b8] transition-[width] duration-500" style={{ width: `${Math.min(1, w / fuente) * 100}%` }} /></div>
          </div>
        )
      })}
      {varias && <p className="text-sm leading-snug text-white/75">El riel soporta hasta {MAX_W} W. Con más luces se separa en líneas, cada una con su fuente y su propia alimentación. En el ambiente se marca dónde se corta.</p>}
    </section>
  )
}

type FilaProps = Omit<PanelListaProps, "renglones" | "lineas" | "control">

function Parte({ titulo, renglones, ...fila }: FilaProps & { titulo: string; renglones: Renglon[] }) {
  if (renglones.length === 0) return null
  return (
    <section aria-label={titulo}>
      <h3 className="mb-1 text-sm font-medium text-white/65">{titulo}</h3>
      <ul className="divide-y divide-white/10">{renglones.map((r) => <Fila key={r.clave} r={r} {...fila} />)}</ul>
    </section>
  )
}

const accion = `${estilos.boton} ${estilos.ficha} flex h-11 items-center justify-center gap-2 rounded-full px-4 text-sm font-medium`

function Fila({ r, yaTiene, abierto, onAbrir, onSumar, onRestar, onQuitar, onAjustar, onYaTiene, onFicha }: FilaProps & { r: Renglon }) {
  // Una sola se quita directo; con varias iguales se pregunta antes.
  const [quitando, setQuitando] = useState(false)
  const esLuz = r.luces.length > 0
  const activo = abierto === r.clave
  const tiene = yaTiene.includes(r.clave)
  const { producto: p, familia } = r
  return (
    <li>
      <button
        type="button"
        aria-expanded={activo}
        onClick={() => { setQuitando(false); onAbrir(activo ? null : r.clave) }}
        className={`${estilos.boton} -mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-xl px-2 py-2.5 text-left`}
      >
        <span className="flex h-13 w-13 shrink-0 items-center justify-center rounded-xl bg-[#e9e7e3] text-[#7a766e]">
          {r.foto
            // eslint-disable-next-line @next/next/no-img-element -- el host es R2, fuera de los dominios de next/image
            ? <img src={r.foto.src} alt="" loading="lazy" className="h-full w-full object-contain p-1" />
            : <Package size={22} strokeWidth={1.4} aria-hidden />}
        </span>
        <span className="min-w-0 flex-1 leading-snug">
          <span className={tiene ? "text-white/55 line-through" : ""}>{r.nombre}</span>
          <span className="block text-sm text-white/65 tabular-nums">
            {!p ? <span className="text-[#ffb4a8]">No está en el catálogo. Consultar.</span> : tiene ? "Ya lo tiene" : `${r.cantidad} × ${precio(p.precios.lista)}`}
          </span>
        </span>
        {p && !tiene && <span className="shrink-0 font-medium tabular-nums">{precio(p.precios.lista === null ? null : p.precios.lista * r.cantidad)}</span>}
        <ChevronDown size={18} aria-hidden className={`shrink-0 text-white/55 transition-transform ${activo ? "rotate-180" : ""}`} />
      </button>
      {activo && (
        <div className={`${estilos.velo} flex flex-wrap items-center gap-2 pb-4`}>
          {quitando ? (
            <>
              <p className="w-full text-sm">Se quitan las {r.luces.length} del riel.</p>
              <button type="button" onClick={() => onQuitar(r)} className={`${accion} bg-[#ffb4a8]! text-[#2a0d08]`}>Quitar todas</button>
              <button type="button" onClick={() => setQuitando(false)} className={accion}>Cancelar</button>
            </>
          ) : (
            <>
              {esLuz && (
                <div role="group" aria-label={`Cantidad de ${r.nombre}`} className={`${estilos.ficha} flex items-center rounded-full`}>
                  <button type="button" aria-label="Quitar una" onClick={() => onRestar(r)} className={`${estilos.boton} flex h-11 w-11 items-center justify-center rounded-full`}><Minus size={18} aria-hidden /></button>
                  <output className="w-8 text-center font-semibold tabular-nums">{r.cantidad}</output>
                  <button type="button" aria-label="Sumar una" onClick={() => onSumar(r)} className={`${estilos.boton} flex h-11 w-11 items-center justify-center rounded-full`}><Plus size={18} aria-hidden /></button>
                </div>
              )}
              {esLuz && <button type="button" onClick={() => onAjustar(r)} className={accion}><SlidersHorizontal size={16} aria-hidden /> Ajustar</button>}
              {familia && p && <button type="button" onClick={() => onFicha(familia, p.id)} className={accion}><Info size={16} aria-hidden /> Ver ficha</button>}
              {esLuz
                ? <button type="button" onClick={() => (r.luces.length > 1 ? setQuitando(true) : onQuitar(r))} className={accion}><Trash2 size={16} aria-hidden /> Quitar</button>
                : <button type="button" aria-pressed={tiene} onClick={() => onYaTiene(r.clave)} className={accion}>{tiene && <Check size={16} aria-hidden />} Ya lo tiene</button>}
            </>
          )}
        </div>
      )}
    </li>
  )
}
