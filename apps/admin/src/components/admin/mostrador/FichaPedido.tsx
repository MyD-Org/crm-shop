import { ChevronRight } from "lucide-react"
import type { RenglonPedido } from "@/lib/mostrador/pedido"
import type { ManejoBorrador } from "./borrador"
import { FichaProducto } from "./FichaProducto"
import { ID_SUBVISTA } from "./subvista"

/** Id del botón de cada producto del pedido: para volver a él al cerrar la ficha. */
export const idRenglon = (id: string) => `mostrador-renglon-${id}`

export function NombreRenglon({ r }: { r: RenglonPedido }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="block font-medium leading-snug break-words">
        {r.nombre}
        <ChevronRight size={16} aria-hidden className="ml-0.5 inline-block align-text-bottom" style={{ color: "var(--ink-soft)" }} />
      </span>
      <span className="block text-sm break-words" style={{ color: "var(--ink-soft)" }}>{r.codigo ?? "Sin código"}</span>
    </span>
  )
}

interface FichaPedidoProps {
  id: string
  sucursal: string
  onVolver: () => void
  /** El pedido que se está armando; en la caja no se agrega nada. */
  manejo?: ManejoBorrador
}

/** La ficha de un producto abierta desde un pedido. */
export function FichaPedido({ id, sucursal, onVolver, manejo }: FichaPedidoProps) {
  return (
    <div id={ID_SUBVISTA} className="w-full max-w-3xl">
      <FichaProducto key={id} id={id} sucursal={sucursal} onVolver={onVolver} volver="Volver al pedido" manejo={manejo} onVerPedido={onVolver} />
    </div>
  )
}
