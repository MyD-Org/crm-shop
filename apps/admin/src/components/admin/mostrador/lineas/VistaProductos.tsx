"use client"

import { ArrowRight, Package } from "lucide-react"
import type { Familia, Linea } from "@/lib/mostrador/lineas"
import type { ProductoMostrador } from "@/lib/mostrador/repo"
import { precio } from "@/lib/mostrador/rotulos"
import estilos from "./linea.module.css"

const SUAVE = { color: "var(--ink-soft)" }

/** El precio de lista más bajo de la familia y si hay otros. */
function desde(f: Familia, productos: ReadonlyMap<string, ProductoMostrador>) {
  const montos = f.variantes.flatMap((v) => productos.get(v.producto)?.precios.lista ?? [])
  if (montos.length === 0) return null
  const menor = Math.min(...montos)
  return { menor, varios: montos.some((m) => m !== menor) }
}

interface VistaProductosProps {
  linea: Linea
  productos: ReadonlyMap<string, ProductoMostrador>
  grupo: string | null
  onGrupo: (id: string | null) => void
  onFamilia: (id: string) => void
  onEscena: (id: string) => void
}

export function VistaProductos({ linea, productos, grupo, onGrupo, onFamilia, onEscena }: VistaProductosProps) {
  const elegido = linea.grupos.find((g) => g.id === grupo)
  const escena = linea.escenas.find((e) => e.id === elegido?.escena)
  const familias = elegido ? linea.familias.filter((f) => f.grupos.includes(elegido.id)) : linea.familias
  const chip = (activo: boolean) => (activo ? { background: "#16191d", color: "#fff" } : { background: "#f1f0ed" })
  return (
    <div className={`${estilos.claro} absolute inset-0 overflow-y-auto overscroll-contain`}>
      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-5 py-6 md:px-9 md:py-8">
        {linea.grupos.length > 1 && (
          <nav aria-label="Usos" className={`${estilos.sinBarra} -mx-5 flex gap-2 overflow-x-auto px-5 md:-mx-9 md:px-9`}>
            <button type="button" aria-pressed={!elegido} onClick={() => onGrupo(null)} className={`${estilos.boton} h-12 shrink-0 rounded-full px-5 font-medium`} style={chip(!elegido)}>Todos</button>
            {linea.grupos.map((g) => (
              <button key={g.id} type="button" aria-pressed={g === elegido} onClick={() => onGrupo(g.id)} className={`${estilos.boton} h-12 shrink-0 rounded-full px-5 font-medium`} style={chip(g === elegido)}>{g.nombre}</button>
            ))}
          </nav>
        )}
        {escena && (
          <button key={escena.id} type="button" onClick={() => onEscena(escena.id)} className={`${estilos.boton} ${estilos.velo} relative block h-52 w-full overflow-hidden rounded-3xl text-left text-white md:h-72`}>
            {/* eslint-disable-next-line @next/next/no-img-element -- el host es R2, fuera de los dominios de next/image */}
            <img src={escena.foto.src} alt="" className="absolute inset-0 h-full w-full object-cover" style={{ objectPosition: `${escena.foco[0] * 100}% ${escena.foco[1] * 100}%` }} />
            <span className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-4 bg-gradient-to-t from-black/80 to-transparent p-6 pt-20">
              <span className={`${estilos.titulo} text-2xl font-semibold`}>{escena.nombre}</span>
              <span className="flex items-center gap-2 font-medium whitespace-nowrap">Ver con sus luces <ArrowRight size={18} aria-hidden /></span>
            </span>
          </button>
        )}
        <ul className="grid grid-cols-2 gap-x-4 gap-y-7 md:grid-cols-3 lg:grid-cols-4">
          {familias.map((f) => {
            const d = desde(f, productos)
            return (
              <li key={f.id}>
                <button type="button" onClick={() => onFamilia(f.id)} className={`${estilos.boton} group flex w-full flex-col gap-3 text-left`}>
                  <span className="flex aspect-square w-full items-center justify-center overflow-hidden rounded-2xl bg-[#f3f2ef]">
                    {f.fotos[0]
                      // eslint-disable-next-line @next/next/no-img-element -- el host es R2, fuera de los dominios de next/image
                      ? <img src={f.fotos[0].src} alt="" loading="lazy" className={`${f.fotos[0].recortada ? estilos.recorte : estilos.foto} h-full w-full object-contain p-6 transition-transform duration-500 group-hover:scale-105`} />
                      : <Package size={48} strokeWidth={1} aria-hidden style={{ color: "var(--ink-faint)" }} />}
                  </span>
                  <span className="flex flex-col">
                    <span className="text-lg leading-snug font-semibold">{f.nombre}</span>
                    <span className="text-sm" style={SUAVE}>{f.corto}</span>
                    {d && <span className="mt-1 tabular-nums">{d.varios && <span style={SUAVE}>desde </span>}{precio(d.menor)}</span>}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
