"use client"

import { useEffect, useRef, useState } from "react"
import { useSearchParams } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { Alert, Button, EmptyState, Skeleton } from "@myd-org/ui"
import { total, tituloPedido, type PedidoMostrador } from "@/lib/mostrador/pedido"
import { precio } from "@/lib/mostrador/rotulos"
import { listarPedidos, type PedidosDeCaja, type Respuesta } from "./api"
import { AvisoFalla } from "./AvisoFalla"
import type { ManejoBorrador } from "./borrador"
import { DetalleCaja } from "./DetalleCaja"

const CADA_MS = 10_000
const SUAVE = { color: "var(--ink-soft)" }

const hora = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-GB", { timeZone: "America/Argentina/Buenos_Aires", hour: "2-digit", minute: "2-digit" })

function Fila({ p, elegido, onAbrir }: { p: PedidoMostrador; elegido: boolean; onAbrir: () => void }) {
  const n = p.renglones.length
  return (
    <button
      type="button"
      onClick={onAbrir}
      aria-current={elegido || undefined}
      className="flex w-full items-start justify-between gap-3 rounded-xl p-3 text-left"
      style={{ background: "var(--card)", border: `1px solid ${elegido ? "var(--blue)" : "var(--border)"}` }}
    >
      <span className="min-w-0">
        <span className="block font-medium leading-snug break-words">{tituloPedido(p)}</span>
        <span className="block text-sm" style={SUAVE}>
          {[hora(p.creadoAt), p.vendedor, `${n} ${n === 1 ? "producto" : "productos"}`].filter(Boolean).join(" · ")}
        </span>
      </span>
      <span className="shrink-0 text-right">
        <b className="block tabular-nums">{precio(total(p.renglones, p.medio))}</b>
        {p.estado !== "en_caja" && <span className="block text-sm" style={SUAVE}>{p.estado === "cobrado" ? "Cobrado" : "Quitado"}</span>}
      </span>
    </button>
  )
}

export function PanelCaja({ sucursal, manejo, onModificar }: { sucursal: string; manejo: ManejoBorrador; onModificar: () => void }) {
  const [r, setR] = useState<Respuesta<PedidosDeCaja> | null>(null)
  // Con la versión que se abrió: si el vendedor lo cambia mientras se carga, hay que avisarlo. `vista`
  // no cambia cuando desde acá se pone el cliente: el pedido en pantalla sigue como estaba.
  const [abierto, setAbierto] = useState<{ id: string; version: number; vista: number } | null>(null)
  const params = useSearchParams()
  // La ficha de un producto o elegir el cliente, por encima del pedido.
  const encima = params.has("p") || params.has("cliente")
  const [vuelta, setVuelta] = useState(0)
  const raiz = useRef<HTMLDivElement>(null)

  // Al recargar la página no queda ningún pedido abierto debajo.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).size > 1) window.history.replaceState(null, "", "?v=caja")
  }, [])

  // Se actualiza sola mientras está a la vista. Si falla una vuelta queda lo último que se leyó.
  useEffect(() => {
    const corte = new AbortController()
    const leer = () => {
      if (document.visibilityState !== "visible") return
      listarPedidos(sucursal, corte.signal).then((n) => setR((previo) => (n.ok || !previo?.ok || n.motivo === "sesion" ? n : previo)), () => {})
    }
    leer()
    const t = setInterval(leer, CADA_MS)
    document.addEventListener("visibilitychange", leer)
    return () => {
      corte.abort()
      clearInterval(t)
      document.removeEventListener("visibilitychange", leer)
    }
  }, [sucursal, vuelta])

  if (!r) return <div className="flex flex-col gap-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 rounded-xl" />)}</div>
  if (!r.ok) {
    return <AvisoFalla motivo={r.motivo} noExiste="El Mostrador no está habilitado en esta sucursal." onReintentar={() => { setR(null); setVuelta((n) => n + 1) }} />
  }
  const { enCaja, cerrados } = r.valor
  const actual = [...enCaja, ...cerrados].find((p) => p.id === abierto?.id) ?? null
  const vista = actual && actual.version === abierto?.version ? abierto.vista : (actual?.version ?? 0)
  const releer = () => setVuelta((n) => n + 1)

  function abrir(p: PedidoMostrador) {
    if (encima) window.history.replaceState(null, "", "?v=caja")
    setAbierto({ id: p.id, version: p.version, vista: p.version })
    if (window.matchMedia("(max-width: 1023px)").matches) raiz.current?.scrollIntoView({ block: "start" })
  }

  return (
    <div ref={raiz} className="grid items-start gap-4 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
      <section aria-label="Pedidos" className={`min-w-0 flex-col gap-4 ${actual ? "hidden lg:flex" : "flex"}`}>
        {enCaja.length === 0 ? (
          <EmptyState title="No hay pedidos para cobrar" description="Los que envíe un vendedor aparecen en esta lista." />
        ) : (
          <ul className="flex flex-col gap-2">
            {enCaja.map((p) => <li key={p.id}><Fila p={p} elegido={p.id === abierto?.id} onAbrir={() => abrir(p)} /></li>)}
          </ul>
        )}
        {cerrados.length > 0 && (
          <div className="flex flex-col gap-2">
            <h2 className="text-sm font-semibold" style={SUAVE}>Últimas 12 horas</h2>
            <ul className="flex flex-col gap-2">
              {cerrados.map((p) => <li key={p.id}><Fila p={p} elegido={p.id === abierto?.id} onAbrir={() => abrir(p)} /></li>)}
            </ul>
          </div>
        )}
      </section>
      {actual && (
        <div className="flex min-w-0 flex-col gap-2">
          {!encima && <Button variant="ghost" onClick={() => setAbierto(null)} className="h-11 self-start lg:hidden"><ArrowLeft size={18} aria-hidden /> Pedidos</Button>}
          {actual.version !== abierto?.version && (
            <Alert tone="warning">Este pedido cambió mientras lo tenía abierto. Revise los productos y el total.</Alert>
          )}
          <DetalleCaja
            // Otra versión es otro pedido para la caja: no conserva lo elegido ni los códigos marcados.
            key={`${actual.id}-${vista}`}
            p={actual}
            sucursal={sucursal}
            manejo={manejo}
            onCambio={(p) => {
              setR({ ok: true, valor: reubicar(r.valor, p) })
              setAbierto(p.estado === "en_caja" ? { id: p.id, version: p.version, vista: p.version } : null)
              releer()
            }}
            onCliente={(p) => {
              setR({ ok: true, valor: reubicar(r.valor, p) })
              setAbierto({ id: p.id, version: p.version, vista })
              releer()
            }}
            onConflicto={releer}
            onModificar={onModificar}
          />
        </div>
      )}
    </div>
  )
}

function reubicar(v: PedidosDeCaja, p: PedidoMostrador): PedidosDeCaja {
  const sin = (xs: PedidoMostrador[]) => xs.filter((x) => x.id !== p.id)
  return p.estado === "en_caja"
    ? { enCaja: [...sin(v.enCaja), p].sort((a, b) => a.creadoAt.localeCompare(b.creadoAt)), cerrados: sin(v.cerrados) }
    : { enCaja: sin(v.enCaja), cerrados: [p, ...sin(v.cerrados)] }
}
