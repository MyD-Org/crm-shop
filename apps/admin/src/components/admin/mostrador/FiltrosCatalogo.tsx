"use client"

import { useState } from "react"
import { SlidersHorizontal } from "lucide-react"
import { Button, Chip, Dialog } from "@myd-org/ui"
import {
  alternar,
  cuantosFiltros,
  GRUPOS,
  opcionesVisibles,
  rotuloOpcion,
  SIN_FILTROS,
  tituloGrupo,
  type FacetasCatalogo,
  type FiltrosCatalogo as Filtros,
} from "@/lib/mostrador/catalogo"

const numero = (n: number) => n.toLocaleString("es-AR")

interface FiltrosCatalogoProps {
  filtros: Filtros
  facetas: FacetasCatalogo
  total: number
  onCambio: (f: Filtros) => void
}

/** Los más pedidos a la vista; el resto, en una hoja que muestra cuántos quedan. */
export function FiltrosCatalogo({ filtros: f, facetas, total, onCambio }: FiltrosCatalogoProps) {
  const [abierto, setAbierto] = useState(false)
  const n = cuantosFiltros(f)
  const colocacion = opcionesVisibles(facetas.grupos.montaje, f.grupos.montaje)

  const chip = (clave: string, rotulo: string, cuantos: number, elegido: boolean, siguiente: Filtros) => (
    <Chip key={clave} variant="toggle" selected={elegido} aria-pressed={elegido} onClick={() => onCambio(siguiente)} className="h-11 shrink-0 whitespace-nowrap">
      {rotulo} <span className="ml-1 tabular-nums opacity-70">{numero(cuantos)}</span>
    </Chip>
  )
  const conStock = (facetas.conStock > 0 || f.conStock) && chip("stock", "Con stock", facetas.conStock, f.conStock, { ...f, conStock: !f.conStock })
  const exterior = (facetas.exterior > 0 || f.exterior) && chip("exterior", "Para exterior", facetas.exterior, f.exterior, { ...f, exterior: !f.exterior })
  const opciones = (g: (typeof GRUPOS)[number]) =>
    opcionesVisibles(facetas.grupos[g], f.grupos[g]).map((o) => chip(`${g}-${o.valor}`, rotuloOpcion(g, o.valor), o.n, f.grupos[g].includes(o.valor), alternar(f, g, o.valor)))

  return (
    <>
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <Button variant="secondary" className="h-11 shrink-0" onClick={() => setAbierto(true)}>
          <SlidersHorizontal size={18} aria-hidden /> Filtros{n > 0 && ` (${n})`}
        </Button>
        {conStock}
        {exterior}
        {colocacion.length > 0 && opciones("montaje")}
      </div>
      <Dialog
        open={abierto}
        onOpenChange={setAbierto}
        title="Filtros"
        placement="sheet"
        footer={
          <div className="flex w-full gap-2">
            <Button variant="ghost" className="h-12" disabled={n === 0} onClick={() => onCambio({ ...SIN_FILTROS, q: f.q, categoria: f.categoria })}>Quitar filtros</Button>
            <Button className="h-12 flex-1" onClick={() => setAbierto(false)}>{total === 1 ? "Ver 1 producto" : `Ver ${numero(total)} productos`}</Button>
          </div>
        }
      >
        <div className="flex flex-col gap-5">
          {(conStock || exterior) && <div className="flex flex-wrap gap-2">{conStock}{exterior}</div>}
          {GRUPOS.map((g) => {
            const hay = opciones(g)
            return hay.length > 0 && (
              <fieldset key={g} className="min-w-0">
                <legend className="mb-2 text-sm font-semibold">{tituloGrupo(g)}</legend>
                <div className="flex flex-wrap gap-2">{hay}</div>
              </fieldset>
            )
          })}
        </div>
      </Dialog>
    </>
  )
}
