import { useState } from "react"
import { Minus, Plus } from "lucide-react"
import { admiteDecimales, leerCantidad, MAX_CANTIDAD } from "@/lib/mostrador/pedido"
import { esPorMetro } from "@/lib/mostrador/rotulos"

const escrita = (n: number) => String(n).replace(".", ",")

interface CantidadProps {
  valor: number
  unidad: string | null
  rotulo: string
  onCambio: (n: number) => void
}

/** Cantidad con − y +; se puede escribir, con coma en lo que se vende por metro. */
export function Cantidad({ valor, unidad, rotulo, onCambio }: CantidadProps) {
  // Lo que se está escribiendo; null = se muestra el valor.
  const [texto, setTexto] = useState<string | null>(null)
  const invalida = texto !== null && leerCantidad(texto, unidad) === null

  function escribir(t: string) {
    setTexto(t)
    const n = leerCantidad(t, unidad)
    if (n !== null) onCambio(n)
  }
  function mover(n: number) {
    setTexto(null)
    onCambio(Math.round(n * 100) / 100)
  }

  return (
    <div
      role="group"
      aria-label={rotulo}
      className="inline-flex h-11 shrink-0 items-center rounded-lg"
      style={{ border: `1px solid ${invalida ? "var(--red)" : "var(--border-strong)"}`, background: "var(--card)" }}
    >
      <button type="button" aria-label="Restar" disabled={valor <= 1} onClick={() => mover(Math.max(1, valor - 1))} className="flex h-full w-11 items-center justify-center disabled:opacity-35">
        <Minus size={18} aria-hidden />
      </button>
      <input
        aria-label={rotulo}
        aria-invalid={invalida || undefined}
        inputMode={admiteDecimales(unidad) ? "decimal" : "numeric"}
        value={texto ?? escrita(valor)}
        onChange={(e) => escribir(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={() => setTexto(null)}
        className="h-full w-14 bg-transparent text-center text-base font-medium tabular-nums outline-offset-[-2px]"
      />
      {esPorMetro(unidad) && <span aria-hidden className="-ml-1 pr-1 text-sm" style={{ color: "var(--ink-soft)" }}>m</span>}
      <button type="button" aria-label="Sumar" disabled={valor + 1 > MAX_CANTIDAD} onClick={() => mover(valor + 1)} className="flex h-full w-11 items-center justify-center disabled:opacity-35">
        <Plus size={18} aria-hidden />
      </button>
    </div>
  )
}
