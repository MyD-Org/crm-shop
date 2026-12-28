"use client"

import { Copy, Info, Plus, Trash2, X } from "lucide-react"
import { fotosDe, type Linea } from "@/lib/mostrador/lineas"
import { precio } from "@/lib/mostrador/rotulos"
import { valoresDe, type Armado, type ColorRiel, type ConfiguradorRiel, type LuzPuesta, type TipoLuz } from "@/lib/mostrador/riel"
import estilos from "../linea.module.css"
import { productoDe, seGira, seInclina, type Productos } from "./armado"

export const MUESTRA: Record<ColorRiel, string> = { negro: "#1b1c1e", blanco: "#f4f3f0" }

interface PanelLucesProps {
  linea: Linea
  conf: ConfiguradorRiel
  productos: Productos
  armado: Armado
  elegida: LuzPuesta | null
  onAgregar: (t: TipoLuz) => void
  onCambiar: (c: Partial<LuzPuesta>) => void
  onDuplicar: () => void
  onQuitar: () => void
  onSoltar: () => void
  onFamilia: (id: string, producto?: string) => void
}

export function PanelLuces({ linea, conf, productos, armado, elegida, onAgregar, onCambiar, onDuplicar, onQuitar, onSoltar, onFamilia }: PanelLucesProps) {
  const hay = (t: TipoLuz, c: ColorRiel) => productoDe(linea, productos, t, c, armado.control)
  // Una tarjeta por familia; la medida y la apertura se eligen después, con la luz ya puesta.
  const familias = [...new Set(conf.luces.map((t) => t.familia))].flatMap((id) => {
    const f = linea.familias.find((x) => x.id === id)
    const t = conf.luces.find((x) => x.familia === id && hay(x, armado.color))
    return f ? [{ f, t: t ?? null, p: t ? hay(t, armado.color) : null }] : []
  })
  return (
    <div className="flex flex-col gap-6">
      {elegida && <LuzElegida key={elegida.id} {...{ linea, conf, productos, armado, onCambiar, onDuplicar, onQuitar, onSoltar, onFamilia }} luz={elegida} />}
      <section aria-label="Luces para sumar">
        <h3 className="mb-2.5 text-sm font-medium text-white/65">Sumar al riel</h3>
        <ul className="grid grid-cols-3 gap-2 md:max-lg:grid-cols-5">
          {familias.map(({ f, t, p }) => {
            const foto = fotosDe(f, t ? valoresDe(t, { color: armado.color }, armado.control) : { color: armado.color })[0] ?? f.fotos[0]
            return (
              <li key={f.id}>
                <button type="button" disabled={!t} onClick={() => t && onAgregar(t)} className={`${estilos.boton} ${estilos.ficha} relative flex h-full w-full flex-col rounded-2xl p-2 text-left disabled:opacity-40`}>
                  <span className="mb-2 flex aspect-square w-full items-center justify-center rounded-xl bg-[#e9e7e3]">
                    {/* eslint-disable-next-line @next/next/no-img-element -- el host es R2, fuera de los dominios de next/image */}
                    {foto && <img src={foto.src} alt="" loading="lazy" className="h-full w-full object-contain p-1.5" />}
                  </span>
                  <span className="text-[13px] leading-tight font-medium">{f.nombre}</span>
                  <span className="mt-0.5 text-xs tabular-nums text-white/65">{p ? precio(p.precios.lista) : "No viene en Smart"}</span>
                  {t && <span aria-hidden className="absolute top-3 right-3 flex h-6 w-6 items-center justify-center rounded-full bg-[#16191d]"><Plus size={14} /></span>}
                </button>
              </li>
            )
          })}
        </ul>
      </section>
    </div>
  )
}

