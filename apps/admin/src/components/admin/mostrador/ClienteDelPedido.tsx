import { UserRound } from "lucide-react"
import { Button } from "@myd-org/ui"
import type { ClienteMostrador } from "@/lib/mostrador/clientes"
import { DatosCliente } from "./DatosCliente"

/** Id del botón que abre la búsqueda: para volver a él. */
export const ID_CLIENTE = "mostrador-cliente"

interface ClienteDelPedidoProps {
  cliente: ClienteMostrador | null
  /** Sin esto se muestra, pero no se cambia. */
  onElegir?: () => void
  onQuitar?: () => void
  guardando?: boolean
}

export function ClienteDelPedido({ cliente, onElegir, onQuitar, guardando = false }: ClienteDelPedidoProps) {
  if (!cliente) {
    if (!onElegir) return null
    return (
      <Button id={ID_CLIENTE} variant="secondary" onClick={onElegir} loading={guardando} className="h-11 w-full">
        <UserRound size={18} aria-hidden /> Buscar o crear cliente (opcional)
      </Button>
    )
  }
  return (
    <section aria-label="Cliente" className="flex flex-col rounded-xl p-3" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
      <div className="flex gap-3">
        <UserRound size={20} aria-hidden className="mt-0.5 shrink-0" style={{ color: "var(--ink-soft)" }} />
        <DatosCliente c={cliente} />
      </div>
      {onElegir && (
        <div className="-mb-1 flex gap-1 pl-5">
          <Button id={ID_CLIENTE} variant="ghost" onClick={onElegir} disabled={guardando} className="h-11">Cambiar</Button>
          <Button variant="ghost" onClick={onQuitar} loading={guardando} className="h-11">Quitar</Button>
        </div>
      )}
    </section>
  )
}
