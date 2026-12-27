"use client"

import { useEffect, useState } from "react"
import { ChevronRight, Package } from "lucide-react"
import { Skeleton } from "@myd-org/ui"
import { SIN_CATEGORIA, SIN_FILTROS, type FiltrosCatalogo, type InicioCatalogo as Inicio } from "@/lib/mostrador/catalogo"
import { leerInicio, type Respuesta } from "./api"
import { AvisoFalla } from "./AvisoFalla"

const SUAVE = { color: "var(--ink-soft)" }
const numero = (n: number) => n.toLocaleString("es-AR")

// Las categorías cambian poco: al volver al inicio se ven en el acto y se actualizan por detrás.
const recordado = new Map<string, Inicio>()
// La principal que se estaba mirando sigue elegida al volver.
const elegida = new Map<string, string>()

interface InicioCatalogoProps {
  sucursal: string
  onElegir: (f: FiltrosCatalogo) => void
}

/** Antes de escribir nada: las categorías de la tienda, de a una principal, para llegar en dos toques. */
export function InicioCatalogo({ sucursal, onElegir }: InicioCatalogoProps) {
  const [r, setR] = useState<Respuesta<Inicio> | null>(() => {
    const previo = recordado.get(sucursal)
    return previo ? { ok: true, valor: previo } : null
  })
  const [intento, setIntento] = useState(0)
  const [principal, setPrincipal] = useState(() => elegida.get(sucursal))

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
      <div aria-busy="true" className="grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-4">
        {Array.from({ length: 16 }, (_, i) => <Skeleton key={i} className="h-14 rounded-xl" />)}
      </div>
    )
  }
  if (!r.ok) return <AvisoFalla motivo={r.motivo} noExiste="El Mostrador no está habilitado en esta sucursal." onReintentar={() => { setR(null); setIntento((n) => n + 1) }} />

  const { principales, sinCategoria } = r.valor
  const ver = (id: string) => onElegir({ ...SIN_FILTROS, categoria: id })
  // Las que tienen algo adentro se abren acá; las demás van directo a sus productos.
  const conHijas = principales.filter((c) => c.hijas.length > 0)
  const abierta = conHijas.find((c) => c.id === principal) ?? conHijas[0]

  function elegir(id: string) {
    elegida.set(sucursal, id)
    setPrincipal(id)
  }

  return (
    <div className="grid items-start gap-4 md:grid-cols-[13rem_minmax(0,1fr)]">
      <nav aria-label="Categorías principales" className="flex flex-wrap gap-2 md:flex-col md:gap-1">
        {principales.map((c) => {
          const activa = c.id === abierta?.id
          const abre = c.hijas.length > 0
          return (
            <button
              key={c.id}
              type="button"
              aria-expanded={abre ? activa : undefined}
              onClick={() => (abre ? elegir(c.id) : ver(c.id))}
              className="flex min-h-11 items-center justify-between gap-2 rounded-xl px-3 text-left text-sm font-medium md:min-h-12"
              style={activa ? { background: "var(--blue)", color: "#fff" } : { background: "var(--card)", border: "1px solid var(--border)" }}
            >
              {c.nombre}
              <span className="hidden tabular-nums opacity-70 md:inline">{numero(c.n)}</span>
            </button>
          )
        })}
        {sinCategoria > 0 && (
          <button
            type="button"
            onClick={() => ver(SIN_CATEGORIA)}
            className="flex min-h-11 items-center justify-between gap-2 rounded-xl px-3 text-left text-sm font-medium md:min-h-12"
            style={{ border: "1px dashed var(--border)", ...SUAVE }}
          >
            Sin categoría
            <span className="hidden tabular-nums md:inline">{numero(sinCategoria)}</span>
          </button>
        )}
      </nav>

      {abierta && (
        <section aria-label={abierta.nombre} className="flex min-w-0 flex-col gap-2">
          <button
            type="button"
            onClick={() => ver(abierta.id)}
            className="flex min-h-12 items-center justify-between gap-2 rounded-xl px-3 text-left text-sm font-medium"
            style={{ background: "var(--blue-soft)", color: "var(--blue)" }}
          >
            Ver todo en {abierta.nombre}
            <span className="flex items-center gap-1 tabular-nums">{numero(abierta.n)} <ChevronRight size={16} aria-hidden /></span>
          </button>
          <ul className="grid grid-cols-2 gap-2 lg:grid-cols-3">
            {abierta.hijas.map((h) => (
              <li key={h.id}>
                <button type="button" onClick={() => ver(h.id)} className="flex h-full min-h-14 w-full items-center gap-2 overflow-hidden rounded-xl p-1.5 text-left md:gap-3" style={{ background: "var(--card)", border: "1px solid var(--border)" }}>
                  <span className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white md:h-16 md:w-16" style={{ color: "var(--ink-faint)" }}>
                    {h.fotoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element -- el host es R2, fuera de los dominios de next/image
                      <img src={h.fotoUrl} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-contain p-0.5" />
                    ) : <Package size={22} strokeWidth={1.4} aria-hidden />}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-sm font-medium leading-tight break-words hyphens-auto">{h.nombre}</span>
                    <span className="hidden text-sm tabular-nums md:inline" style={SUAVE}>{numero(h.n)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
