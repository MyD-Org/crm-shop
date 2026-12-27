"use client"

import { useEffect, useRef, useState } from "react"
import { useSearchParams } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { Alert, Button, EmptyState, Skeleton } from "@myd-org/ui"
import type { EstadoPedido, PedidoMostrador } from "@/lib/mostrador/pedido"
import type { Pedidos } from "./api"
import { AvisoFalla } from "./AvisoFalla"
import { DetalleCaja } from "./DetalleCaja"
import { FilaPedido } from "./FilaPedido"
import { usePedidos } from "./pedidos"
import type { SesionPedido } from "./sesion"

const SUAVE = { color: "var(--ink-soft)" }

const ESTADO: Partial<Record<EstadoPedido, string>> = { cobrado: "Cobrado", anulado: "Quitado" }

/** Cuándo llegó a la caja. */
const llegada = (p: PedidoMostrador) => p.enviadoAt ?? p.creadoAt

export function PanelCaja({ sucursal, sesion, onModificar }: { sucursal: string; sesion: SesionPedido; onModificar: () => void }) {
  const { r, poner, releer, reintentar } = usePedidos(sucursal)
  // Con la versión que se abrió: si el vendedor lo cambia mientras se carga, hay que avisarlo. `vista`
  // no cambia cuando desde acá se pone el cliente: el pedido en pantalla sigue como estaba.
  const [abierto, setAbierto] = useState<{ id: string; version: number; vista: number } | null>(null)
  const params = useSearchParams()
  // La ficha de un producto o elegir el cliente, por encima del pedido.
  const encima = params.has("p") || params.has("cliente")
  const raiz = useRef<HTMLDivElement>(null)

  // Al recargar la página no queda ningún pedido abierto debajo.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).size > 1) window.history.replaceState(null, "", "?v=caja")
  }, [])

  if (!r) return <div className="flex flex-col gap-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 rounded-xl" />)}</div>
  if (!r.ok) {
    return <AvisoFalla motivo={r.motivo} noExiste="El Mostrador no está habilitado en esta sucursal." onReintentar={reintentar} />
  }
  const { enCaja, cerrados } = r.valor
  const actual = [...enCaja, ...cerrados].find((p) => p.id === abierto?.id) ?? null
  const vista = actual && actual.version === abierto?.version ? abierto.vista : (actual?.version ?? 0)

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
            {enCaja.map((p) => <li key={p.id}><FilaPedido p={p} fecha={llegada(p)} quien={p.vendedor} estado={ESTADO[p.estado]} elegido={p.id === abierto?.id} onAbrir={() => abrir(p)} /></li>)}
          </ul>
        )}
        {cerrados.length > 0 && (
          <div className="flex flex-col gap-2">
            <h2 className="text-sm font-semibold" style={SUAVE}>Últimas 12 horas</h2>
            <ul className="flex flex-col gap-2">
              {cerrados.map((p) => <li key={p.id}><FilaPedido p={p} fecha={llegada(p)} quien={p.vendedor} estado={ESTADO[p.estado]} elegido={p.id === abierto?.id} onAbrir={() => abrir(p)} /></li>)}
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
            sesion={sesion}
            onCambio={(p) => {
              poner(reubicar(r.valor, p))
              setAbierto(p.estado === "en_caja" ? { id: p.id, version: p.version, vista: p.version } : null)
              releer()
            }}
            onCliente={(p) => {
              poner(reubicar(r.valor, p))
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

function reubicar(v: Pedidos, p: PedidoMostrador): Pedidos {
  const sin = (xs: PedidoMostrador[]) => xs.filter((x) => x.id !== p.id)
  return p.estado === "en_caja"
    ? { ...v, enCaja: [...sin(v.enCaja), p].sort((a, b) => llegada(a).localeCompare(llegada(b))), cerrados: sin(v.cerrados) }
    : { ...v, enCaja: sin(v.enCaja), cerrados: [p, ...sin(v.cerrados)] }
}
