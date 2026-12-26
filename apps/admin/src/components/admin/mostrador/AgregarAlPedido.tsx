import { useState } from "react"
import { Check, ShoppingCart } from "lucide-react"
import { Button, useToast } from "@myd-org/ui"
import type { FichaMostrador } from "@/lib/mostrador/repo"
import { cantidadTexto } from "@/lib/mostrador/rotulos"
import type { ManejoBorrador } from "./borrador"
import { Cantidad } from "./Cantidad"

interface AgregarAlPedidoProps {
  f: FichaMostrador
  manejo: ManejoBorrador
  onVerPedido: () => void
}

export function AgregarAlPedido({ f, manejo, onVerPedido }: AgregarAlPedidoProps) {
  const { toast } = useToast()
  const [cantidad, setCantidad] = useState(1)
  // Cambia al agregar: en el iPhone tocar el botón no saca el foco del campo y quedaría lo escrito.
  const [vuelta, setVuelta] = useState(0)
  const enPedido = manejo.borrador?.renglones.find((r) => r.id === f.id)?.cantidad
  if (f.precios.lista === null) return null

  function agregar() {
    if (!manejo.agregar(f, cantidad)) return toast({ title: "El pedido llegó al máximo de productos.", tone: "warning" })
    setCantidad(1)
    setVuelta((n) => n + 1)
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-3">
        <Cantidad key={vuelta} valor={cantidad} unidad={f.unidad} rotulo="Cantidad" onCambio={setCantidad} />
        <Button onClick={agregar} className="h-11 min-w-0 flex-1 whitespace-nowrap px-3">
          <ShoppingCart size={18} aria-hidden className="hidden sm:block" /> Agregar al pedido
        </Button>
      </div>
      <p role="status" className="flex min-h-5 items-center gap-1.5 text-sm">
        {enPedido !== undefined && (
          <>
            <Check size={16} aria-hidden className="shrink-0" style={{ color: "var(--green)" }} />
            <span>En el pedido: <b>{cantidadTexto(enPedido, f.unidad)}</b></span>
            <button type="button" onClick={onVerPedido} className="-my-3 min-h-11 px-2 font-medium underline" style={{ color: "var(--blue)" }}>Ver pedido</button>
          </>
        )}
      </p>
    </div>
  )
}
