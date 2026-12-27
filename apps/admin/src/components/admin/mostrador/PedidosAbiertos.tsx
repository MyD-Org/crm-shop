"use client"

import { useState } from "react"
import { Alert, Button, Dialog } from "@myd-org/ui"
import { tituloPedido, type PedidoMostrador } from "@/lib/mostrador/pedido"
import { FilaPedido } from "./FilaPedido"
import type { SesionPedido } from "./sesion"

interface PedidosAbiertosProps {
  pedidos: PedidoMostrador[]
  sesion: SesionPedido
  onSeguido: () => void
}

/** Los que se están armando en la sucursal: tocar uno lo sigue en este dispositivo. */
export function PedidosAbiertos({ pedidos, sesion, onSeguido }: PedidosAbiertosProps) {
  const [confirmar, setConfirmar] = useState<PedidoMostrador | null>(null)
  const [siguiendo, setSiguiendo] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function seguir(p: PedidoMostrador) {
    setSiguiendo(true)
    setError(null)
    const r = await sesion.seguir(p)
    setSiguiendo(false)
    setConfirmar(null)
    if (r.ok) onSeguido()
    else setError(r.error)
  }

  return (
    <div className="flex flex-col gap-2">
      {error && <Alert tone="danger">{error}</Alert>}
      <ul className="flex flex-col gap-2" aria-busy={siguiendo || undefined}>
        {pedidos.map((p) => (
          <li key={p.id}>
            <FilaPedido
              p={p}
              fecha={p.actualizadoAt}
              quien={p.vendedor && p.vendedor !== p.tiene ? `Lo empezó ${p.vendedor}` : null}
              estado={p.tiene ? `Lo tiene ${p.tiene}` : "En espera"}
              onAbrir={() => { if (!siguiendo) void (p.tiene ? setConfirmar(p) : seguir(p)) }}
            />
          </li>
        ))}
      </ul>
      <Dialog
        open={confirmar !== null}
        onOpenChange={(abierto) => { if (!abierto) setConfirmar(null) }}
        title={confirmar ? `Lo está armando ${confirmar.tiene}` : ""}
        description={confirmar ? `Si lo sigue en este dispositivo, ${confirmar.tiene} ya no podrá cambiar el ${tituloPedido(confirmar).replace("Pedido", "pedido")}.` : ""}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmar(null)}>Cancelar</Button>
            <Button loading={siguiendo} onClick={() => confirmar && seguir(confirmar)}>Seguirlo aquí</Button>
          </>
        }
      />
    </div>
  )
}
