"use client"

import { useEffect, useState } from "react"
import { CircleCheck, Trash2 } from "lucide-react"
import { Alert, Button, EmptyState, Field, Input } from "@myd-org/ui"
import { MAX_NOMBRE, subtotal, textoCompartir, tituloPedido, total, type PedidoMostrador } from "@/lib/mostrador/pedido"
import { cantidadTexto, porUnidad, precio } from "@/lib/mostrador/rotulos"
import { cotizar, enviarPedido, modificarPedido } from "./api"
import type { Borrador, ManejoBorrador } from "./borrador"
import { Cantidad } from "./Cantidad"
import { ClienteDelPedido, ID_CLIENTE } from "./ClienteDelPedido"
import { Compartir } from "./Compartir"
import { ElegirCliente } from "./ElegirCliente"
import { FichaPedido, idRenglon, NombreRenglon } from "./FichaPedido"
import { Foto } from "./Foto"
import { MediosDePago } from "./MediosDePago"
import { useSubvista } from "./subvista"

const SUAVE = { color: "var(--ink-soft)" }
const TARJETA = { background: "var(--card)", border: "1px solid var(--border)" }

function Enviado({ p, onOtro }: { p: PedidoMostrador; onOtro: () => void }) {
  return (
    <section className="mx-auto flex w-full max-w-lg flex-col gap-4 rounded-xl p-5" style={TARJETA} aria-live="polite">
      <div className="flex items-start gap-3">
        <CircleCheck size={28} aria-hidden className="shrink-0" style={{ color: "var(--green)" }} />
        <div className="min-w-0">
          <h2 className="text-xl font-semibold break-words">{tituloPedido(p)}</h2>
          <p style={SUAVE}>Ya está en la caja, con un total de <b style={{ color: "var(--ink)" }}>{precio(total(p.renglones, p.medio))}</b>.</p>
        </div>
      </div>
      <Compartir texto={textoCompartir({ titulo: tituloPedido(p), medio: p.medio, renglones: p.renglones })} mayorista={p.medio === "mayorista"} />
      <Button onClick={onOtro} className="h-11">Armar otro pedido</Button>
    </section>
  )
}

interface PanelPedidoProps {
  sucursal: string
  manejo: ManejoBorrador
  onBuscar: () => void
  /** Después de enviar uno: a buscar, de cero. */
  onOtro: () => void
}

export function PanelPedido({ sucursal, manejo, onBuscar, onOtro }: PanelPedidoProps) {
  const [enviado, setEnviado] = useState<PedidoMostrador | null>(null)
  if (enviado) return <Enviado p={enviado} onOtro={onOtro} />
  if (!manejo.borrador) {
    return (
      <EmptyState
        title="Todavía no hay productos en el pedido"
        description="Busque un producto, elija la cantidad y toque «Agregar al pedido»."
        action={<Button onClick={onBuscar}>Buscar productos</Button>}
      />
    )
  }
  return <Armado key={manejo.borrador.id} b={manejo.borrador} sucursal={sucursal} manejo={manejo} onEnviado={setEnviado} />
}

