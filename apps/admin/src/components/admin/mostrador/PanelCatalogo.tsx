"use client"

import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { useSearchParams } from "next/navigation"
import { Button, Chip, EmptyState, SearchInput, Select, Skeleton } from "@myd-org/ui"
import {
  cuantosFiltros, escribirFiltros, leerFiltros, MAX_PRODUCTOS, ORDENES, POR_PAGINA, ROTULO_ORDEN, SIN_FILTROS,
  type FiltrosCatalogo as Filtros, type Orden,
} from "@/lib/mostrador/catalogo"
import type { ResultadoCatalogo } from "@/lib/mostrador/catalogo-repo"
import { seguirCatalogo, verCatalogo, type Motivo } from "./api"
import { AvisoFalla } from "./AvisoFalla"
import type { ManejoBorrador } from "./borrador"
import { contenedorDe } from "./desplazamiento"
import { FichaProducto } from "./FichaProducto"
import { FiltrosCatalogo } from "./FiltrosCatalogo"
import { GrillaProductos } from "./GrillaProductos"
import { idFila } from "./ListaProductos"

const ESPERA_MS = 300
const OPCIONES_ORDEN = ORDENES.map((value) => ({ value, label: ROTULO_ORDEN[value] }))
/** Lo que sigue se pide bastante antes de llegar al final. */
const ANTICIPO_PX = 1500

interface Vista {
  clave: string
  valor: ResultadoCatalogo
  /** Cuántos de `valor.ids` ya se pidieron. */
  pedidos: number
}

// Al volver del pedido el catálogo sigue en el mismo lugar, con lo que ya se había recorrido.
const VIGENCIA_MS = 5 * 60_000
let dejado: { sucursal: string; vista: Vista; producto: string | null; alto: number; al: number } | null = null

const retomar = (sucursal: string, clave: string) =>
  dejado && dejado.sucursal === sucursal && dejado.vista.clave === clave && Date.now() - dejado.al < VIGENCIA_MS ? dejado : null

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
  const [retomado] = useState(() => retomar(sucursal, clave))
  const [resultado, setResultado] = useState<Vista | null>(retomado?.vista ?? null)
  const [falla, setFalla] = useState<{ clave: string; motivo: Motivo } | null>(null)
  const [masFalla, setMasFalla] = useState(false)
  const [texto, setTexto] = useState(filtros.q)
  const [qVisto, setQVisto] = useState(filtros.q)
  const abiertoAca = useRef(false)
  const ultimo = useRef<string | null>(null)
  const raiz = useRef<HTMLDivElement>(null)
  const final = useRef<HTMLDivElement>(null)
  const recienVuelto = useRef(retomado !== null)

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
    if (recienVuelto.current) {
      recienVuelto.current = false
      return
    }
    const corte = new AbortController()
    verCatalogo(filtros, sucursal, corte.signal).then((r) => {
      setMasFalla(false)
      if (r.ok) setResultado({ clave, valor: r.valor, pedidos: POR_PAGINA })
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

  // Se guarda al salir de la sección; con una ficha abierta, el lugar es el de ese producto.
  const paraDejar = useRef<{ vista: Vista | null; producto: string | null }>({ vista: null, producto: null })
  useEffect(() => {
    paraDejar.current = { vista: resultado?.clave === clave ? resultado : null, producto }
  })
  useLayoutEffect(() => {
    const caja = contenedorDe(raiz.current)
    if (retomado) {
      const tarjeta = retomado.producto && document.getElementById(idFila(retomado.producto))
      if (tarjeta) tarjeta.scrollIntoView({ block: "center" })
      else if (caja) caja.scrollTop = retomado.alto
    } else if (caja) caja.scrollTop = 0
    return () => {
      const { vista, producto: abierto } = paraDejar.current
      dejado = vista && { sucursal, vista, producto: abierto, alto: caja?.scrollTop ?? 0, al: Date.now() }
    }
  }, [sucursal, retomado])

  const siguientes = resultado?.clave === clave ? resultado.valor.ids.slice(resultado.pedidos, resultado.pedidos + POR_PAGINA) : []
  const hayMas = siguientes.length > 0
  const pedidos = resultado?.pedidos ?? 0

  // Desplazamiento sin fin: al acercarse al final se piden los que siguen.
  useEffect(() => {
    const marca = final.current
    if (!marca || !hayMas || masFalla) return
    const corte = new AbortController()
    const mira = new IntersectionObserver((vistas) => {
      if (!vistas.some((v) => v.isIntersecting)) return
      mira.disconnect()
      seguirCatalogo(siguientes, sucursal, corte.signal).then((r) => {
        if (!r.ok) return setMasFalla(true)
        setResultado((antes) => antes && antes.clave === clave && antes.pedidos === pedidos
          ? { ...antes, valor: { ...antes.valor, items: [...antes.valor.items, ...r.valor.items] }, pedidos: pedidos + siguientes.length }
          : antes)
      }, () => {})
    }, { root: contenedorDe(marca), rootMargin: `${ANTICIPO_PX}px 0px` })
    mira.observe(marca)
    return () => { mira.disconnect(); corte.abort() }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `siguientes` sale de clave y pedidos
  }, [clave, pedidos, hayMas, masFalla, sucursal])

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
          <div className="mb-2 flex min-h-11 items-center justify-between gap-3">
            <p role="status" className="text-sm" style={{ color: "var(--ink-soft)" }}>
              {cargando ? "Buscando…" : datos && datos.total > 0 ? `${datos.total.toLocaleString("es-AR")} ${datos.total === 1 ? "producto" : "productos"}` : ""}
            </p>
            {datos && datos.total > 1 && (
              <Select aria-label="Ordenar" value={filtros.orden} onValueChange={(v) => cambiar({ ...filtros, orden: v as Orden })} options={OPCIONES_ORDEN} className="h-11 w-48 shrink-0" />
            )}
          </div>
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
              {masFalla ? (
                <div role="alert" className="flex flex-col items-center gap-2 text-sm">
                  <p>No pudimos cargar más productos.</p>
                  <Button variant="secondary" className="h-11" onClick={() => setMasFalla(false)}>Reintentar</Button>
                </div>
              ) : hayMas ? (
                <div ref={final} aria-hidden className={producto ? "grid grid-cols-2 gap-3 sm:grid-cols-3" : GRILLA}>
                  {[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className={`h-72 rounded-xl ${i > 2 ? "hidden lg:block" : i > 1 ? "hidden sm:block" : ""}`} />)}
                </div>
              ) : datos.total > MAX_PRODUCTOS && !cargando && (
                <p className="text-center text-sm" style={{ color: "var(--ink-soft)" }}>
                  Estos son los primeros {MAX_PRODUCTOS.toLocaleString("es-AR")}. Use los filtros para ver el resto.
                </p>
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
