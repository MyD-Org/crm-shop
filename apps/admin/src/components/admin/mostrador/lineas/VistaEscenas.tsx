"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { ArrowLeft, ArrowRight, Lightbulb, LightbulbOff, Maximize2, Minimize2 } from "lucide-react"
import type { Escena, Familia, Linea } from "@/lib/mostrador/lineas"
import { encuadrar, llenar } from "./encuadre"
import { EscenaLuz } from "./EscenaLuz"
import estilos from "./linea.module.css"
import { useLuces } from "./luces"
import { imagen, mediosDe } from "./motorLuz"
import { TableroLuces } from "./TableroLuces"

const ANCHA = 1024
const MAX_PRODUCTOS = 8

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

  // La foto sola, sin nada que leer: para mirarla con el cliente.
  const [sinTexto, setSinTexto] = useState(false)
  const marco = useRef<HTMLDivElement>(null)
  const [medida, setMedida] = useState<{ w: number; h: number } | null>(null)
  useEffect(() => {
    const m = marco.current
    if (!m) return
    const ver = new ResizeObserver(() => setMedida({ w: m.clientWidth, h: m.clientHeight }))
    ver.observe(m)
    return () => ver.disconnect()
  }, [])
  const caja = useMemo(
    () => medida && (enPortada ? llenar(medida.w, medida.h) : encuadrar(medida.w, medida.h, escena.foto, sinTexto)),
    [medida, enPortada, escena, sinTexto],
  )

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

  // Con lugar de sobra las flechas van debajo de los productos; si no, fijas: siempre se puede pasar.
  const alPie = caja?.modo === "lado" || (medida?.w ?? 0) < ANCHA
  const redondo = `${estilos.boton} ${estilos.vidrio} flex h-12 w-12 shrink-0 items-center justify-center rounded-full`
  const pasos = (
    <div className="flex items-center gap-2">
      <button type="button" aria-label={sinTexto ? "Volver a los detalles" : "Ver sólo la foto"} onClick={() => setSinTexto(!sinTexto)} className={redondo}>{sinTexto ? <Minimize2 size={19} aria-hidden /> : <Maximize2 size={19} aria-hidden />}</button>
      {escenas.length > 1 && (
        <>
          <span className="ml-auto px-2 text-sm whitespace-nowrap tabular-nums text-white/70">{i + 1} de {escenas.length}</span>
          <button type="button" aria-label="Anterior" onClick={() => pasar(-1)} className={redondo}><ArrowLeft size={20} aria-hidden /></button>
          <button type="button" aria-label="Siguiente" onClick={() => pasar(1)} className={redondo}><ArrowRight size={20} aria-hidden /></button>
        </>
      )}
    </div>
  )

  return (
    <div ref={marco} className="absolute inset-0">
      <EscenaLuz
        escena={escena}
        caja={caja}
        estados={luces.estados}
        blanco={luces.blanco}
        onZona={enPortada ? undefined : (n) => tocar(escena.luces[n].id)}
        onPasar={escenas.length > 1 ? pasar : undefined}
      >
        {(ubicar) => !enPortada && !sinTexto && escena.puntos.map((p, k) => {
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

      {enPortada ? (
        <>
        <div aria-hidden className={`${estilos.sombra} pointer-events-none absolute inset-0`} />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col gap-5 px-5 pb-6 md:px-9 md:pb-8 [&_:is(button,label,a)]:pointer-events-auto" style={{ paddingBottom: "calc(1.5rem + env(safe-area-inset-bottom))" }}>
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
        </div>
        </>
      ) : sinTexto ? (
        <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-3 px-5 md:px-9" style={{ paddingBottom: "calc(1.25rem + env(safe-area-inset-bottom))" }}>
          {escena.luces.length > 0 ? (
            <button type="button" onClick={() => luces.todas(!luces.algunaPrendida)} className={`${estilos.boton} ${estilos.vidrio} flex h-12 items-center gap-2.5 rounded-full px-5 font-semibold`}>
              {luces.algunaPrendida ? <LightbulbOff size={20} aria-hidden /> : <Lightbulb size={20} aria-hidden />}{luces.algunaPrendida ? "Apagar" : "Encender"}
            </button>
          ) : <span />}
          {pasos}
        </div>
      ) : caja && (
        <div
          key={escena.id}
          className="absolute flex flex-col"
          style={caja.modo === "lado" ? { left: 0, top: 80, bottom: 0, width: caja.columna } : { left: 0, right: 0, top: caja.y + caja.h, bottom: 0 }}
        >
          <div className={`${estilos.sinBarra} min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 md:px-8`}>
          <div className={caja.modo === "lado" ? "flex min-h-full flex-col justify-center gap-6" : "flex flex-col gap-5 lg:flex-row lg:justify-between lg:gap-10"}>
            <div className="flex min-w-0 flex-col gap-5 lg:max-w-3xl">
              <div className={estilos.entra} style={espera(250)}>
                <h2 className={`${estilos.titulo} text-3xl leading-tight font-semibold md:text-4xl`}>{escena.nombre}</h2>
                <p className="mt-2 max-w-lg leading-relaxed text-white/80">{escena.texto}</p>
              </div>
              {escena.luces.length > 0 && <div className={estilos.entra} style={espera(350)}><TableroLuces compacto={caja.modo === "lado"} escena={escena} luces={luces} tocada={luzTocada} onTocar={tocar} onListo={() => setTocada(null)} /></div>}
            </div>
            <div className={`${estilos.entra} flex shrink-0 flex-col gap-5 ${caja.modo === "lado" ? "" : "lg:w-[380px]"}`} style={espera(450)}>
              {familias.length > 0 && <EnLaFoto familias={familias} onFamilia={onFamilia} />}
              {!alPie && pasos}
            </div>
          </div>
          </div>
          {alPie && <div className="shrink-0 px-5 pt-3 md:px-8" style={{ paddingBottom: "calc(1rem + env(safe-area-inset-bottom))" }}>{pasos}</div>}
        </div>
      )}
    </div>
  )
}

function EnLaFoto({ familias, onFamilia }: { familias: Familia[]; onFamilia: (id: string) => void }) {
  return (
    <section aria-label="En esta foto">
      <h3 className="mb-2 text-sm text-white/70">En esta foto</h3>
      <ul className="grid grid-cols-2 gap-2">
        {familias.map((f) => (
          <li key={f.id}>
            <button type="button" onClick={() => onFamilia(f.id)} className={`${estilos.boton} ${estilos.vidrio} flex h-full w-full items-center gap-2.5 rounded-2xl p-1.5 pr-3 text-left text-sm leading-tight font-medium`}>
              <span className="h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-white p-1">
                {/* eslint-disable-next-line @next/next/no-img-element -- el host es R2, fuera de los dominios de next/image */}
                {f.fotos[0] && <img src={f.fotos[0].src} alt="" className="h-full w-full object-contain" />}
              </span>
              {f.nombre}
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
