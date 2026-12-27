"use client"

import { useEffect, useState } from "react"
import { ArrowRight } from "lucide-react"
import type { ResumenLinea } from "@/lib/mostrador/lineas"
import { leerLineas } from "../api"

// Al volver al inicio se ven en el acto.
const recordadas = new Map<string, ResumenLinea[]>()

/** Las líneas que tienen catálogo propio. Sin ninguna, o si no se pudieron leer, no ocupa lugar. */
export function FranjaLineas({ sucursal, onLinea }: { sucursal: string; onLinea: (slug: string) => void }) {
  const [lineas, setLineas] = useState(() => recordadas.get(sucursal) ?? [])
  useEffect(() => {
    const corte = new AbortController()
    leerLineas(sucursal, corte.signal).then((r) => {
      if (!r.ok) return
      recordadas.set(sucursal, r.valor.lineas)
      setLineas(r.valor.lineas)
    }, () => {})
    return () => corte.abort()
  }, [sucursal])
  if (lineas.length === 0) return null

  return (
    <section aria-label="Catálogos por línea" className="mb-4">
      <ul className="grid gap-3 sm:grid-cols-2">
        {lineas.map((l) => (
          <li key={l.slug}>
            <button type="button" onClick={() => onLinea(l.slug)} className="group relative block h-32 w-full overflow-hidden rounded-xl bg-black text-left text-white md:h-44">
              {/* eslint-disable-next-line @next/next/no-img-element -- el host es R2, fuera de los dominios de next/image */}
              <img src={l.foto.src} alt="" className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 group-hover:scale-105" style={{ objectPosition: `${l.foco[0] * 100}% ${l.foco[1] * 100}%` }} />
              <span className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />
              <span className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-4">
                <span className="flex min-w-0 flex-col">
                  <span className="text-xl font-semibold">{l.nombre}</span>
                  <span className="truncate text-sm text-white/80">{l.titulo}</span>
                </span>
                <ArrowRight size={20} aria-hidden className="mb-0.5 shrink-0" />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
