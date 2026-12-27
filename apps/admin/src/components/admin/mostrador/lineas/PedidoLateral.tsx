"use client"

import { Trash2 } from "lucide-react"
import { subtotal, total } from "@/lib/mostrador/pedido"
import { precio } from "@/lib/mostrador/rotulos"
import type { ManejoBorrador } from "../borrador"
import { Cantidad } from "../Cantidad"
import { Foto } from "../Foto"
import estilos from "./linea.module.css"
import { Panel } from "./Panel"

/** El pedido a precio de lista: los demás precios se eligen en el Mostrador, no delante del cliente. */
export function PedidoLateral({ manejo, onSeguir, onCerrar }: { manejo: ManejoBorrador; onSeguir: () => void; onCerrar: () => void }) {
  const renglones = manejo.borrador?.renglones ?? []
  return (
    <Panel
      titulo="Pedido"
      onCerrar={onCerrar}
      pie={renglones.length > 0 && (
        <div className="flex flex-col gap-3">
          <p className="flex items-baseline justify-between"><span>Total</span><b className={`${estilos.titulo} text-2xl font-semibold tabular-nums`}>{precio(total(renglones, "lista"))}</b></p>
          <button type="button" onClick={onSeguir} className={`${estilos.boton} h-12 rounded-lg bg-[#16191d] px-4 font-semibold text-white`}>Ir al pedido</button>
        </div>
      )}
    >
      <h2 className={`${estilos.titulo} px-6 pt-6 pb-3 text-2xl font-semibold`}>Pedido</h2>
      {renglones.length === 0 ? (
        <p className="px-6 pb-8" style={{ color: "var(--ink-soft)" }}>Todavía no hay productos. Elija uno y toque «Agregar al pedido».</p>
      ) : (
        <ul className="flex flex-col px-6 pb-6">
          {renglones.map((r) => (
            <li key={r.id} className="flex gap-4 border-b py-4 last:border-0" style={{ borderColor: "var(--border)" }}>
              <Foto url={r.fotoUrl} lado={64} />
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <p className="text-sm leading-snug font-medium">{r.nombre}</p>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Cantidad valor={r.cantidad} unidad={r.unidad} rotulo={`Cantidad de ${r.nombre}`} onCambio={(n) => manejo.cantidad(r.id, n)} />
                  <button type="button" aria-label={`Quitar ${r.nombre}`} onClick={() => manejo.quitar(r.id)} className="flex h-11 w-11 items-center justify-center rounded-lg" style={{ color: "var(--ink-soft)" }}><Trash2 size={18} aria-hidden /></button>
                  <span className="ml-auto font-semibold tabular-nums">{precio(subtotal(r, "lista"))}</span>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}
