import { useState } from "react"
import { ChevronDown } from "lucide-react"
import { ROTULO_PAPEL, type PapelLista } from "@/lib/mostrador/config"
import { total, type RenglonPedido } from "@/lib/mostrador/pedido"
import { precio } from "@/lib/mostrador/rotulos"

const A_LA_VISTA: PapelLista[] = ["lista", "transferencia_debito"]
const OTRAS: PapelLista[] = ["efectivo", "mayorista"]

interface MediosDePagoProps {
  renglones: RenglonPedido[]
  medio: PapelLista
  onCambio: (m: PapelLista) => void
}

/** El total con cada lista. Efectivo y mayorista, detrás de «Ver listas de precios». */
export function MediosDePago({ renglones, medio, onCambio }: MediosDePagoProps) {
  const [abiertas, setAbiertas] = useState(false)
  const todas = abiertas || OTRAS.includes(medio)
  return (
    <fieldset className="overflow-hidden rounded-xl" style={{ border: "1px solid var(--border)" }}>
      <legend className="sr-only">Total según el medio de pago</legend>
      {[...A_LA_VISTA, ...(todas ? OTRAS : [])].map((m, i) => {
        const t = total(renglones, m)
        const elegido = m === medio
        return (
          <label
            key={m}
            className="flex min-h-12 items-center gap-3 px-4 py-2"
            style={{
              borderTop: i > 0 ? "1px solid var(--border)" : undefined,
              background: elegido ? "var(--blue-soft)" : undefined,
              color: t === null ? "var(--ink-soft)" : undefined,
              cursor: t === null ? "not-allowed" : "pointer",
            }}
          >
            <input type="radio" checked={elegido} disabled={t === null} onChange={() => onCambio(m)} className="h-4 w-4 shrink-0 accent-[var(--blue)]" />
            <span className="min-w-0 flex-1">{ROTULO_PAPEL[m]}</span>
            <span className={t === null ? "text-sm" : `shrink-0 tabular-nums ${elegido ? "text-xl font-bold" : "text-base font-semibold"}`}>
              {precio(t)}
            </span>
          </label>
        )
      })}
      {!todas && (
        <button
          type="button"
          onClick={() => setAbiertas(true)}
          className="flex min-h-11 w-full items-center justify-center gap-1.5 text-sm font-medium"
          style={{ borderTop: "1px solid var(--border)", color: "var(--blue)" }}
        >
          Ver listas de precios <ChevronDown size={16} aria-hidden />
        </button>
      )}
    </fieldset>
  )
}
