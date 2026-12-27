"use client"

import { useEffect, useState } from "react"
import { Button } from "@myd-org/ui"
import { textoAlegra, type Asociacion } from "@/lib/mostrador/codigos"
import { leerAsociacion } from "./api"

const fecha = (iso: string) =>
  new Date(iso).toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "2-digit", month: "2-digit" })

/** Arriba de la ficha que abrió un código: permite corregirlo si el producto no es ése. */
export function CodigoEscaneado({ codigo, sucursal, onCambiar }: { codigo: string; sucursal: string; onCambiar: () => void }) {
  const [asociacion, setAsociacion] = useState<Asociacion | null>(null)

  useEffect(() => {
    const corte = new AbortController()
    leerAsociacion(codigo, sucursal, corte.signal).then((r) => r.ok && setAsociacion(r.valor.asociacion), () => {})
    return () => corte.abort()
  }, [codigo, sucursal])

  return (
    <div className="rounded-xl py-1.5 pr-1.5 pl-3 text-sm" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0">Código <b className="font-mono break-all">{codigo}</b></p>
        <Button variant="ghost" onClick={onCambiar} aria-label="El código no es de este producto: corregir" className="h-11 shrink-0">Corregir</Button>
      </div>
      {asociacion && (
        <p className="pr-2 pb-1.5" style={{ color: "var(--ink-soft)" }}>
          {asociacion.por ? `Lo asoció ${asociacion.por}` : "Se asoció"} el {fecha(asociacion.al)}. {textoAlegra(asociacion.alegra)}
        </p>
      )}
    </div>
  )
}
