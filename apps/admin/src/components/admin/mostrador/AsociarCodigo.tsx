"use client"

import { useEffect, useRef, useState } from "react"
import { ArrowLeft } from "lucide-react"
import { Alert, Button, Dialog, EmptyState, SearchInput, Skeleton, useToast } from "@myd-org/ui"
import { formatNombreProducto } from "@/lib/formato-nombre"
import type { FichaMostrador, ProductoMostrador, ResultadoBusqueda } from "@/lib/mostrador/repo"
import { asociarCodigo, buscar, leerFicha, type Respuesta } from "./api"
import { AvisoFalla } from "./AvisoFalla"
import { Foto } from "./Foto"
import { ListaProductos } from "./ListaProductos"

const ESPERA_MS = 300
const MINIMO = 2
const SUAVE = { color: "var(--ink-soft)" }

function Producto({ p }: { p: ProductoMostrador }) {
  return (
    <div className="flex items-center gap-3">
      <Foto url={p.fotoUrl} lado={64} />
      <div className="min-w-0">
        <p className="font-medium leading-snug break-words">
          {formatNombreProducto(p.nombre, p.marca)}
          {p.variante && <span style={SUAVE}> · {p.variante}</span>}
        </p>
        <p className="text-sm break-words" style={SUAVE}>{[p.codigo, p.marca].filter(Boolean).join(" · ")}</p>
      </div>
    </div>
  )
}

interface AsociarCodigoProps {
  codigo: string
  /** El producto que el código abre hoy, o null si no abre ninguno. */
  desde: string | null
  sucursal: string
  /** Quedó guardado: de `producto`, o de ninguno. */
  onListo: (producto: string | null) => void
  onCancelar: () => void
}

/** Elegir de qué producto es un código. El padre la monta con `key={codigo}`. */
export function AsociarCodigo({ codigo, desde, sucursal, onListo, onCancelar }: AsociarCodigoProps) {
  const { toast } = useToast()
  const [texto, setTexto] = useState("")
  const [q, setQ] = useState("")
  const [intento, setIntento] = useState(0)
  const [resultado, setResultado] = useState<{ clave: string; r: Respuesta<ResultadoBusqueda> } | null>(null)
  const [actual, setActual] = useState<FichaMostrador | null>(null)
  const [elegido, setElegido] = useState<ProductoMostrador | "ninguno" | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // El mismo id en cada reintento: si el primero llegó a guardarse, no se guarda dos veces.
  const envio = useRef({ para: "", id: "" })
  const buscador = useRef<HTMLDivElement>(null)

  const buscable = q.length >= MINIMO
  const clave = `${q}\n${intento}`
  const cargando = buscable && resultado?.clave !== clave

  useEffect(() => buscador.current?.querySelector("input")?.focus(), [])

  useEffect(() => {
    const t = setTimeout(() => setQ(texto.trim()), ESPERA_MS)
    return () => clearTimeout(t)
  }, [texto])

  useEffect(() => {
    if (!buscable) return
    const corte = new AbortController()
    buscar(q, sucursal, corte.signal).then((r) => setResultado({ clave, r }), () => {})
    return () => corte.abort()
  }, [clave, q, buscable, sucursal])

  useEffect(() => {
    if (desde === null) return
    const corte = new AbortController()
    leerFicha(desde, sucursal, corte.signal).then((r) => r.ok && setActual(r.valor), () => {})
    return () => corte.abort()
  }, [desde, sucursal])

  function elegir(p: ProductoMostrador | "ninguno") {
    setError(null)
    setElegido(p)
  }

  async function guardar() {
    if (elegido === null) return
    const producto = elegido === "ninguno" ? null : elegido.id
    const para = producto ?? ""
    if (!envio.current.id || envio.current.para !== para) envio.current = { para, id: crypto.randomUUID() }
    setGuardando(true)
    setError(null)
    const r = await asociarCodigo(sucursal, { id: envio.current.id, codigo, producto, desde })
    setGuardando(false)
    if (!r.ok) return setError(r.error)
    toast({ title: producto ? "Código guardado" : "El código quedó sin producto", tone: "success" })
    onListo(producto)
  }

  const r = buscable ? resultado?.r : undefined
  const items = r?.ok ? r.valor.items.filter((p) => p.id !== desde) : []

  return (
    <section aria-labelledby="asociar-titulo" className="flex w-full max-w-2xl flex-col gap-4">
      <Button variant="ghost" onClick={onCancelar} className="-ml-3 min-h-11 self-start">
        <ArrowLeft size={18} aria-hidden /> Cancelar
      </Button>
      <div className="flex flex-col gap-1">
        <h2 id="asociar-titulo" className="text-xl font-semibold leading-snug">¿De qué producto es este código?</h2>
        <p className="font-mono text-lg break-all">{codigo}</p>
      </div>

      {desde !== null && actual && (
        <div className="flex flex-col gap-3 rounded-xl p-3" style={{ background: "var(--card)", border: "1px solid var(--border)" }}>
          <p className="text-sm" style={SUAVE}>Hoy abre este producto:</p>
          <Producto p={actual} />
          <Button variant="secondary" className="h-11 self-start" onClick={() => elegir("ninguno")}>Quitarle el código</Button>
        </div>
      )}

      <div ref={buscador}>
        <SearchInput
          value={texto}
          onValueChange={setTexto}
          placeholder="Nombre o código del producto"
          aria-label="Buscar el producto correcto"
          clearLabel="Borrar la búsqueda"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint="search"
          className="h-12 w-full text-base"
        />
      </div>

      <div aria-busy={cargando}>
        <p role="status" className="sr-only">{cargando ? "Buscando…" : r?.ok ? `${items.length} resultados` : ""}</p>
        {!buscable ? null : !r ? (
          <div className="flex flex-col gap-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-28 rounded-xl" />)}</div>
        ) : !r.ok ? (
          <AvisoFalla motivo={r.motivo} noExiste="El Mostrador no está habilitado en esta sucursal." onReintentar={() => setIntento((n) => n + 1)} />
        ) : items.length === 0 ? (
          !cargando && <EmptyState title="No se encontraron productos" description="Pruebe con menos palabras o con la referencia." />
        ) : (
          <div style={{ opacity: cargando ? 0.5 : 1 }}>
            <ListaProductos items={items} elegido={null} onAbrir={(id) => elegir(items.find((p) => p.id === id)!)} />
          </div>
        )}
      </div>

      <Dialog
        open={elegido !== null}
        onOpenChange={(abierto) => !abierto && !guardando && setElegido(null)}
        title={elegido === "ninguno" ? "¿Quitar el código de este producto?" : "¿El código es de este producto?"}
        footer={
          <>
            <Button variant="secondary" disabled={guardando} onClick={() => setElegido(null)}>Cancelar</Button>
            <Button loading={guardando} onClick={guardar}>{elegido === "ninguno" ? "Quitar" : "Guardar"}</Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          {elegido === "ninguno" ? actual && <Producto p={actual} /> : elegido && <Producto p={elegido} />}
          <p>
            {elegido === "ninguno" ? "Al escanear " : "Desde ahora, al escanear "}
            <b className="font-mono break-all">{codigo}</b>
            {elegido === "ninguno" ? " no se va a abrir ningún producto hasta asociarlo a otro." : " se abre este producto."}
          </p>
          {error && <Alert tone="danger">{error}</Alert>}
        </div>
      </Dialog>
    </section>
  )
}
