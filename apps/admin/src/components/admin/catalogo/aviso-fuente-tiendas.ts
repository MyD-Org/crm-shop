import type { ResumenFuente } from "@/lib/precios-fuente-tiendas"
import { TEXTOS } from "./precios-online-textos"

// Texto del aviso "Los precios de <tienda> salen de Alegra <cuenta>" (precios-desde-listas-alegra,
// E6), sin pintar: lo usa AvisoFuenteTiendas.

export type ContextoAviso = "calculo" | "campanias" | "medios"

const T = TEXTOS.fuenteTiendas

/** Lo que dice el aviso. null = no hay nada que avisar (todas las tiendas en el cálculo). */
export function lineasAviso(r: ResumenFuente | null, contexto: ContextoAviso): { avisos: string[]; extra: string | null; bloqueado: boolean } | null {
  if (!r || r.avisos.length === 0) return null
  const bloqueado = contexto === "calculo" && r.calculoBloqueado
  const extra =
    contexto === "campanias" ? T.campanias : contexto === "medios" ? T.medios : bloqueado ? null : T.soloCalculo(r.tiendasCalculo)
  return { avisos: r.avisos, extra, bloqueado }
}

