import { useState } from "react"
import { ROTULO_PAPEL, type PapelLista } from "@/lib/mostrador/config"
import { total, type RenglonPedido } from "@/lib/mostrador/pedido"
import { precio } from "@/lib/mostrador/rotulos"
import { VerListas } from "./VerListas"

const A_LA_VISTA: PapelLista[] = ["lista", "transferencia_debito"]
const OTRAS: PapelLista[] = ["efectivo", "mayorista"]

interface MediosDePagoProps {
  renglones: RenglonPedido[]
  medio: PapelLista
  onCambio: (m: PapelLista) => void
}

/**
 * El total con cada lista. Efectivo y mayorista van detrás de «Ver listas de precios» y se vuelven a
 * ocultar, para que no los vea el cliente; la elegida queda siempre a la vista, porque es el total.
 */
export function MediosDePago({ renglones, medio, onCambio }: MediosDePagoProps) {
  const [abiertas, setAbiertas] = useState(false)
  const visibles = [...A_LA_VISTA, ...OTRAS.filter((m) => abiertas || m === medio)]
  return (
    <fieldset className="overflow-hidden rounded-xl" style={{ border: "1px solid var(--border)" }}>
      <legend className="sr-only">Total según el medio de pago</legend>
      {visibles.map((m, i) => {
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
      <VerListas abiertas={abiertas} onCambio={setAbiertas} />
    </fieldset>
  )
}
