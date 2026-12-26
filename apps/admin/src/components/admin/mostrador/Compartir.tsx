import { useSyncExternalStore } from "react"
import { Copy, Share2 } from "lucide-react"
import { Button, useToast } from "@myd-org/ui"

const nada = () => () => {}

interface CompartirProps {
  texto: string
  /** Se eligió la lista mayorista: el texto no la lleva y hay que decirlo. */
  mayorista: boolean
}

/** Menú de compartir del teléfono; donde no existe, WhatsApp Web. Y siempre, copiar. */
export function Compartir({ texto, mayorista }: CompartirProps) {
  const { toast } = useToast()
  const nativo = useSyncExternalStore(nada, () => typeof navigator.share === "function", () => false)

  async function copiar() {
    try {
      await navigator.clipboard.writeText(texto)
      toast({ title: "Se copió el pedido", tone: "success" })
    } catch {
      toast({ title: "No se pudo copiar", tone: "danger" })
    }
  }
  function compartir() {
    if (nativo) navigator.share({ text: texto }).catch(() => {}) // cancelar el menú no es un error
    else window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, "_blank", "noopener")
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex gap-2">
        <Button variant="secondary" onClick={compartir} className="h-11 flex-1"><Share2 size={18} aria-hidden /> {nativo ? "Compartir" : "WhatsApp"}</Button>
        <Button variant="secondary" onClick={copiar} className="h-11 flex-1"><Copy size={18} aria-hidden /> Copiar</Button>
      </div>
      {mayorista && <p className="text-sm" style={{ color: "var(--ink-soft)" }}>El texto lleva el precio de lista, no el mayorista.</p>}
    </div>
  )
}
