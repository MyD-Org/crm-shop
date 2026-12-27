"use client"

import { useEffect, useRef, useState } from "react"
import { useSearchParams } from "next/navigation"
import { LayoutGrid } from "lucide-react"
import { Button, EmptyState, SearchInput, Skeleton } from "@myd-org/ui"
import { codigoAsociable, normalizarCodigoBarras } from "@/lib/mostrador/barras"
import { SIN_FILTROS, type FiltrosCatalogo } from "@/lib/mostrador/catalogo"
import type { ResultadoBusqueda } from "@/lib/mostrador/repo"
import { buscar, type Respuesta } from "./api"
import { AvisoFalla } from "./AvisoFalla"
import type { ManejoBorrador } from "./borrador"
import { CodigoEscaneado } from "./CodigoEscaneado"
import { FichaProducto } from "./FichaProducto"
import { InicioCatalogo } from "./InicioCatalogo"
import { FranjaLineas } from "./lineas/FranjaLineas"
import { idFila, ListaProductos } from "./ListaProductos"

const ESPERA_MS = 300
const MINIMO = 2

interface Resultado {
  /** La búsqueda a la que responde (`q` + sucursal + intento). */
  clave: string
  r: Respuesta<ResultadoBusqueda>
}

/** Lo que mandó un lector USB: un código de barras, no una referencia ni un nombre. */
function codigoLeido(texto: string): string | null {
  const b = normalizarCodigoBarras(texto)
  return b && b.tipo !== "texto" ? b.codigo : null
}

/** Una búsqueda sin resultados que parece un código, para ofrecer asociarlo. */
const pareceCodigo = (q: string) => (/\d{4}/.test(q) ? (codigoAsociable(q)?.codigo ?? null) : null)

/** URL con la búsqueda y el producto abierto: el botón Atrás del celular vuelve a la lista. */
function url(q: string, producto: string | null, codigo: string | null = null): string {
  const p = new URLSearchParams()
  if (q) p.set("q", q)
  if (producto) p.set("p", producto)
  if (producto && codigo) p.set("c", codigo)
  const s = p.toString()
  return s ? `?${s}` : window.location.pathname
}

interface PanelBuscarProps {
  sucursal: string
  manejo: ManejoBorrador
  onVerPedido: () => void
  /** Elegir de qué producto es un código. `desde`: el que abre hoy. */
  onAsociar: (codigo: string, desde: string | null) => void
  onCatalogo: (f: FiltrosCatalogo) => void
  onLinea: (slug: string) => void
  /** Se llega para escribir: no toma la búsqueda de la dirección y pone el cursor. */
  desdeCero?: boolean
}

