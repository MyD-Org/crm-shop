"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"
import { SlidersHorizontal } from "lucide-react"
import { Button, Chip, Dialog, Field, Input } from "@myd-org/ui"
import {
  alternar,
  cuantosFiltros,
  GRUPOS,
  importe,
  opcionesVisibles,
  rotuloOpcion,
  SIN_FILTROS,
  tituloGrupo,
  type FacetasCatalogo,
  type FiltrosCatalogo as Filtros,
  type Grupo,
  type OpcionFiltro,
} from "@/lib/mostrador/catalogo"

const numero = (n: number) => n.toLocaleString("es-AR")
const enPesos = (n: number | null) => (n === null ? "" : numero(n))

/** Cuántas opciones se ven de un grupo largo antes de «Ver todas»: las que tienen más productos. */
const A_LA_VISTA = 12
const ESPERA_MS = 600

type Precio = Pick<Filtros, "desde" | "hasta">

interface FiltroPrecioProps {
  filtros: Filtros
  /** Lo escrito que todavía no se aplicó. */
  onEscribir: (p: Precio) => void
  onAplicar: () => void
}

/** Precio de lista con IVA. Se aplica solo al dejar de escribir. */
function FiltroPrecio({ filtros: f, onEscribir, onAplicar }: FiltroPrecioProps) {
  const [desde, setDesde] = useState(enPesos(f.desde))
  const [hasta, setHasta] = useState(enPesos(f.hasta))
  const vigente = `${f.desde}-${f.hasta}`
  const [visto, setVisto] = useState(vigente)
  // Al cumplirse la espera, los filtros pueden ser otros.
  const aplicar = useRef(onAplicar)
  useEffect(() => { aplicar.current = onAplicar })
  // «Quitar filtros» lo borra desde afuera.
  if (visto !== vigente) {
    setVisto(vigente)
    if (importe(desde) !== f.desde) setDesde(enPesos(f.desde))
    if (importe(hasta) !== f.hasta) setHasta(enPesos(f.hasta))
  }
  useEffect(() => {
    if (importe(desde) === f.desde && importe(hasta) === f.hasta) return
    onEscribir({ desde: importe(desde), hasta: importe(hasta) })
    const t = setTimeout(() => aplicar.current(), ESPERA_MS)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sólo al escribir
  }, [desde, hasta])
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 text-sm font-semibold">Precio de lista</legend>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Desde"><Input value={desde} onChange={(e) => setDesde(e.target.value)} inputMode="numeric" autoComplete="off" placeholder="$" className="h-11 text-base" /></Field>
        <Field label="Hasta"><Input value={hasta} onChange={(e) => setHasta(e.target.value)} inputMode="numeric" autoComplete="off" placeholder="$" className="h-11 text-base" /></Field>
      </div>
    </fieldset>
  )
}

interface FiltrosCatalogoProps {
  filtros: Filtros
  facetas: FacetasCatalogo
  total: number
  onCambio: (f: Filtros) => void
}