function Armado({ b, sucursal, manejo, onEnviado }: { b: Borrador; sucursal: string; manejo: ManejoBorrador; onEnviado: (p: PedidoMostrador) => void }) {
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [faltan, setFaltan] = useState<string[]>([])
  const { producto, eligiendo, abrir, cerrar } = useSubvista("pedido")
  const items = b.renglones.map(({ id, cantidad }) => ({ id, cantidad }))
  const sinVenta = b.renglones.filter((r) => faltan.includes(r.id))
  const quien = b.cliente?.nombre ?? b.nombre.trim()
  const sinTotal = total(b.renglones, b.medio) === null

  // Al abrir el pedido, los precios y el stock de ahora: pudo quedar armado desde ayer.
  useEffect(() => {
    const corte = new AbortController()
    cotizar(items, sucursal, corte.signal).then((r) => {
      if (!r.ok) return
      manejo.actualizar(r.valor.renglones)
      setFaltan(r.valor.faltan)
    }, () => {})
    return () => corte.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- una vez por pedido abierto
  }, [sucursal])

  async function enviar() {
    setEnviando(true)
    setError(null)
    const datos = { nombre: b.cliente ? "" : b.nombre, cliente: b.cliente?.id ?? null, medio: b.medio, items }
    const r = b.editando
      ? await modificarPedido(sucursal, b.id, b.editando.version, datos)
      : await enviarPedido(sucursal, b.id, datos)
    setEnviando(false)
    if (r.ok) {
      onEnviado(r.pedido)
      manejo.vaciar()
      return
    }
    setError(r.error)
    setFaltan(r.faltan)
  }

  if (producto) return <FichaPedido id={producto} sucursal={sucursal} manejo={manejo} onVolver={cerrar} />
  if (eligiendo) return <ElegirCliente sucursal={sucursal} onElegir={(c) => { manejo.cliente(c); cerrar() }} onVolver={cerrar} />

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <section aria-label="Total y envío" className="flex flex-col gap-4 rounded-xl p-4 lg:sticky lg:top-4 lg:order-last" style={TARJETA}>
        {b.editando && <Alert tone="neutral">Está modificando el pedido {b.editando.numero}, que ya está en la caja.</Alert>}
        <ClienteDelPedido cliente={b.cliente} onElegir={() => abrir("cliente", "1", ID_CLIENTE)} onQuitar={() => manejo.cliente(null)} />
        {!b.cliente && (
          <Field label="O un nombre para la caja (opcional)">
            <Input value={b.nombre} maxLength={MAX_NOMBRE} autoComplete="off" placeholder="Por ejemplo: Juan, cables" onChange={(e) => manejo.nombre(e.target.value)} />
          </Field>
        )}
        <MediosDePago renglones={b.renglones} medio={b.medio} onCambio={manejo.medio} />
        {error && <Alert tone="danger">{error}</Alert>}
        {!error && (sinVenta.length > 0 || sinTotal) && <Alert tone="warning">Hay productos sin precio o que ya no se venden. Quítelos de la lista para continuar.</Alert>}
        <Button onClick={enviar} loading={enviando} disabled={sinVenta.length > 0 || sinTotal} className="h-12 text-base">
          {b.editando ? "Guardar los cambios" : "Enviar a la caja"}
        </Button>
      </section>

      <section aria-label="Productos del pedido" className="flex min-w-0 flex-col gap-2">
        <h2 className="text-base font-semibold">Productos ({b.renglones.length})</h2>
        <ul className="flex flex-col gap-2">
          {b.renglones.map((r) => (
            <li key={r.id} className="flex flex-col gap-3 rounded-xl p-3" style={{ ...TARJETA, borderColor: faltan.includes(r.id) ? "var(--red)" : "var(--border)" }}>
              <div className="flex gap-3">
                <button type="button" id={idRenglon(r.id)} aria-label={`Ver ${r.nombre}`} onClick={() => abrir("p", r.id, idRenglon(r.id))} className="flex min-w-0 flex-1 gap-3 text-left">
                  <Foto url={r.fotoUrl} lado={48} />
                  <NombreRenglon r={r} />
                </button>
                <button type="button" aria-label={`Quitar ${r.nombre}`} onClick={() => manejo.quitar(r.id)} className="-mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center" style={SUAVE}>
                  <Trash2 size={18} aria-hidden />
                </button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <Cantidad valor={r.cantidad} unidad={r.unidad} rotulo={`Cantidad de ${r.nombre}`} onCambio={(n) => manejo.cantidad(r.id, n)} />
                <p className="text-right">
                  <span className="block text-lg font-semibold tabular-nums">{precio(subtotal(r, b.medio))}</span>
                  <span className="block text-sm tabular-nums" style={SUAVE}>{precio(r.precios[b.medio])} {porUnidad(r.unidad)}</span>
                </p>
              </div>
              {faltan.includes(r.id) ? (
                <p className="text-sm" style={{ color: "var(--red)" }}>Ya no se puede vender o quedó sin precio. Quítelo para continuar.</p>
              ) : r.stock !== null && r.cantidad > r.stock ? (
                <p className="text-sm" style={{ color: "var(--amber)" }}>
                  {r.stock > 0 ? `En stock hay ${cantidadTexto(r.stock, r.unidad)}.` : "Figura sin stock."}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
        <div className="mt-2 flex flex-col gap-2">
          <Compartir texto={textoCompartir({ titulo: quien ? `Pedido de ${quien}` : "Pedido", medio: b.medio, renglones: b.renglones })} mayorista={b.medio === "mayorista"} />
          <Button variant="ghost" onClick={manejo.vaciar}>{b.editando ? "Descartar los cambios" : "Vaciar el pedido"}</Button>
        </div>
      </section>
    </div>
  )
}
