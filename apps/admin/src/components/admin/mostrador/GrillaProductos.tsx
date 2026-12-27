import { Package } from "lucide-react"
import { formatNombreProducto } from "@/lib/formato-nombre"
import { esPorMetro, precio, stockTexto } from "@/lib/mostrador/rotulos"
import type { ProductoMostrador } from "@/lib/mostrador/repo"
import { idFila } from "./ListaProductos"

const SUAVE = { color: "var(--ink-soft)" }

function Tarjeta({ p, elegido, onAbrir }: { p: ProductoMostrador; elegido: boolean; onAbrir: (id: string) => void }) {
  const hay = p.stock !== null && p.stock > 0
  return (
    <button
      type="button"
      id={idFila(p.id)}
      onClick={() => onAbrir(p.id)}
      aria-current={elegido || undefined}
      className="flex h-full w-full flex-col overflow-hidden rounded-xl text-left"
      style={{ background: "var(--card)", border: `1px solid ${elegido ? "var(--blue)" : "var(--border)"}` }}
    >
      <span className="relative flex aspect-square w-full items-center justify-center bg-white" style={{ color: "var(--ink-faint)" }}>
        {p.fotoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- el host es R2, fuera de los dominios de next/image
          <img src={p.fotoUrl} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-contain p-2" />
        ) : <Package size={40} strokeWidth={1.4} aria-hidden />}
      </span>
      <span className="flex flex-1 flex-col gap-1 p-3">
        <span className="line-clamp-3 text-sm font-medium leading-snug break-words">
          {formatNombreProducto(p.nombre, p.marca)}
          {p.variante && <span style={SUAVE}> · {p.variante}</span>}
        </span>
        {p.marca && <span className="text-sm break-words" style={SUAVE}>{p.marca}</span>}
        <span className="mt-auto pt-1">
          <b className="text-base">{precio(p.precios.lista)}</b>
          {esPorMetro(p.unidad) && p.precios.lista !== null && <span className="text-sm" style={SUAVE}> por metro</span>}
        </span>
        <span className="text-sm" style={hay ? undefined : SUAVE}>Stock: <b>{stockTexto(p.stock, p.unidad)}</b></span>
      </span>
    </button>
  )
}

/** Con la ficha abierta al lado, la grilla se angosta. */
export function GrillaProductos({ items, elegido, onAbrir }: { items: ProductoMostrador[]; elegido: string | null; onAbrir: (id: string) => void }) {
  return (
    <ul className={`grid grid-cols-2 gap-3 sm:grid-cols-3 ${elegido ? "" : "lg:grid-cols-5"}`}>
      {items.map((p) => <li key={p.id} className="[contain-intrinsic-size:auto_20rem] [content-visibility:auto]"><Tarjeta p={p} elegido={p.id === elegido} onAbrir={onAbrir} /></li>)}
    </ul>
  )
}
