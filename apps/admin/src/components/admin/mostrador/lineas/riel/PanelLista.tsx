"use client"

import { precio } from "@/lib/mostrador/rotulos"
import { MAX_W } from "@/lib/mostrador/riel"
import type { Renglon } from "./armado"

interface PanelListaProps {
  renglones: Renglon[]
  w: number
  fuente: number | null
}

export function PanelLista({ renglones, w, fuente }: PanelListaProps) {
  const uso = Math.min(1, w / (fuente ?? MAX_W))
  return (
    <div className="flex flex-col gap-6">
      {w > 0 && (
        <div>
          <p className="flex justify-between text-sm"><span className="text-white/65">Consumo</span><span className="tabular-nums">{w} W de {fuente ?? MAX_W} W</span></p>
          <div aria-hidden className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/15"><div className="h-full rounded-full bg-[#ffe2b8] transition-[width] duration-500" style={{ width: `${uso * 100}%` }} /></div>
        </div>
      )}
      <Parte titulo="Luces" renglones={renglones.filter((r) => r.luz)} />
      <Parte titulo="Riel y fuente" renglones={renglones.filter((r) => !r.luz)} />
    </div>
  )
}

function Parte({ titulo, renglones }: { titulo: string; renglones: Renglon[] }) {
  if (renglones.length === 0) return null
  return (
    <section aria-label={titulo}>
      <h3 className="mb-1 text-sm font-medium text-white/65">{titulo}</h3>
      <ul className="divide-y divide-white/10">
        {renglones.map((r) => (
          <li key={r.clave} className="flex items-baseline gap-3 py-2.5">
            <span className="w-7 shrink-0 font-semibold tabular-nums">{r.cantidad}</span>
            <span className="min-w-0 flex-1 leading-snug">{r.nombre}{!r.producto && <span className="block text-sm text-[#ffb4a8]">No está en el catálogo. Consultar.</span>}</span>
            {r.producto && <span className="shrink-0 tabular-nums">{precio(r.producto.precios.lista === null ? null : r.producto.precios.lista * r.cantidad)}</span>}
          </li>
        ))}
      </ul>
    </section>
  )
}
