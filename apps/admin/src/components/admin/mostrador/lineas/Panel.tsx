"use client"

import { useEffect, useRef, type ReactNode } from "react"
import { X } from "lucide-react"
import estilos from "./linea.module.css"

interface PanelProps {
  titulo: string
  onCerrar: () => void
  children: ReactNode
  /** Queda fijo al pie. */
  pie?: ReactNode
}

/** Hoja al costado en la tablet, desde abajo en el celular. Lo de atrás queda quieto. */
export function Panel({ titulo, onCerrar, children, pie }: PanelProps) {
  const caja = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const antes = document.activeElement
    caja.current?.focus({ preventScroll: true })
    return () => { if (antes instanceof HTMLElement && antes.isConnected) antes.focus({ preventScroll: true }) }
  }, [])
  return (
    <div className="absolute inset-0 z-40">
      <button type="button" tabIndex={-1} aria-hidden onClick={onCerrar} className={`${estilos.velo} absolute inset-0 bg-black/55`} />
      <div
        ref={caja}
        tabIndex={-1}
        role="dialog"
        aria-modal
        aria-label={titulo}
        className={`${estilos.claro} ${estilos.panel} absolute inset-x-0 bottom-0 flex max-h-[92%] flex-col rounded-t-3xl outline-none! md:inset-y-0 md:right-0 md:left-auto md:max-h-none md:w-[480px] md:rounded-none`}
      >
        <button type="button" aria-label="Cerrar" onClick={onCerrar} className={`${estilos.boton} absolute top-3 right-3 z-10 flex h-12 w-12 items-center justify-center rounded-full bg-white/90 shadow-md`}>
          <X size={20} aria-hidden />
        </button>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-t-3xl md:rounded-none">{children}</div>
        {pie && <div className="border-t px-6 py-4" style={{ borderColor: "var(--border)", paddingBottom: "calc(1rem + env(safe-area-inset-bottom))" }}>{pie}</div>}
      </div>
    </div>
  )
}
