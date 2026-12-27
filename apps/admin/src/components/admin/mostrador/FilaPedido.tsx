import { tituloPedido, total, type PedidoMostrador } from "@/lib/mostrador/pedido"
import { precio } from "@/lib/mostrador/rotulos"

const SUAVE = { color: "var(--ink-soft)" }
const ZONA = { timeZone: "America/Argentina/Buenos_Aires" }

const dia = (d: Date) => d.toLocaleDateString("en-GB", { ...ZONA, day: "2-digit", month: "2-digit" })

/** «14:05»; si no es de hoy, con el día: «26/12 14:05». */
function cuando(iso: string): string {
  const d = new Date(iso)
  const hora = d.toLocaleTimeString("en-GB", { ...ZONA, hour: "2-digit", minute: "2-digit" })
  return dia(d) === dia(new Date()) ? hora : `${dia(d)} ${hora}`
}

interface FilaPedidoProps {
  p: PedidoMostrador
  fecha: string
  /** Quién lo armó o quién lo tiene. */
  quien: string | null
  /** Debajo del total. */
  estado?: string
  elegido?: boolean
  onAbrir: () => void
}

export function FilaPedido({ p, fecha, quien, estado, elegido = false, onAbrir }: FilaPedidoProps) {
  const n = p.renglones.length
  return (
    <button
      type="button"
      onClick={onAbrir}
      aria-current={elegido || undefined}
      className="flex w-full items-start justify-between gap-3 rounded-xl p-3 text-left"
      style={{ background: "var(--card)", border: `1px solid ${elegido ? "var(--blue)" : "var(--border)"}` }}
    >
      <span className="min-w-0">
        <span className="block font-medium leading-snug break-words">{tituloPedido(p)}</span>
        <span className="block text-sm" style={SUAVE}>
          {[cuando(fecha), quien, `${n} ${n === 1 ? "producto" : "productos"}`].filter(Boolean).join(" · ")}
        </span>
      </span>
      <span className="shrink-0 text-right">
        <b className="block tabular-nums">{precio(total(p.renglones, p.medio))}</b>
        {estado && <span className="block text-sm" style={SUAVE}>{estado}</span>}
      </span>
    </button>
  )
}
