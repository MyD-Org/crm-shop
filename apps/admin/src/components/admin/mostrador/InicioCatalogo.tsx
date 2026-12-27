"use client"

import { useEffect, useState } from "react"
import { ChevronRight, Package } from "lucide-react"
import { Button, Skeleton } from "@myd-org/ui"
import { accesosPorUso, SIN_FILTROS, type FiltrosCatalogo, type InicioCatalogo as Inicio } from "@/lib/mostrador/catalogo"
import { leerInicio, type Respuesta } from "./api"
import { AvisoFalla } from "./AvisoFalla"

const SUAVE = { color: "var(--ink-soft)" }

// Las categorías cambian poco: al volver al inicio se ven en el acto y se actualizan por detrás.
const recordado = new Map<string, Inicio>()

interface InicioCatalogoProps {
  sucursal: string
  onElegir: (f: FiltrosCatalogo) => void
}

/** Antes de escribir nada: el catálogo por cómo lo pide el cliente y por categoría, con fotos. */
export function InicioCatalogo({ sucursal, onElegir }: InicioCatalogoProps) {
  const [r, setR] = useState<Respuesta<Inicio> | null>(() => {
    const previo = recordado.get(sucursal)
    return previo ? { ok: true, valor: previo } : null
  })
  const [intento, setIntento] = useState(0)

  useEffect(() => {
    const corte = new AbortController()
    leerInicio(sucursal, corte.signal).then((x) => {
      if (x.ok) recordado.set(sucursal, x.valor)
      // Si falla la actualización, queda lo que ya se veía.
      setR((antes) => (x.ok || !antes?.ok ? x : antes))
    }, () => {})
    return () => corte.abort()
  }, [sucursal, intento])

  if (!r) {
    return (
      <div aria-busy="true" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {Array.from({ length: 10 }, (_, i) => <Skeleton key={i} className="aspect-square rounded-xl" />)}
      </div>
    )
  }
  if (!r.ok) return <AvisoFalla motivo={r.motivo} noExiste="El Mostrador no está habilitado en esta sucursal." onReintentar={() => { setR(null); setIntento((n) => n + 1) }} />

  const usos = accesosPorUso(r.valor)
  // Primero lo que más se elige mirando: la categoría a la que llevan los accesos.
  const primera = usos[0]?.filtros.categoria
  const principales = [...r.valor.principales].sort((a, b) => Number(b.id === primera) - Number(a.id === primera))
  const categoria = (id: string) => onElegir({ ...SIN_FILTROS, categoria: id })

  return (
    <div className="flex flex-col gap-6">
      {usos.length > 0 && (
        <section aria-label="Lo que busca el cliente" className="flex flex-col gap-2">
          <h2 className="text-base font-semibold">¿Qué busca el cliente?</h2>
          <div className="flex flex-wrap gap-2">
            {usos.map((u) => <Button key={u.rotulo} variant="secondary" className="h-11" onClick={() => onElegir(u.filtros)}>{u.rotulo}</Button>)}
          </div>
        </section>
      )}
      {principales.map((c) => (
        <section key={c.id} aria-label={c.nombre} className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold">{c.nombre}</h2>
            <button type="button" aria-label={`Ver todo ${c.nombre}`} onClick={() => categoria(c.id)} className="flex h-11 items-center gap-1 text-sm font-medium" style={{ color: "var(--blue)" }}>
              Ver todo <ChevronRight size={16} aria-hidden />
            </button>
          </div>
          {c.hijas.length > 0 && (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {c.hijas.map((h) => (
                <li key={h.id}>
                  <button type="button" onClick={() => categoria(h.id)} className="flex h-full w-full flex-col overflow-hidden rounded-xl text-left" style={{ background: "var(--card)", border: "1px solid var(--border)" }}>
                    <span className="relative flex aspect-[4/3] w-full items-center justify-center bg-white" style={{ color: "var(--ink-faint)" }}>
                      {h.fotoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element -- el host es R2, fuera de los dominios de next/image
                        <img src={h.fotoUrl} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-contain p-2" />
                      ) : <Package size={32} strokeWidth={1.4} aria-hidden />}
                    </span>
                    <span className="flex flex-col p-3">
                      <span className="text-sm font-medium leading-snug break-words">{h.nombre}</span>
                      <span className="text-sm tabular-nums" style={SUAVE}>{h.n.toLocaleString("es-AR")}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  )
}
