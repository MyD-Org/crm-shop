import { useState } from "react"
import { ChevronDown } from "lucide-react"
import { Alert } from "@myd-org/ui"
import type { FichaMostrador } from "@/lib/mostrador/repo"
import { esPorMetro, filasDeListas, porcentaje, precio, type FilaLista } from "@/lib/mostrador/rotulos"

const SUAVE = { color: "var(--ink-soft)" }

function Renglon({ fila }: { fila: FilaLista }) {
  return (
    <div className="flex items-center justify-between gap-3 py-3" style={{ borderTop: "1px solid var(--border)" }}>
      <dt className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
        {fila.rotulo}
        {fila.descuentoPct !== null && (
          <span className="rounded-md px-2 py-0.5 text-sm font-medium tabular-nums" style={{ background: "var(--green-soft)", color: "var(--green)" }}>
            {porcentaje(fila.descuentoPct)}
          </span>
        )}
      </dt>
      <dd
        className={fila.monto === null ? "shrink-0 text-sm" : "shrink-0 text-lg font-semibold tabular-nums"}
        style={fila.monto === null ? SUAVE : undefined}
      >
        {precio(fila.monto)}
      </dd>
    </div>
  )
}

/** Lista y transferencia siempre a la vista; «Ver listas de precios» suma las otras dos. */
export function PreciosFicha({ f }: { f: FichaMostrador }) {
  const [abiertas, setAbiertas] = useState(false)
  if (f.sinIva) return <Alert tone="warning">Este producto no tiene el IVA cargado en Alegra, por eso no se muestra el precio.</Alert>
  const [lista, transferencia, ...resto] = filasDeListas(f.precios)
  return (
    <section aria-label="Precios" className="overflow-hidden rounded-xl" style={{ border: "1px solid var(--border)" }}>
      <div className="px-4 py-3" style={{ background: "var(--blue-soft)" }}>
        <p className="text-sm">{lista.rotulo}{esPorMetro(f.unidad) ? " por metro" : ""}</p>
        <p className="text-3xl font-bold leading-tight tabular-nums">{precio(lista.monto)}</p>
      </div>
      <dl className="px-4 [&>div:first-child]:!border-t-0">
        <Renglon fila={transferencia} />
        {abiertas && resto.map((fila) => <Renglon key={fila.rotulo} fila={fila} />)}
      </dl>
      <button
        type="button"
        aria-expanded={abiertas}
        onClick={() => setAbiertas((v) => !v)}
        className="flex min-h-11 w-full items-center justify-center gap-1.5 px-4 text-sm font-medium"
        style={{ borderTop: "1px solid var(--border)", color: "var(--blue)" }}
      >
        {abiertas ? "Ocultar listas de precios" : "Ver listas de precios"}
        <ChevronDown size={16} aria-hidden className="transition-transform motion-reduce:transition-none" style={{ transform: abiertas ? "rotate(180deg)" : undefined }} />
      </button>
    </section>
  )
}
