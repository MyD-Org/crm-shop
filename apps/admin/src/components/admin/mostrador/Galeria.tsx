"use client"

import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { ChevronLeft, ChevronRight, Maximize2, Play, X } from "lucide-react"
import type { FotoProducto } from "@/lib/mostrador/dto"

interface GaleriaProps {
  fotos: FotoProducto[]
  /** Ids de YouTube: van después de las fotos. */
  videos: string[]
  nombre: string
}

const BORDE = { border: "1px solid var(--border)" }
const FLECHA = "absolute top-1/2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full sm:flex disabled:hidden"
const SOBRE_FOTO = { background: "var(--card)", color: "var(--ink)", border: "1px solid var(--border)" }
const miniaturaVideo = (id: string) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`

interface PistaProps extends GaleriaProps {
  indice: number
  onIndice: (i: number) => void
  /** En la ficha, tocar una foto la abre a pantalla completa. */
  onAmpliar?: () => void
}

/** Las fotos y los videos, uno al lado del otro: con el dedo, con las flechas o con el teclado. */
function Pista({ fotos, videos, nombre, indice, onIndice, onAmpliar }: PistaProps) {
  const pista = useRef<HTMLDivElement>(null)
  const [reproduciendo, setReproduciendo] = useState<string | null>(null)
  const total = fotos.length + videos.length

  // Entra directo en la que corresponde. Después el índice sigue al desplazamiento, y no al revés.
  useLayoutEffect(() => {
    const el = pista.current
    if (el) el.scrollLeft = indice * el.clientWidth
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sólo al montar
  }, [])

  function alDesplazar() {
    const el = pista.current!
    const i = Math.min(total - 1, Math.max(0, Math.round(el.scrollLeft / el.clientWidth)))
    if (i === indice) return
    onIndice(i)
    setReproduciendo(null)
  }
  function ir(i: number) {
    const el = pista.current!
    const quieto = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    el.scrollTo({ left: i * el.clientWidth, behavior: quieto ? "auto" : "smooth" })
  }

  return (
    <div className="relative h-full w-full">
      <div
        ref={pista}
        onScroll={alDesplazar}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight" && indice < total - 1) { e.preventDefault(); ir(indice + 1) }
          if (e.key === "ArrowLeft" && indice > 0) { e.preventDefault(); ir(indice - 1) }
        }}
        role="group"
        aria-roledescription="carrusel"
        aria-label={`Fotos de ${nombre}`}
        className="flex h-full w-full snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {fotos.map((f, i) => {
          // eslint-disable-next-line @next/next/no-img-element -- el host es R2, fuera de los dominios de next/image
          const img = <img src={onAmpliar ? f.media : f.grande} alt={`${nombre}, foto ${i + 1}`} loading={i === indice ? "eager" : "lazy"} className="h-full w-full object-contain" />
          const caja = "h-full w-full shrink-0 snap-center snap-always p-2"
          return onAmpliar
            ? <button key={f.chica} type="button" tabIndex={i === indice ? 0 : -1} aria-label={`Ver la foto ${i + 1} en pantalla completa`} onClick={onAmpliar} className={caja}>{img}</button>
            : <div key={f.chica} className={caja}>{img}</div>
        })}
        {videos.map((id, i) => (
          <div key={id} className="relative h-full w-full shrink-0 snap-center snap-always bg-black">
            {reproduciendo === id ? (
              <iframe
                src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&playsinline=1`}
                title={`Video ${i + 1} de ${nombre}`}
                allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
                className="h-full w-full border-0"
              />
            ) : (
              <button type="button" tabIndex={fotos.length + i === indice ? 0 : -1} aria-label={`Reproducir el video ${i + 1}`} onClick={() => setReproduciendo(id)} className="h-full w-full">
                {/* eslint-disable-next-line @next/next/no-img-element -- miniatura de YouTube */}
                <img src={miniaturaVideo(id)} alt="" loading="lazy" className="h-full w-full object-contain" />
                <span className="absolute left-1/2 top-1/2 flex h-16 w-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full" style={SOBRE_FOTO}>
                  <Play size={28} aria-hidden className="translate-x-0.5" />
                </span>
              </button>
            )}
          </div>
        ))}
      </div>
      {total > 1 && (
        <>
          <button type="button" aria-label="Foto anterior" disabled={indice === 0} onClick={() => ir(indice - 1)} className={`${FLECHA} left-2`} style={SOBRE_FOTO}><ChevronLeft size={20} aria-hidden /></button>
          <button type="button" aria-label="Foto siguiente" disabled={indice === total - 1} onClick={() => ir(indice + 1)} className={`${FLECHA} right-2`} style={SOBRE_FOTO}><ChevronRight size={20} aria-hidden /></button>
          <span role="status" className="pointer-events-none absolute bottom-2 left-2 rounded-lg px-2 py-1 text-sm font-medium tabular-nums" style={SOBRE_FOTO}>
            <span className="sr-only">Foto </span>{indice + 1} / {total}
          </span>
        </>
      )}
    </div>
  )
}

/** Sólo las fotos, a pantalla completa: para dar vuelta el teléfono y mostrárselas al cliente. */
function Visor({ onCerrar, ...pista }: PistaProps & { onCerrar: () => void }) {
  const dialogo = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = dialogo.current
    d?.showModal()
    return () => d?.close()
  }, [])
  return (
    <dialog
      ref={dialogo}
      aria-label={pista.nombre}
      onCancel={(e) => { e.preventDefault(); onCerrar() }}
      className="m-0 h-dvh max-h-none w-screen max-w-none bg-white p-0"
    >
      <Pista {...pista} />
      <button type="button" aria-label="Cerrar" onClick={onCerrar} className="absolute right-3 top-3 flex h-11 w-11 items-center justify-center rounded-full" style={SOBRE_FOTO}>
        <X size={22} aria-hidden />
      </button>
    </dialog>
  )
}

export function Galeria({ fotos, videos, nombre }: GaleriaProps) {
  const [indice, setIndice] = useState(0)
  const [ampliada, setAmpliada] = useState(false)

  // «Atrás» en el celular cierra la foto, no la ficha.
  useEffect(() => {
    if (!ampliada) return
    const cerrar = () => setAmpliada(false)
    window.addEventListener("popstate", cerrar)
    return () => window.removeEventListener("popstate", cerrar)
  }, [ampliada])

  if (fotos.length + videos.length === 0) return null
  const ampliar = () => {
    window.history.pushState(null, "", window.location.href)
    setAmpliada(true)
  }
  const pista = { fotos, videos, nombre, indice, onIndice: setIndice }
  return (
    <div className="relative h-80 w-full shrink-0 overflow-hidden rounded-xl bg-white sm:h-72 sm:w-1/2" style={BORDE}>
      {/* Al cerrar la pantalla completa queda en la última que se vio. */}
      <Pista key={String(ampliada)} {...pista} onAmpliar={ampliar} />
      <button type="button" aria-label="Ver en pantalla completa" onClick={ampliar} className="absolute bottom-2 right-2 flex h-11 w-11 items-center justify-center rounded-lg" style={SOBRE_FOTO}>
        <Maximize2 size={18} aria-hidden />
      </button>
      {ampliada && <Visor {...pista} onCerrar={() => window.history.back()} />}
    </div>
  )
}
