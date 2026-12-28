"use client"

import { Minus, Plus, RotateCcw, RotateCw } from "lucide-react"
import type { Lugar, topesLugar } from "@/lib/mostrador/foto"
import { LARGO, LARGO_B, type Armado, type ConfiguradorRiel, type Control, type Ejemplo, type Forma } from "@/lib/mostrador/riel"
import estilos from "../linea.module.css"
import { MUESTRA } from "./PanelLuces"

const FORMAS: { id: Forma; nombre: string; d: string }[] = [
  { id: "recta", nombre: "Recta", d: "M4 16h24" },
  { id: "ele", nombre: "En L", d: "M5 9h20v15" },
  { id: "cuadro", nombre: "Rectángulo", d: "M5 8h22v16H5z" },
  { id: "pared", nombre: "Techo y pared", d: "M5 9l11-3v20" },
]
const CONTROLES: { id: Control; nombre: string; texto: string }[] = [
  { id: "simple", nombre: "Encendido", texto: "Se prende y se apaga desde la llave." },
  { id: "dimerizable", nombre: "Dimerizable", texto: "Además se regula la intensidad." },
  { id: "smart", nombre: "Smart", texto: "Intensidad y tono desde el celular, de cálido a frío." },
]
const LARGO_ROTULO: Record<Forma, [string, string?]> = { recta: ["Largo"], ele: ["Largo", "Otro lado"], cuadro: ["Ancho", "Profundidad"], pared: ["Por el techo", "Por la pared"] }

interface PanelRielProps {
  conf: ConfiguradorRiel
  armado: Armado
  onCambio: (c: Partial<Armado>) => void
  /** El riel ya pensado para el ambiente que se está viendo; null si es el que está puesto. */
  ejemplo: Ejemplo | null
  onEjemplo: (e: Ejemplo) => void
  /** Sobre la foto del cliente, dónde va; en los ambientes dibujados tiene su lugar fijo. */
  techo?: { lugar: Lugar; topes: ReturnType<typeof topesLugar>; onCambio: (l: Lugar) => void }
}