/** Los más pedidos a la vista; el resto, en una hoja que muestra cuántos quedan. */
export function FiltrosCatalogo({ filtros: f, facetas, total, onCambio: enviar }: FiltrosCatalogoProps) {
  const [abierto, setAbierto] = useState(false)
  const [completos, setCompletos] = useState<Grupo[]>([])
  const n = cuantosFiltros(f)

  // Un precio recién escrito viaja con lo próximo que se toque, aunque sea cerrar la hoja.
  const [escrito, setEscrito] = useState<Precio | null>(null)
  function onCambio(siguiente: Filtros) {
    setEscrito(null)
    enviar({ ...siguiente, ...escrito })
  }
  const aplicarPrecio = () => { if (escrito) onCambio(f) }
  function abrir(si: boolean) {
    if (!si) aplicarPrecio()
    setAbierto(si)
  }

  const chip = (clave: string, rotulo: string, cuantos: number, elegido: boolean, siguiente: Filtros) => ({
    elegido,
    chip: (
      <Chip key={clave} variant="toggle" selected={elegido} aria-pressed={elegido} onClick={() => onCambio(siguiente)} className="h-11 shrink-0 whitespace-nowrap">
        {rotulo} <span className="ml-1 tabular-nums opacity-70">{numero(cuantos)}</span>
      </Chip>
    ),
  })
  const generales = [
    ...(facetas.conStock > 0 || f.conStock ? [chip("stock", "Con stock", facetas.conStock, f.conStock, { ...f, conStock: !f.conStock })] : []),
    ...(facetas.exterior > 0 || f.exterior ? [chip("exterior", "Para exterior", facetas.exterior, f.exterior, { ...f, exterior: !f.exterior })] : []),
  ]
  const visibles = (g: Grupo) => opcionesVisibles(g, facetas.grupos[g], f.grupos[g], total)
  const chips = (g: Grupo, opciones: OpcionFiltro[]) =>
    opciones.map((o) => chip(`${g}-${o.valor}`, rotuloOpcion(g, o.valor), o.n, f.grupos[g].includes(o.valor), alternar(f, g, o.valor)))

  // Lo elegido, primero: en el celular la tira se desliza y no debe quedar escondido.
  const conPrecio = [f.desde !== null && `Desde $ ${numero(f.desde)}`, f.hasta !== null && `Hasta $ ${numero(f.hasta)}`].filter(Boolean).join(" · ")
  const tira = [
    ...(conPrecio ? [{
      elegido: true,
      chip: <Chip key="precio" variant="toggle" selected aria-pressed onClick={() => onCambio({ ...f, desde: null, hasta: null })} className="h-11 shrink-0 whitespace-nowrap">{conPrecio}</Chip>,
    }] : []),
    ...generales,
    ...chips("montaje", visibles("montaje")),
    ...chips("caracteristica", visibles("caracteristica")),
    ...GRUPOS.filter((g) => g !== "montaje" && g !== "caracteristica").flatMap((g) => chips(g, visibles(g).filter((o) => f.grupos[g].includes(o.valor)))),
  ].sort((a, b) => Number(b.elegido) - Number(a.elegido))

  function grupo(g: Grupo): ReactNode {
    const todas = visibles(g)
    if (todas.length === 0) return null
    const entero = completos.includes(g) || todas.length <= A_LA_VISTA + 2
    const minimo = entero ? 0 : [...todas].sort((a, b) => b.n - a.n)[A_LA_VISTA - 1].n
    const recorte = entero ? todas : todas.filter((o) => o.n > minimo || f.grupos[g].includes(o.valor))
    // Con muchos empatados en el mínimo, se completan en orden hasta el tope.
    const faltan = entero ? [] : todas.filter((o) => o.n === minimo && !recorte.includes(o)).slice(0, Math.max(0, A_LA_VISTA - recorte.length))
    const opciones = todas.filter((o) => recorte.includes(o) || faltan.includes(o))
    return (
      <fieldset key={g} className="min-w-0">
        <legend className="mb-2 text-sm font-semibold">{tituloGrupo(g)}</legend>
        <div className="flex flex-wrap gap-2">
          {chips(g, opciones).map((c) => c.chip)}
          {!entero && <Button variant="ghost" className="h-11" onClick={() => setCompletos([...completos, g])}>Ver las {todas.length}</Button>}
        </div>
      </fieldset>
    )
  }

  return (
    <>
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <Button variant="secondary" className="h-11 shrink-0" onClick={() => abrir(true)}>
          <SlidersHorizontal size={18} aria-hidden /> Filtros{n > 0 && ` (${n})`}
        </Button>
        {tira.map((c) => c.chip)}
      </div>
      <Dialog
        open={abierto}
        onOpenChange={abrir}
        title="Filtros"
        placement="sheet"
        footer={
          <div className="flex w-full gap-2">
            <Button variant="ghost" className="h-12" disabled={n === 0} onClick={() => { setEscrito(null); enviar({ ...SIN_FILTROS, q: f.q, categoria: f.categoria, orden: f.orden }) }}>Quitar filtros</Button>
            <Button className="h-12 flex-1" onClick={() => abrir(false)}>{total === 1 ? "Ver 1 producto" : `Ver ${numero(total)} productos`}</Button>
          </div>
        }
      >
        <div className="flex flex-col gap-5">
          {generales.length > 0 && <div className="flex flex-wrap gap-2">{generales.map((c) => c.chip)}</div>}
          {grupo("caracteristica")}
          <FiltroPrecio filtros={f} onEscribir={setEscrito} onAplicar={aplicarPrecio} />
          {GRUPOS.filter((g) => g !== "caracteristica").map(grupo)}
        </div>
      </Dialog>
    </>
  )
}
