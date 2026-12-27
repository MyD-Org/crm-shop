"use client"

import { useEffect, useRef, useState } from "react"
import { useSearchParams } from "next/navigation"
import { Button, Chip, EmptyState, SearchInput, Skeleton } from "@myd-org/ui"
import { cuantosFiltros, escribirFiltros, leerFiltros, MAX_DESDE, SIN_FILTROS, type FiltrosCatalogo as Filtros } from "@/lib/mostrador/catalogo"
import type { ResultadoCatalogo } from "@/lib/mostrador/catalogo-repo"
import { verCatalogo, type Motivo } from "./api"
import { AvisoFalla } from "./AvisoFalla"
import type { ManejoBorrador } from "./borrador"
import { FichaProducto } from "./FichaProducto"
import { FiltrosCatalogo } from "./FiltrosCatalogo"
import { GrillaProductos } from "./GrillaProductos"
import { idFila } from "./ListaProductos"

const ESPERA_MS = 300
const GRILLA = "grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5"

interface PanelCatalogoProps {
  sucursal: string
  manejo: ManejoBorrador
  /** Dirección del catálogo con estos filtros. */
  direccion: (f: Filtros) => string
  onVerPedido: () => void
  onSalir: () => void
}

/** El catálogo con fotos, para recorrerlo con el cliente. Los filtros viven en la dirección. */
export function PanelCatalogo({ sucursal, manejo, direccion, onVerPedido, onSalir }: PanelCatalogoProps) {
  const params = useSearchParams()
  const filtros = leerFiltros(new URLSearchParams(params.toString()))
  const producto = params.get("p")
  const [intento, setIntento] = useState(0)
  const clave = `${escribirFiltros(filtros)}\n${intento}`
  const [resultado, setResultado] = useState<{ clave: string; valor: ResultadoCatalogo } | null>(null)
  const [falla, setFalla] = useState<{ clave: string; motivo: Motivo } | null>(null)
  const [masCargando, setMasCargando] = useState(false)
  const [masFalla, setMasFalla] = useState(false)
  const [texto, setTexto] = useState(filtros.q)
  const [qVisto, setQVisto] = useState(filtros.q)
  const abiertoAca = useRef(false)
  const ultimo = useRef<string | null>(null)
  const raiz = useRef<HTMLDivElement>(null)
  const claveActual = useRef(clave)

  // Atrás o «Quitar todo» cambian la búsqueda sin pasar por el campo.
  if (qVisto !== filtros.q) {
    setQVisto(filtros.q)
    if (texto.trim() !== filtros.q) setTexto(filtros.q)
  }

  const cambiar = (f: Filtros) => window.history.replaceState(null, "", direccion(f))

  useEffect(() => {
    if (texto.trim() === filtros.q) return
    const t = setTimeout(() => cambiar({ ...filtros, q: texto }), ESPERA_MS)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sólo al escribir; los filtros son los de ese momento
  }, [texto])

  useEffect(() => {
    claveActual.current = clave
    const corte = new AbortController()
    verCatalogo(filtros, sucursal, 0, corte.signal).then((r) => {
      setMasFalla(false)
      if (r.ok) setResultado({ clave, valor: r.valor })
      else setFalla({ clave, motivo: r.motivo })
    }, () => {})
    return () => corte.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `clave` reúne los filtros y el intento
  }, [clave, sucursal])

  // Al cerrar la ficha queda en el producto que se abrió.
  useEffect(() => {
    if (producto !== null) {
      if (window.matchMedia("(max-width: 1023px)").matches) raiz.current?.scrollIntoView({ block: "start" })
      return
    }
    const tarjeta = ultimo.current && document.getElementById(idFila(ultimo.current))
    ultimo.current = null
    if (!tarjeta) return
    tarjeta.focus({ preventScroll: true })
    tarjeta.scrollIntoView({ block: "center" })
  }, [producto])

  async function verMas() {
    if (!resultado) return
    setMasCargando(true)
    setMasFalla(false)
    const r = await verCatalogo(filtros, sucursal, resultado.valor.items.length, new AbortController().signal)
    setMasCargando(false)
    if (claveActual.current !== resultado.clave) return // cambió un filtro mientras tanto
    if (!r.ok) return setMasFalla(true)
    const vistos = new Set(resultado.valor.items.map((p) => p.id))
    setResultado({ clave: resultado.clave, valor: { ...r.valor, items: [...resultado.valor.items, ...r.valor.items.filter((p) => !vistos.has(p.id))] } })
  }

  function abrir(id: string) {
    ultimo.current = id
    const destino = `${direccion(filtros)}&${new URLSearchParams({ p: id })}`
    if (producto === null) {
      abiertoAca.current = true
      window.history.pushState(null, "", destino)
    } else window.history.replaceState(null, "", destino)
  }
  function volver() {
    if (abiertoAca.current) window.history.back()
    else cambiar(filtros)
    abiertoAca.current = false
  }

  const cargando = resultado?.clave !== clave && falla?.clave !== clave
  const datos = resultado?.valor
  const aca = datos?.camino.at(-1)
  const conAlgo = cuantosFiltros(filtros) > 0 || filtros.q !== ""

  return (
    <div ref={raiz} className="flex flex-col gap-4">
      <div className={producto ? "hidden flex-col gap-3 lg:flex" : "flex flex-col gap-3"}>
        <nav aria-label="Categoría" className="flex min-h-11 flex-wrap items-center gap-x-1 text-sm">
          <button type="button" onClick={onSalir} className="h-11 font-medium" style={{ color: "var(--blue)" }}>Categorías</button>
          {datos?.camino.slice(0, -1).map((c) => (
            <span key={c.id} className="flex items-center gap-1">
              <span aria-hidden>›</span>
              <button type="button" onClick={() => cambiar({ ...SIN_FILTROS, categoria: c.id })} className="h-11 font-medium" style={{ color: "var(--blue)" }}>{c.nombre}</button>
            </span>
          ))}
          <span aria-hidden>›</span>
          <h2 className="text-base font-semibold">{aca?.nombre ?? (datos ? "Todo el catálogo" : "…")}</h2>
        </nav>
        <form role="search" onSubmit={(e) => { e.preventDefault(); cambiar({ ...filtros, q: texto }) }}>
          <SearchInput
            value={texto}
            onValueChange={setTexto}
            placeholder={aca ? `Buscar en ${aca.nombre}` : "Nombre o código"}
            aria-label="Buscar en el catálogo"
            clearLabel="Borrar la búsqueda"
            autoComplete="off"
            enterKeyHint="search"
            className="h-12 w-full text-base"
          />
        </form>
        {datos && <FiltrosCatalogo filtros={filtros} facetas={datos.facetas} total={datos.total} onCambio={cambiar} />}
        {datos && datos.facetas.categorias.length > 1 && (
          <div role="group" aria-label="Tipos de producto" className="-mx-1 flex gap-2 overflow-x-auto px-1 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {datos.facetas.categorias.map((c) => (
              <Chip key={c.id} variant="toggle" className="h-11 shrink-0 whitespace-nowrap" onClick={() => cambiar({ ...filtros, categoria: c.id })}>
                {c.nombre} <span className="ml-1 tabular-nums opacity-70">{c.n.toLocaleString("es-AR")}</span>
              </Chip>
            ))}
          </div>
        )}
      </div>

      <div className={producto ? "grid items-start gap-4 lg:grid-cols-2" : undefined}>
        <section aria-label="Productos" aria-busy={cargando} className={producto ? "hidden min-w-0 lg:block" : "min-w-0"}>
          <p role="status" className="mb-2 min-h-5 text-sm" style={{ color: "var(--ink-soft)" }}>
            {cargando ? "Buscando…" : datos && datos.total > 0 ? `${datos.total.toLocaleString("es-AR")} ${datos.total === 1 ? "producto" : "productos"}` : ""}
          </p>
          {falla?.clave === clave ? (
            <AvisoFalla motivo={falla.motivo} noExiste="El Mostrador no está habilitado en esta sucursal." onReintentar={() => setIntento((n) => n + 1)} />
          ) : !datos ? (
            <div className={GRILLA}>{Array.from({ length: 10 }, (_, i) => <Skeleton key={i} className="h-72 rounded-xl" />)}</div>
          ) : datos.total === 0 ? (
            !cargando && (
              <EmptyState
                title="No hay productos con esos filtros"
                description="Pruebe quitando alguno."
                action={conAlgo && <Button className="h-11" onClick={() => cambiar({ ...SIN_FILTROS, categoria: filtros.categoria })}>Quitar todo</Button>}
              />
            )
          ) : (
            <div className="flex flex-col gap-4" style={{ opacity: cargando ? 0.5 : 1 }}>
              <GrillaProductos items={datos.items} elegido={producto} onAbrir={abrir} />
              {masFalla && <p role="alert" className="text-sm" style={{ color: "var(--red)" }}>No pudimos cargar más productos. Inténtelo nuevamente.</p>}
              {datos.items.length < Math.min(datos.total, MAX_DESDE) && (
                <Button variant="secondary" className="h-12" loading={masCargando} disabled={cargando} onClick={verMas}>Ver más</Button>
              )}
            </div>
          )}
        </section>
        {producto && (
          <div className="min-w-0 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto">
            <FichaProducto key={`${sucursal}-${producto}`} id={producto} sucursal={sucursal} onVolver={volver} manejo={manejo} onVerPedido={onVerPedido} />
          </div>
        )}
      </div>
    </div>
  )
}
