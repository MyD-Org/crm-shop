import { ChevronDown } from "lucide-react"

/** Muestra u oculta los precios que no son para el cliente. */
export function VerListas({ abiertas, onCambio }: { abiertas: boolean; onCambio: (si: boolean) => void }) {
  return (
    <button
      type="button"
      aria-expanded={abiertas}
      onClick={() => onCambio(!abiertas)}
      className="flex min-h-11 w-full items-center justify-center gap-1.5 px-4 text-sm font-medium"
      style={{ borderTop: "1px solid var(--border)", color: "var(--blue)" }}
    >
      {abiertas ? "Ocultar listas de precios" : "Ver listas de precios"}
      <ChevronDown size={16} aria-hidden className="transition-transform motion-reduce:transition-none" style={{ transform: abiertas ? "rotate(180deg)" : undefined }} />
    </button>
  )
}
