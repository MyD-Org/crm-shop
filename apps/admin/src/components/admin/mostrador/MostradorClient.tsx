"use client"

import { useEffect, useRef, useState } from "react"
import { useSearchParams } from "next/navigation"
import { EmptyState, SearchInput, Select, Skeleton } from "@myd-org/ui"
import type { ResultadoBusqueda } from "@/lib/mostrador/repo"
import { buscar, type Respuesta } from "./api"
import { AvisoFalla } from "./AvisoFalla"
import { FichaProducto } from "./FichaProducto"
import { idFila, ListaProductos } from "./ListaProductos"

const ESPERA_MS = 300
const MINIMO = 2

interface Resultado {
  /** La búsqueda a la que responde (`q` + sucursal + intento). */
  clave: string
  r: Respuesta<ResultadoBusqueda>
}

/** URL con la búsqueda y el producto abierto: el botón Atrás del celular vuelve a la lista. */
function url(q: string, producto: string | null): string {
  const p = new URLSearchParams()
  if (q) p.set("q", q)
  if (producto) p.set("p", producto)
  const s = p.toString()
  return s ? `?${s}` : window.location.pathname
}

export function MostradorClient({ sucursales }: { sucursales: { slug: string; nombre: string }[] }) {
  const params = useSearchParams()
  const producto = params.get("p")
  const [sucursal, setSucursal] = useState(sucursales[0].slug)
  const qUrl = params.get("q") ?? ""
  const [texto, setTexto] = useState(qUrl)
  const [q, setQ] = useState(texto.trim())
  const [intento, setIntento] = useState(0)
  const [resultado, setResultado] = useState<Resultado | null>(null)
  // Enter con un único resultado abre la ficha (así trabaja un lector de códigos por USB).
  const abrirUnico = useRef(false)
  const abiertoAca = useRef(false)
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
    if (producto === null && q !== qUrl) window.history.replaceState(null, "", url(q, null))
  }, [producto, q, qUrl])

  useEffect(() => {
    if (!buscable) return
    const corte = new AbortController()
    buscar(q, sucursal, corte.signal).then((r) => {
      setResultado({ clave, r })
      if (abrirUnico.current && r.ok && r.valor.items.length === 1) abrir(r.valor.items[0].id)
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

  function abrir(id: string) {
    ultimo.current = id
    if (producto === null) {
      abiertoAca.current = true
      window.history.pushState(null, "", url(q, id))
    } else {
      window.history.replaceState(null, "", url(q, id))
    }
  }

  function volver() {
    if (abiertoAca.current) window.history.back()
    else window.history.replaceState(null, "", url(q, null))
    abiertoAca.current = false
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
    if (listo?.ok && listo.valor.items.length === 1) return abrir(listo.valor.items[0].id)
    abrirUnico.current = listo === null
    setQ(pedido)
  }

  const r = buscable ? resultado?.r : undefined
  const datos = r?.ok ? r.valor : null

  // pb-20 en el celular: el botón de menú flotante no tapa el último producto.
  return (
    <div ref={raiz} className="mx-auto flex w-full max-w-6xl flex-col gap-4 pb-20 md:pb-0" style={{ color: "var(--ink)" }}>
      <div className={producto ? "hidden flex-col gap-3 lg:flex" : "flex flex-col gap-3"}>
        <div className="flex min-h-8 items-center justify-between gap-3">
          <h1 className="text-lg font-semibold">Mostrador</h1>
          {sucursales.length > 1 ? (
            <Select
              aria-label="Sucursal"
              value={sucursal}
              onValueChange={setSucursal}
              options={sucursales.map((s) => ({ value: s.slug, label: s.nombre }))}
            />
          ) : (
            <span className="text-sm" style={{ color: "var(--ink-soft)" }}>{sucursales[0].nombre}</span>
          )}
        </div>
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

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <section aria-label="Resultados" aria-busy={cargando} className={producto ? "hidden min-w-0 lg:block" : "min-w-0"}>
          <p role="status" className="mb-2 min-h-5 text-sm" style={{ color: "var(--ink-soft)" }}>
            {cargando ? "Buscando…" : datos && datos.items.length > 0
              ? datos.parcial
                ? "Ningún producto cumple con todo lo que escribió. Estos son los más parecidos."
                : datos.hayMas
                  ? `Primeros ${datos.items.length} resultados. Agregue otra palabra para acotar.`
                  : `${datos.items.length} ${datos.items.length === 1 ? "resultado" : "resultados"}`
              : ""}
          </p>
          {!buscable ? (
            <EmptyState title="Busque un producto" description="Por ejemplo: cable 2,5 celeste, térmica 20, o el código." />
          ) : !r ? (
            <div className="flex flex-col gap-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28 rounded-xl" />)}</div>
          ) : !r.ok ? (
            <AvisoFalla motivo={r.motivo} noExiste="El Mostrador no está habilitado en esta sucursal." onReintentar={() => setIntento((n) => n + 1)} />
          ) : r.valor.items.length === 0 ? (
            !cargando && <EmptyState title="No se encontraron productos" description="Pruebe con menos palabras o con el código." />
          ) : (
            // Mientras llega la búsqueda nueva se ve la anterior atenuada, sin saltos.
            <div style={{ opacity: cargando ? 0.5 : 1 }}>
              <ListaProductos items={r.valor.items} elegido={producto} onAbrir={abrir} />
            </div>
          )}
        </section>
        {producto ? (
          <div className="min-w-0 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto">
            <FichaProducto key={`${sucursal}-${producto}`} id={producto} sucursal={sucursal} onVolver={volver} />
          </div>
        ) : null}
      </div>
    </div>
  )
}
