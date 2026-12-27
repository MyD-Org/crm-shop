"use client"

import { useEffect, useRef, useState } from "react"
import { ArrowLeft, UserPlus } from "lucide-react"
import { Alert, Button, SearchInput, Skeleton } from "@myd-org/ui"
import { altaDesdeBusqueda, type ClienteMostrador, type ResultadoClientes } from "@/lib/mostrador/clientes"
import { buscarClientes, type Respuesta } from "./api"
import { AvisoFalla } from "./AvisoFalla"
import { DatosCliente } from "./DatosCliente"
import { NuevoCliente } from "./NuevoCliente"
import { ID_SUBVISTA } from "./subvista"

const ESPERA_MS = 250
const MINIMO = 2
const SUAVE = { color: "var(--ink-soft)" }

function Fila({ c, onElegir }: { c: ClienteMostrador; onElegir: (c: ClienteMostrador) => void }) {
  return (
    <button
      type="button"
      onClick={() => onElegir(c)}
      className="flex min-h-14 w-full flex-col justify-center rounded-xl px-3 py-2 text-left"
      style={{ background: "var(--card)", border: "1px solid var(--border)" }}
    >
      <DatosCliente c={c} />
    </button>
  )
}

interface ElegirClienteProps {
  sucursal: string
  onElegir: (c: ClienteMostrador) => void
  onVolver: () => void
}

/** Buscar un cliente o crearlo. Al tocar uno queda en el pedido. */
export function ElegirCliente({ sucursal, onElegir, onVolver }: ElegirClienteProps) {
  const [texto, setTexto] = useState("")
  const [q, setQ] = useState("")
  const [intento, setIntento] = useState(0)
  const [resultado, setResultado] = useState<{ clave: string; r: Respuesta<ResultadoClientes> } | null>(null)
  // La búsqueda para la que se consultó Alegra, y cómo salió.
  const [alegra, setAlegra] = useState<{ q: string; estado: "buscando" | "ok" | "falla" } | null>(null)
  const [creando, setCreando] = useState(false)
  const buscador = useRef<HTMLFormElement>(null)

  const buscable = q.length >= MINIMO
  const pedida = buscable ? q : ""
  const clave = `${pedida}\n${intento}`
  const cargando = resultado?.clave !== clave

  useEffect(() => {
    if (!creando) buscador.current?.querySelector("input")?.focus()
  }, [creando])

  useEffect(() => {
    const t = setTimeout(() => setQ(texto.trim()), ESPERA_MS)
    return () => clearTimeout(t)
  }, [texto])

  useEffect(() => {
    const corte = new AbortController()
    buscarClientes(pedida, sucursal, corte.signal).then((r) => setResultado({ clave, r }), () => {})
    return () => corte.abort()
  }, [clave, pedida, sucursal])

  async function buscarEnAlegra() {
    setAlegra({ q, estado: "buscando" })
    const r = await buscarClientes(q, sucursal, new AbortController().signal, true)
    // Pudo seguir escribiendo: sólo vale para la búsqueda que se pidió.
    setAlegra((a) => (a?.q === q ? { q, estado: r.ok ? "ok" : "falla" } : a))
    if (r.ok) setResultado((previo) => (previo?.clave === clave ? { clave, r } : previo))
  }

  const r = resultado?.r
  const items = r?.ok ? r.valor.items : []
  const vacio = !cargando && r?.ok && items.length === 0
  const enAlegra = alegra?.q === q ? alegra.estado : null

  function enviar(e: React.FormEvent) {
    e.preventDefault()
    if (buscable && !cargando && texto.trim() === q && items.length === 1) onElegir(items[0])
  }

  if (creando) {
    return <NuevoCliente sucursal={sucursal} inicial={altaDesdeBusqueda(texto)} onListo={onElegir} onVolver={() => setCreando(false)} />
  }

  return (
    <section id={ID_SUBVISTA} aria-labelledby="cliente-titulo" className="flex w-full max-w-2xl flex-col gap-4">
      <Button variant="ghost" onClick={onVolver} className="-ml-3 min-h-11 self-start"><ArrowLeft size={18} aria-hidden /> Volver al pedido</Button>
      <h2 id="cliente-titulo" className="text-xl font-semibold leading-snug">¿Para qué cliente es?</h2>
      <form ref={buscador} role="search" onSubmit={enviar}>
        <SearchInput
          value={texto}
          onValueChange={setTexto}
          placeholder="Nombre, CUIT, DNI o teléfono"
          aria-label="Buscar clientes"
          clearLabel="Borrar la búsqueda"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint="search"
          className="h-12 w-full text-base"
        />
      </form>
      <Button variant={vacio && buscable ? "primary" : "secondary"} onClick={() => setCreando(true)} className="h-11 w-full">
        <UserPlus size={18} aria-hidden /> Crear cliente nuevo
      </Button>

      <div aria-busy={cargando} className="flex flex-col gap-2">
        <p role="status" className="min-h-5 text-sm" style={SUAVE}>
          {!r?.ok ? "" : vacio
            ? buscable ? "No hay clientes con esos datos." : ""
            : buscable
              ? r.valor.hayMas ? `Primeros ${items.length} clientes. Escriba algo más para acotar.` : `${items.length} ${items.length === 1 ? "cliente" : "clientes"}`
              : "Últimos clientes"}
        </p>
        {!r ? (
          [0, 1, 2].map((i) => <Skeleton key={i} className="h-14 rounded-xl" />)
        ) : !r.ok ? (
          <AvisoFalla motivo={r.motivo} que="los clientes" noExiste="El Mostrador no está habilitado en esta sucursal." onReintentar={() => setIntento((n) => n + 1)} />
        ) : (
          <ul className="flex flex-col gap-2" style={{ opacity: cargando ? 0.5 : 1 }}>
            {items.map((c) => <li key={c.id}><Fila c={c} onElegir={onElegir} /></li>)}
          </ul>
        )}
        {buscable && r?.ok && !cargando && (
          enAlegra === "ok" ? (
            <p className="text-sm" style={SUAVE}>{vacio ? "Tampoco está en Alegra." : "Búsqueda actualizada con Alegra."}</p>
          ) : enAlegra === "falla" ? (
            <Alert tone="warning">Alegra no respondió. Puede crear el cliente igual o seguir sin cliente.</Alert>
          ) : (
            <Button variant="ghost" onClick={buscarEnAlegra} loading={enAlegra === "buscando"} className="h-11 self-start">
              ¿No aparece? Buscar en Alegra
            </Button>
          )
        )}
      </div>
    </section>
  )
}
