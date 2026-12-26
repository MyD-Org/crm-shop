import { formatNombreProducto } from "@/lib/formato-nombre"
import { esPorMetro, porcentaje, precio, stockTexto } from "@/lib/mostrador/rotulos"
import type { ProductoMostrador } from "@/lib/mostrador/repo"
import { Foto } from "./Foto"

/** Id del botón de cada producto: para volver a él al cerrar la ficha. */
export const idFila = (id: string) => `mostrador-${id}`

const SUAVE = { color: "var(--ink-soft)" }

function Fila({ p, elegido, onAbrir }: { p: ProductoMostrador; elegido: boolean; onAbrir: (id: string) => void }) {
  const l2 = p.precios.transferenciaDebito
  return (
    <button
      type="button"
      id={idFila(p.id)}
      onClick={() => onAbrir(p.id)}
      aria-current={elegido || undefined}
      className="flex w-full gap-3 rounded-xl p-3 text-left"
      style={{ background: "var(--card)", border: `1px solid ${elegido ? "var(--blue)" : "var(--border)"}` }}
    >
      <Foto url={p.fotoUrl} lado={64} />
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-base font-medium leading-snug break-words">
          {formatNombreProducto(p.nombre, p.marca)}
          {p.variante && <span style={SUAVE}> · {p.variante}</span>}
        </span>
        <span className="text-sm break-words" style={SUAVE}>{[p.codigo, p.marca].filter(Boolean).join(" · ")}</span>
        <span className="flex flex-wrap items-baseline justify-between gap-x-3">
          <span className="whitespace-nowrap">
            <b className="text-lg">{precio(p.precios.lista)}</b>
            {esPorMetro(p.unidad) && p.precios.lista !== null && <span className="text-sm" style={SUAVE}> por metro</span>}
          </span>
          <span className="whitespace-nowrap text-sm" style={p.stock !== null && p.stock > 0 ? undefined : SUAVE}>
            Stock: <b>{stockTexto(p.stock, p.unidad)}</b>
          </span>
        </span>
        {l2 && (
          <span className="text-sm">
            Transf. o débito <b className="whitespace-nowrap">{precio(l2.monto)}</b>{" "}
            {l2.descuentoPct !== null && <span className="whitespace-nowrap" style={SUAVE}>{porcentaje(l2.descuentoPct)}</span>}
          </span>
        )}
      </span>
    </button>
  )
}

export function ListaProductos({ items, elegido, onAbrir }: { items: ProductoMostrador[]; elegido: string | null; onAbrir: (id: string) => void }) {
  return (
    <ul className="flex flex-col gap-2">
      {items.map((p) => (
        <li key={p.id}>
          <Fila p={p} elegido={p.id === elegido} onAbrir={onAbrir} />
        </li>
      ))}
    </ul>
  )
}