function LuzElegida({ linea, conf, productos, armado, luz, onCambiar, onDuplicar, onQuitar, onSoltar, onFamilia }: Omit<PanelLucesProps, "elegida" | "onAgregar"> & { luz: LuzPuesta }) {
  const tipo = conf.luces.find((t) => t.id === luz.tipo)!
  const f = linea.familias.find((x) => x.id === tipo.familia)
  const p = productoDe(linea, productos, tipo, luz.color, armado.control)
  const medidas = conf.luces.filter((t) => t.familia === tipo.familia && productoDe(linea, productos, t, luz.color, armado.control))
  const colores = (["negro", "blanco"] as const).filter((c) => productoDe(linea, productos, tipo, c, armado.control))
  const accion = `${estilos.boton} ${estilos.ficha} flex h-11 flex-1 items-center justify-center gap-2 rounded-full px-3 text-sm font-medium`
  return (
    <section aria-label="Luz elegida" className={`${estilos.velo} flex flex-col gap-4 rounded-3xl bg-[#ffe2b8]/10 p-4`} style={{ boxShadow: "inset 0 0 0 1px rgb(255 226 184 / 0.4)" }}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-lg leading-tight font-semibold">{f?.nombre}</h3>
          <p className="tabular-nums text-white/75">{tipo.nombre}{p && ` · ${precio(p.precios.lista)}`}</p>
        </div>
        <button type="button" aria-label="Listo" onClick={onSoltar} className={`${estilos.boton} -m-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full`}><X size={18} aria-hidden /></button>
      </div>
      {medidas.length > 1 && (
        <div role="group" aria-label="Medida" className="flex flex-wrap gap-2">
          {medidas.map((t) => <button key={t.id} type="button" aria-pressed={t.id === tipo.id} onClick={() => onCambiar({ tipo: t.id })} className={`${estilos.boton} ${estilos.ficha} h-11 rounded-full px-3.5 text-sm font-medium tabular-nums`}>{t.nombre}</button>)}
        </div>
      )}
      {colores.length > 1 && (
        <div role="group" aria-label="Color" className="flex gap-2">
          {colores.map((c) => (
            <button key={c} type="button" aria-label={c} aria-pressed={c === luz.color} onClick={() => onCambiar({ color: c })} className={`${estilos.boton} ${estilos.ficha} flex h-11 w-11 items-center justify-center rounded-full`}>
              <span aria-hidden className="h-6 w-6 rounded-full border border-white/30" style={{ background: MUESTRA[c] }} />
            </button>
          ))}
        </div>
      )}
      {(seInclina(tipo) || seGira(tipo)) && (
        <div className="flex flex-col text-sm">
          {seInclina(tipo) && <Angulo rotulo="Inclinar" valor={luz.inclina} min={-80} max={80} onCambio={(n) => onCambiar({ inclina: n })} />}
          {seGira(tipo) && <Angulo rotulo="Girar" valor={luz.giro} min={-180} max={180} onCambio={(n) => onCambiar({ giro: n })} />}
        </div>
      )}
      <div className="flex gap-2">
        <button type="button" onClick={onDuplicar} className={accion}><Copy size={16} aria-hidden /> Otra igual</button>
        <button type="button" onClick={onQuitar} className={accion}><Trash2 size={16} aria-hidden /> Quitar</button>
        {f && <button type="button" aria-label={`Ficha de ${f.nombre}`} onClick={() => onFamilia(f.id, p?.id)} className={`${accion} max-w-11 !px-0`}><Info size={18} aria-hidden /></button>}
      </div>
    </section>
  )
}

export function Angulo({ rotulo, valor, min, max, onCambio }: { rotulo: string; valor: number; min: number; max: number; onCambio: (n: number) => void }) {
  return (
    <label className="flex items-center gap-3">
      <span className="w-14">{rotulo}</span>
      <input type="range" min={min} max={max} step={5} value={valor} onChange={(e) => onCambio(Number(e.target.value))} className={`${estilos.rango} min-w-0 flex-1`} />
      <span className="w-10 text-right tabular-nums">{valor}°</span>
    </label>
  )
}