export function PanelRiel({ conf, armado: a, ejemplo, onCambio, onEjemplo, techo }: PanelRielProps) {
  const sistema = conf.sistemas.find((s) => s.id === a.sistema)!
  const [rotuloA, rotuloB] = LARGO_ROTULO[a.forma]
  const topes = LARGO_B[a.forma]
  return (
    <div className="flex flex-col gap-7">
      <Grupo titulo="Tipo de riel">
        <div className="flex flex-col gap-2">
          {conf.sistemas.map((s) => (
            <button key={s.id} type="button" aria-pressed={s.id === a.sistema} onClick={() => onCambio({ sistema: s.id })} className={`${estilos.boton} ${estilos.ficha} rounded-2xl px-4 py-3 text-left`}>
              <span className="block font-semibold">{s.nombre}</span>
              <span className="block text-sm text-white/65">{s.texto}</span>
            </button>
          ))}
        </div>
      </Grupo>
      {sistema.colores.length > 1 && (
        <Grupo titulo="Color">
          <div className="flex gap-2">
            {sistema.colores.map((c) => (
              <button key={c} type="button" aria-pressed={c === a.color} onClick={() => onCambio({ color: c })} className={`${estilos.boton} ${estilos.ficha} flex h-12 items-center gap-2.5 rounded-full pr-5 pl-3 font-medium capitalize`}>
                <span aria-hidden className="h-6 w-6 rounded-full border border-white/30" style={{ background: MUESTRA[c] }} />{c}
              </button>
            ))}
          </div>
        </Grupo>
      )}
      <Grupo titulo="Recorrido">
        <div className="grid grid-cols-2 gap-2">
          {FORMAS.filter((f) => sistema.formas.includes(f.id)).map((f) => (
            <button key={f.id} type="button" aria-pressed={f.id === a.forma} onClick={() => onCambio({ forma: f.id })} className={`${estilos.boton} ${estilos.ficha} flex h-14 items-center gap-3 rounded-2xl px-3 text-left font-medium`}>
              <svg viewBox="0 0 32 32" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round" aria-hidden className="shrink-0"><path d={f.d} /></svg>
              <span className="leading-tight">{f.nombre}</span>
            </button>
          ))}
        </div>
        <div className="mt-3 flex flex-col gap-2">
          <Largo rotulo={rotuloA} valor={a.a} {...LARGO} onCambio={(n) => onCambio({ a: n })} />
          {rotuloB && <Largo rotulo={rotuloB} valor={a.b} {...topes} onCambio={(n) => onCambio({ b: n })} />}
        </div>
      </Grupo>
      {techo && (
        <Grupo titulo="Lugar en el techo">
          <Corrido rotulo="De lado" valor={techo.lugar.x} topes={techo.topes.x} onCambio={(x) => techo.onCambio({ ...techo.lugar, x })} />
          {a.forma !== "pared" && (
            <>
              <Corrido rotulo="Del fondo" valor={techo.lugar.z} topes={techo.topes.z} onCambio={(z) => techo.onCambio({ ...techo.lugar, z })} />
              <button type="button" onClick={() => techo.onCambio({ ...techo.lugar, girado: !techo.lugar.girado })} className={`${estilos.boton} ${estilos.ficha} mt-2 flex h-12 w-full items-center justify-center gap-2.5 rounded-full px-5 font-medium`}><RotateCw size={17} aria-hidden /> Girar</button>
            </>
          )}
        </Grupo>
      )}
      {a.sistema === "bold" && (
        <Grupo titulo="Montaje">
          <div className="flex gap-2">
            {(["aplicar", "colgar"] as const).map((m) => <button key={m} type="button" aria-pressed={m === a.montaje} onClick={() => onCambio({ montaje: m })} className={`${estilos.boton} ${estilos.ficha} h-12 flex-1 rounded-full font-medium`}>{m === "aplicar" ? "Al techo" : "Colgado"}</button>)}
          </div>
        </Grupo>
      )}
      <Grupo titulo="Cómo se maneja">
        <div className="flex flex-col gap-2">
          {CONTROLES.map((c) => (
            <button key={c.id} type="button" aria-pressed={c.id === a.control} onClick={() => onCambio({ control: c.id })} className={`${estilos.boton} ${estilos.ficha} rounded-2xl px-4 py-3 text-left`}>
              <span className="block font-semibold">{c.nombre}</span>
              <span className="block text-sm text-white/65">{c.texto}</span>
            </button>
          ))}
        </div>
      </Grupo>
      {ejemplo && (
        <button type="button" onClick={() => onEjemplo(ejemplo)} className={`${estilos.boton} ${estilos.ficha} flex h-12 items-center justify-center gap-2.5 rounded-full px-5 font-medium`}>
          <RotateCcw size={17} aria-hidden /> Usar el riel de ejemplo de {ejemplo.nombre.toLowerCase()}
        </button>
      )}
    </div>
  )
}

function Grupo({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return <section aria-label={titulo}><h3 className="mb-2.5 text-sm font-medium text-white/65">{titulo}</h3>{children}</section>
}

function Largo({ rotulo, valor, min, max, onCambio }: { rotulo: string; valor: number; min: number; max: number; onCambio: (n: number) => void }) {
  const boton = `${estilos.boton} flex h-11 w-11 items-center justify-center rounded-full disabled:opacity-30`
  return (
    <div className="flex items-center justify-between gap-3">
      <span>{rotulo}</span>
      <div role="group" aria-label={rotulo} className={`${estilos.ficha} flex items-center rounded-full`}>
        <button type="button" aria-label={`Acortar ${rotulo.toLowerCase()}`} disabled={valor <= min} onClick={() => onCambio(valor - 1)} className={boton}><Minus size={18} aria-hidden /></button>
        <output className="w-14 text-center font-semibold tabular-nums">{valor} m</output>
        <button type="button" aria-label={`Alargar ${rotulo.toLowerCase()}`} disabled={valor >= max} onClick={() => onCambio(valor + 1)} className={boton}><Plus size={18} aria-hidden /></button>
      </div>
    </div>
  )
}

function Corrido({ rotulo, valor, topes: [min, max], onCambio }: { rotulo: string; valor: number; topes: [number, number]; onCambio: (n: number) => void }) {
  return (
    <label className="flex items-center gap-3">
      <span className="w-20">{rotulo}</span>
      <input type="range" min={min} max={max} step={0.05} value={valor} disabled={max - min < 0.05} onChange={(e) => onCambio(Number(e.target.value))} className={`${estilos.rango} min-w-0 flex-1 disabled:opacity-40`} />
    </label>
  )
}
