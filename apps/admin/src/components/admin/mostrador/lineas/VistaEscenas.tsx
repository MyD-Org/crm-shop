"use client"

import { useEffect, useMemo, useState } from "react"
import { ArrowLeft, ArrowRight } from "lucide-react"
import type { Escena, Familia, Linea } from "@/lib/mostrador/lineas"
import { EscenaLuz } from "./EscenaLuz"
import estilos from "./linea.module.css"
import { useLuces } from "./luces"
import { imagen, mediosDe } from "./motorLuz"
import { TableroLuces } from "./TableroLuces"

const MAX_PRODUCTOS = 4

export interface Seccion {
  id: string
  nombre: string
}

interface VistaEscenasProps {
  linea: Linea
  /** null: la portada, sobre la primera escena. */
  actual: string | null
  secciones: Seccion[]
  onEscena: (id: string) => void
  onSeccion: (id: string) => void
  onFamilia: (id: string) => void
}

const espera = (ms: number) => ({ "--espera": `${ms}ms` }) as React.CSSProperties

export function VistaEscenas({ linea, actual, secciones, onEscena, onSeccion, onFamilia }: VistaEscenasProps) {
  const { escenas, portada } = linea
  // Una línea sin escenas abre con la foto de portada sola.
  const sola = useMemo<Escena>(
    () => ({ id: "portada", nombre: linea.nombre, texto: "", alt: linea.nombre, foto: portada.foto, foco: portada.foco, luces: [], puntos: [] }),
    [linea.nombre, portada],
  )
  const i = Math.max(0, escenas.findIndex((e) => e.id === actual))
  const escena = escenas[i] ?? sola
  const luces = useLuces(escena)
  const enPortada = actual === null
  // La última zona que se tocó, en la foto o en los controles: muestra sus colores.
  const [tocada, setTocada] = useState<{ escena: string; luz: string } | null>(null)
  const luzTocada = tocada?.escena === escena.id ? tocada.luz : null
  const tocar = (id: string) => {
    luces.alternar(id)
    setTocada({ escena: escena.id, luz: id })
  }

  const siguiente = escenas[(i + 1) % escenas.length]
  // La próxima ya está lista cuando se pasa.
  useEffect(() => {
    if (!siguiente || siguiente === escena) return
    const t = setTimeout(() => mediosDe(siguiente).forEach((src) => void imagen(src).catch(() => {})), 900)
    return () => clearTimeout(t)
  }, [siguiente, escena])

  const pasar = (hacia: 1 | -1) => {
    if (escenas.length > 0) onEscena(escenas[(enPortada && hacia === 1 ? 0 : i + hacia + escenas.length) % escenas.length].id)
  }
  const familias = enPortada ? [] : [...new Set(escena.puntos.map((p) => p.familia))]
    .flatMap((id) => linea.familias.find((f) => f.id === id) ?? []).slice(0, MAX_PRODUCTOS)

  return (
    <div className="absolute inset-0">
      <EscenaLuz
        escena={escena}
        estados={luces.estados}
        blanco={luces.blanco}
        onZona={enPortada ? undefined : (n) => tocar(escena.luces[n].id)}
        onPasar={escenas.length > 1 ? pasar : undefined}
      >
        {(ubicar) => !enPortada && escena.puntos.map((p, k) => {
          const f = linea.familias.find((x) => x.id === p.familia)
          const lugar = ubicar(p.x, p.y)
          if (!f || !lugar) return null
          return (
            <button
              key={k}
              type="button"
              aria-label={`Ver ${f.nombre}`}
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              onClick={() => onFamilia(f.id)}
              className={`${estilos.punto} group absolute z-10 flex h-12 w-12 -translate-x-1/2 -translate-y-1/2 items-center justify-center`}
              style={{ ...lugar, opacity: p.luz && !luces.prendida(p.luz) ? 0.45 : 1 }}
            >
              <span aria-hidden className="h-4 w-4 rounded-full border-2 border-white bg-[#ffe2b8]" />
              <span aria-hidden className={`${estilos.vidrio} pointer-events-none absolute top-1/2 left-9 -translate-y-1/2 rounded-full px-3 py-1.5 text-sm font-medium whitespace-nowrap opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100`}>{f.nombre}</span>
            </button>
          )
        })}
      </EscenaLuz>

      <div aria-hidden className={`${estilos.sombra} pointer-events-none absolute inset-0`} />

      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col gap-5 px-5 pb-6 md:px-9 md:pb-8 [&_:is(button,label,a)]:pointer-events-auto" style={{ paddingBottom: "calc(1.5rem + env(safe-area-inset-bottom))" }}>
        {enPortada ? (
          <>
            <div className="flex max-w-3xl flex-col gap-4">
              <h2 className={`${estilos.titulo} ${estilos.entra} text-4xl leading-[1.04] font-semibold md:text-6xl`} style={espera(500)}>{portada.titulo}</h2>
              <p className={`${estilos.entra} max-w-xl text-lg text-white/80`} style={espera(650)}>{portada.texto}</p>
              <div className={`${estilos.entra} flex flex-wrap gap-3 pt-1`} style={espera(800)}>
                {secciones.map((s, n) => (
                  <button key={s.id} type="button" onClick={() => (s.id === "escenas" ? onEscena(escena.id) : onSeccion(s.id))} className={`${estilos.boton} h-14 rounded-full px-7 text-base font-semibold ${n === 0 ? "bg-white text-black" : estilos.vidrio}`}>
                    {s.nombre}
                  </button>
                ))}
              </div>
            </div>
            {escenas.length > 1 && (
              <ul className={`${estilos.entra} ${estilos.sinBarra} -mx-5 flex gap-3 overflow-x-auto px-5 md:-mx-9 md:px-9`} style={espera(950)}>
                {escenas.map((e) => (
                  <li key={e.id} className="shrink-0">
                    <button type="button" onClick={() => onEscena(e.id)} className={`${estilos.boton} relative block h-24 w-40 overflow-hidden rounded-2xl text-left md:h-28 md:w-48`} style={{ border: "1px solid rgb(255 255 255 / 0.2)" }}>
                      {/* eslint-disable-next-line @next/next/no-img-element -- el host es R2, fuera de los dominios de next/image */}
                      <img src={e.foto.src} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" style={{ objectPosition: `${e.foco[0] * 100}% ${e.foco[1] * 100}%` }} />
                      <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent px-3 pt-6 pb-2 text-sm font-medium">{e.nombre}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <div key={escena.id} className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <div className="flex min-w-0 max-w-3xl flex-1 flex-col gap-4">
              <div className={estilos.entra} style={espera(350)}>
                <h2 className={`${estilos.titulo} text-3xl leading-tight font-semibold md:text-[2.6rem]`}>{escena.nombre}</h2>
                {/* Al empezar a jugar con las luces, el texto deja el lugar a la foto. */}
                {luzTocada === null && <p className="mt-2 max-w-lg text-white/80">{escena.texto}</p>}
              </div>
              {escena.luces.length > 0 && <div className={estilos.entra} style={espera(500)}><TableroLuces escena={escena} luces={luces} tocada={luzTocada} onTocar={tocar} onListo={() => setTocada(null)} /></div>}
            </div>
            <div className="flex shrink-0 items-end justify-between gap-5 lg:flex-col">
              {familias.length > 0 && <ParaLograrlo familias={familias} onFamilia={onFamilia} />}
              {escenas.length > 1 && (
                <div className="ml-auto flex items-center gap-2">
                  <span className="px-2 text-sm whitespace-nowrap tabular-nums text-white/70 max-md:sr-only">{i + 1} de {escenas.length}</span>
                  <button type="button" aria-label="Anterior" onClick={() => pasar(-1)} className={`${estilos.boton} ${estilos.vidrio} flex h-12 w-12 items-center md:h-13 md:w-13 justify-center rounded-full`}><ArrowLeft size={20} aria-hidden /></button>
                  <button type="button" aria-label="Siguiente" onClick={() => pasar(1)} className={`${estilos.boton} ${estilos.vidrio} flex h-12 w-12 items-center md:h-13 md:w-13 justify-center rounded-full`}><ArrowRight size={20} aria-hidden /></button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function ParaLograrlo({ familias, onFamilia }: { familias: Familia[]; onFamilia: (id: string) => void }) {
  return (
    <div className="flex flex-col gap-2 lg:items-end">
      <p className="text-sm text-white/70 max-md:hidden">Para lograr este efecto</p>
      <ul className="flex gap-2">
        {familias.map((f) => (
          <li key={f.id}>
            <button type="button" aria-label={f.nombre} title={f.nombre} onClick={() => onFamilia(f.id)} className={`${estilos.boton} block h-12 w-12 overflow-hidden rounded-xl bg-white p-1 md:h-18 md:w-18`}>
              {/* eslint-disable-next-line @next/next/no-img-element -- el host es R2, fuera de los dominios de next/image */}
              {f.fotos[0] && <img src={f.fotos[0].src} alt="" className="h-full w-full object-contain" />}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
