"use client"

import { useEffect, useState } from "react"
import { Alert } from "@myd-org/ui"
import type { ResumenFuente } from "@/lib/precios-fuente-tiendas"
import { lineasAviso, type ContextoAviso } from "./aviso-fuente-tiendas"
import { TEXTOS } from "./precios-online-textos"
import { api } from "./tipos"

export type { ContextoAviso }
const T = TEXTOS.fuenteTiendas

// Aviso "Los precios de <tienda> salen de Alegra <cuenta>" (precios-desde-listas-alegra, E6). Con
// todas las tiendas en el cálculo (hoy) no muestra nada. Con TODAS en Alegra, en las pantallas del
// cálculo avisa que su edición está bloqueada (el servidor la rechaza igual).

// Una sola lectura por pantalla, compartida por los avisos que se montan a la vez (10 s).
let cache: { at: number; p: Promise<ResumenFuente | null> } | null = null
export function leerResumenFuente(forzar = false): Promise<ResumenFuente | null> {
  if (!forzar && cache && Date.now() - cache.at < 10_000) return cache.p
  const p = api<ResumenFuente>("/api/admin/precios-fuente/tiendas").catch(() => null)
  cache = { at: Date.now(), p }
  return p
}

/**
 * El resumen de la fuente de precios (null mientras carga o si falla: no se avisa nada). Cada vez
 * que `version` cambia (y no es 0) se vuelve a leer sin la caché compartida.
 */
export function useResumenFuente(version = 0): ResumenFuente | null {
  const [r, setR] = useState<ResumenFuente | null>(null)
  useEffect(() => {
    let vivo = true
    void leerResumenFuente(version > 0).then((x) => {
      if (vivo) setR(x)
    })
    return () => {
      vivo = false
    }
  }, [version])
  return r
}

interface Props {
  contexto: ContextoAviso
  /** Si la pantalla ya lo tiene (grilla, vista previa), no se vuelve a pedir. */
  resumen?: ResumenFuente | null
}

export function AvisoFuenteTiendas({ contexto, resumen }: Props) {
  if (resumen !== undefined) return <Aviso contexto={contexto} resumen={resumen} />
  return <AvisoLeido contexto={contexto} />
}

function AvisoLeido({ contexto }: { contexto: ContextoAviso }) {
  return <Aviso contexto={contexto} resumen={useResumenFuente()} />
}

function Aviso({ contexto, resumen }: { contexto: ContextoAviso; resumen: ResumenFuente | null }) {
  const l = lineasAviso(resumen, contexto)
  if (!l) return null
  return (
    <Alert tone={l.bloqueado ? "warning" : "neutral"} title={T.titulo}>
      <ul className="list-disc pl-5">
        {l.avisos.map((a) => (
          <li key={a}>{a}</li>
        ))}
      </ul>
      {l.bloqueado ? <p>{T.bloqueado}</p> : l.extra ? <p>{l.extra}</p> : null}
    </Alert>
  )
}