export function PanelBuscar({ sucursal, manejo, onVerPedido, onAsociar, onCatalogo, onLinea, desdeCero = false }: PanelBuscarProps) {
  const params = useSearchParams()
  const producto = params.get("p")
  const codigo = params.get("c")
  const qUrl = params.get("q") ?? ""
  const escaneando = params.has("escanear")
  const [texto, setTexto] = useState(desdeCero ? "" : qUrl)
  const [q, setQ] = useState(texto.trim())
  const [intento, setIntento] = useState(0)
  const [resultado, setResultado] = useState<Resultado | null>(null)
  // Enter con un único resultado abre la ficha (así trabaja un lector de códigos por USB).
  const abrirUnico = useRef(false)
  // Producto abierto desde la lista: «Volver» usa el historial. Uno escaneado vuelve a la lista igual.
  const abiertoAca = useRef<string | null>(null)
  // Producto al que se vuelve en la lista (quien se desplaza es el contenedor del CRM, no la ventana).
  const ultimo = useRef<string | null>(null)
  const raiz = useRef<HTMLDivElement>(null)

  const buscable = q.length >= MINIMO
  const clave = `${sucursal}\n${q}\n${intento}`
  const cargando = buscable && resultado?.clave !== clave

  useEffect(() => {
    const t = setTimeout(() => setQ(texto.trim()), ESPERA_MS)
    return () => clearTimeout(t)
  }, [texto])

  // Recargar la página o compartir la dirección conserva la búsqueda.
  useEffect(() => {
    if (producto === null && !escaneando && q !== qUrl) window.history.replaceState(null, "", url(q, null))
  }, [producto, escaneando, q, qUrl])

  useEffect(() => {
    if (desdeCero && !escaneando) raiz.current?.querySelector("input")?.focus()
  }, [desdeCero, escaneando])

  useEffect(() => {
    if (!buscable) return
    const corte = new AbortController()
    buscar(q, sucursal, corte.signal).then((r) => {
      setResultado({ clave, r })
      if (abrirUnico.current && r.ok && r.valor.items.length === 1) abrir(r.valor.items[0].id, codigoLeido(q))
      abrirUnico.current = false
    }, () => {})
    return () => corte.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `clave` reúne q, sucursal e intento
  }, [clave, buscable])

  // En el celular la ficha reemplaza a la lista: se abre desde arriba y al volver queda donde estaba.
  useEffect(() => {
    if (producto !== null) {
      if (window.matchMedia("(max-width: 1023px)").matches) raiz.current?.scrollIntoView({ block: "start" })
      return
    }
    const fila = ultimo.current && document.getElementById(idFila(ultimo.current))
    ultimo.current = null
    if (!fila) return
    fila.focus({ preventScroll: true })
    fila.scrollIntoView({ block: "center" })
  }, [producto])

  function abrir(id: string, codigoDe: string | null = null) {
    ultimo.current = id
    if (producto === null) {
      abiertoAca.current = id
      window.history.pushState(null, "", url(q, id, codigoDe))
    } else {
      if (abiertoAca.current === producto) abiertoAca.current = id
      window.history.replaceState(null, "", url(q, id, codigoDe))
    }
  }

  function volver() {
    if (abiertoAca.current === producto) window.history.back()
    else window.history.replaceState(null, "", url(q, null))
    abiertoAca.current = null
  }

  function escribir(valor: string) {
    setTexto(valor)
    ultimo.current = null
    if (producto !== null) window.history.replaceState(null, "", url(q, null))
  }

  function enviar(e: React.FormEvent) {
    e.preventDefault()
    const pedido = texto.trim()
    const listo = resultado?.clave === `${sucursal}\n${pedido}\n${intento}` ? resultado.r : null
    if (listo?.ok && listo.valor.items.length === 1) return abrir(listo.valor.items[0].id, codigoLeido(pedido))
    abrirUnico.current = listo === null
    setQ(pedido)
  }

  const r = buscable ? resultado?.r : undefined
  const suelto = pareceCodigo(q)
  const datos = r?.ok ? r.valor : null

  return (
    <div ref={raiz} className="flex flex-col gap-4">
      <div className={producto ? "hidden lg:block" : undefined}>
        <form role="search" onSubmit={enviar}>
          <SearchInput
            value={texto}
            onValueChange={escribir}
            placeholder="Nombre o código"
            aria-label="Buscar productos"
            clearLabel="Borrar la búsqueda"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="search"
            className="h-12 w-full text-base"
          />
        </form>
      </div>

      <div className={buscable || producto ? "grid items-start gap-4 lg:grid-cols-2" : undefined}>
        <section aria-label="Resultados" aria-busy={cargando} className={producto ? "hidden min-w-0 lg:block" : "min-w-0"}>
          <p role="status" className={buscable ? "mb-2 min-h-5 text-sm" : "sr-only"} style={{ color: "var(--ink-soft)" }}>
            {cargando ? "Buscando…" : datos && datos.items.length > 0
              ? datos.parcial
                ? "Ningún producto cumple con todo lo que escribió. Estos son los más parecidos."
                : datos.hayMas
                  ? `Primeros ${datos.items.length} resultados. Agregue otra palabra para acotar.`
                  : `${datos.items.length} ${datos.items.length === 1 ? "resultado" : "resultados"}`
              : ""}
          </p>
          {!buscable ? (
            <>
              <FranjaLineas sucursal={sucursal} onLinea={onLinea} />
              <InicioCatalogo sucursal={sucursal} onElegir={onCatalogo} />
            </>
          ) : !r ? (
            <div className="flex flex-col gap-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28 rounded-xl" />)}</div>
          ) : !r.ok ? (
            <AvisoFalla motivo={r.motivo} noExiste="El Mostrador no está habilitado en esta sucursal." onReintentar={() => setIntento((n) => n + 1)} />
          ) : r.valor.items.length === 0 ? (
            !cargando && (
              <EmptyState
                title="No se encontraron productos"
                description="Pruebe con menos palabras o con el código."
                action={suelto && <Button className="h-11" onClick={() => onAsociar(suelto, null)}>Asociar este código a un producto</Button>}
              />
            )
          ) : (
            // Mientras llega la búsqueda nueva se ve la anterior atenuada, sin saltos.
            <div style={{ opacity: cargando ? 0.5 : 1 }}>
              {!r.valor.parcial && r.valor.items.length > 1 && (
                <Button variant="secondary" className="mb-2 h-11 w-full" onClick={() => onCatalogo({ ...SIN_FILTROS, q })}>
                  <LayoutGrid size={18} aria-hidden /> Ver con fotos y filtros
                </Button>
              )}
              <ListaProductos items={r.valor.items} elegido={producto} onAbrir={(id) => abrir(id)} />
            </div>
          )}
        </section>
        {producto ? (
          <div className="flex min-w-0 flex-col gap-3 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto">
            {codigo && <CodigoEscaneado key={`${sucursal}-${codigo}`} codigo={codigo} sucursal={sucursal} onCambiar={() => onAsociar(codigo, producto)} />}
            <FichaProducto key={`${sucursal}-${producto}`} id={producto} sucursal={sucursal} onVolver={volver} manejo={manejo} onVerPedido={onVerPedido} />
          </div>
        ) : null}
      </div>
    </div>
  )
}
