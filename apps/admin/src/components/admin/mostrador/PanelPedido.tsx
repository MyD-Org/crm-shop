"use client"

import { useEffect, useState } from "react"
import { useSearchParams } from "next/navigation"
import { ChevronDown, CircleCheck, Trash2 } from "lucide-react"
import { Alert, Button, EmptyState } from "@myd-org/ui"
import { subtotal, textoCompartir, tituloPedido, total, type EstadoPedido, type PedidoMostrador } from "@/lib/mostrador/pedido"
import { cantidadTexto, porUnidad, precio } from "@/lib/mostrador/rotulos"
import { cotizar } from "./api"
import { datosDe, type Borrador, type ManejoBorrador } from "./borrador"
import { Cantidad } from "./Cantidad"
import { ClienteDelPedido, ID_CLIENTE } from "./ClienteDelPedido"
import { Compartir } from "./Compartir"
import { ElegirCliente } from "./ElegirCliente"
import { FichaPedido, idRenglon, NombreRenglon } from "./FichaPedido"
import { Foto } from "./Foto"
import { MediosDePago } from "./MediosDePago"
import { usePedidos } from "./pedidos"
import { PedidosAbiertos } from "./PedidosAbiertos"
import type { SesionPedido } from "./sesion"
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
  sesion: SesionPedido
  onBuscar: () => void
  /** Después de enviar uno: a buscar, de cero. */
  onOtro: () => void
}

export function PanelPedido({ sucursal, manejo, sesion, onBuscar, onOtro }: PanelPedidoProps) {
  const [enviado, setEnviado] = useState<PedidoMostrador | null>(null)
  const [verOtros, setVerOtros] = useState(false)
  // El que se acaba de descartar, hasta que la lista se vuelva a leer.
  const [descartado, setDescartado] = useState<string | null>(null)
  const params = useSearchParams()
  const { r, releer } = usePedidos(sucursal)
  const b = manejo.borrador
  const abiertos = r?.ok ? r.valor.abiertos : []
  const otros = abiertos.filter((p) => p.id !== b?.id && p.id !== descartado)

  // La lista dice que lo tiene otro dispositivo: se confirma con el servidor antes de avisarlo.
  const ajeno = b !== null && abiertos.some((p) => p.id === b.id && p.toma !== b.toma)
  const { comprobar } = sesion
  const avisado = sesion.perdido !== null
  useEffect(() => {
    if (ajeno && !avisado) void comprobar()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- una vez por cambio en la lista
  }, [ajeno, avisado])

  async function descartar(id: string) {
    setDescartado(id)
    if (!(await sesion.descartar())) setDescartado(null)
    releer()
  }

  if (enviado) return <Enviado p={enviado} onOtro={onOtro} />

  const lista = <PedidosAbiertos pedidos={otros} sesion={sesion} onSeguido={() => { setVerOtros(false); releer() }} />

  if (!b) {
    return (
      <div className="flex flex-col gap-6">
        <EmptyState
          title="Todavía no hay productos en el pedido"
          description="Busque un producto, elija la cantidad y toque «Agregar al pedido»."
          action={<Button onClick={onBuscar}>Buscar productos</Button>}
        />
        {otros.length > 0 && (
          <section aria-label="Pedidos abiertos" className="flex flex-col gap-2">
            <h2 className="text-base font-semibold">Pedidos abiertos ({otros.length})</h2>
            <p className="-mt-1 text-sm" style={SUAVE}>Toque uno para seguirlo en este dispositivo.</p>
            {lista}
          </section>
        )}
      </div>
    )
  }

  const encima = params.has("p") || params.has("cliente")
  return (
    <div className="flex flex-col gap-4">
      {!encima && otros.length > 0 && (
        <section aria-label="Otros pedidos abiertos" className="flex flex-col gap-2">
          <Button variant="secondary" aria-expanded={verOtros} onClick={() => setVerOtros(!verOtros)} className="h-11 sm:self-start">
            Otros pedidos abiertos ({otros.length}) <ChevronDown size={18} aria-hidden className={verOtros ? "rotate-180" : undefined} />
          </Button>
          {verOtros && (
            <>
              <p className="text-sm" style={SUAVE}>Al seguir otro, el que está armando queda en espera.</p>
              {lista}
            </>
          )}
        </section>
      )}
      {sesion.perdido ? (
        <EnOtroLado key={b.toma} perdido={sesion.perdido} sesion={sesion} onCerrar={() => { manejo.vaciar(); releer() }} />
      ) : (
        <Armado key={b.toma} b={b} sucursal={sucursal} manejo={manejo} sesion={sesion} onEnviado={setEnviado} onEnEspera={releer} onDescartar={() => descartar(b.id)} />
      )}
    </div>
  )
}

const DONDE: Record<EstadoPedido, string> = {
  abierto: "Quedó en espera desde otro dispositivo.",
  en_caja: "Ya está en la caja.",
  cobrado: "Ya se cobró.",
  anulado: "Se quitó de la caja.",
  descartado: "Se descartó.",
}

/** El pedido que se armaba acá ya no lo tiene este dispositivo. */
function EnOtroLado({ perdido, sesion, onCerrar }: { perdido: NonNullable<SesionPedido["perdido"]>; sesion: SesionPedido; onCerrar: () => void }) {
  const { pedido: p, sinGuardar } = perdido
  const [siguiendo, setSiguiendo] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function seguir(pedido: PedidoMostrador) {
    setSiguiendo(true)
    const r = await sesion.seguir(pedido)
    setSiguiendo(false)
    if (!r.ok) setError(r.error)
  }

  return (
    <section className="mx-auto flex w-full max-w-lg flex-col gap-4 rounded-xl p-5" style={TARJETA} aria-live="polite">
      <div>
        <h2 className="text-xl font-semibold break-words">{p ? tituloPedido(p) : "Pedido"}</h2>
        <p style={SUAVE}>{p?.tiene ? `Ahora lo está armando ${p.tiene}.` : DONDE[p?.estado ?? "descartado"]}</p>
      </div>
      {sinGuardar && <Alert tone="warning">El último cambio que hizo en este dispositivo no se guardó.</Alert>}
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="flex flex-wrap gap-2">
        {p && (p.estado === "abierto" || p.estado === "en_caja") && (
          <Button variant="secondary" onClick={() => seguir(p)} loading={siguiendo} className="h-11 flex-1">Seguirlo aquí</Button>
        )}
        <Button onClick={onCerrar} disabled={siguiendo} className="h-11 flex-1">Armar otro</Button>
      </div>
    </section>
  )
}

interface ArmadoProps {
  b: Borrador
  sucursal: string
  manejo: ManejoBorrador
  sesion: SesionPedido
  onEnviado: (p: PedidoMostrador) => void
  onEnEspera: () => void
  onDescartar: () => void
}

function Armado({ b, sucursal, manejo, sesion, onEnviado, onEnEspera, onDescartar }: ArmadoProps) {
  const [ocupado, setOcupado] = useState<"enviar" | "espera" | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [faltan, setFaltan] = useState<string[]>([])
  const { producto, eligiendo, abrir, cerrar } = useSubvista("pedido")
  const sinVenta = b.renglones.filter((r) => faltan.includes(r.id))
  const sinTotal = total(b.renglones, b.medio) === null

  // Al abrir el pedido, los precios y el stock de ahora: pudo quedar armado desde ayer.
  useEffect(() => {
    const corte = new AbortController()
    cotizar(datosDe(b).items, sucursal, corte.signal).then((r) => {
      if (!r.ok) return
      manejo.actualizar(r.valor.renglones)
      setFaltan(r.valor.faltan)
    }, () => {})
    return () => corte.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- una vez por pedido abierto
  }, [sucursal])

  async function enviar() {
    setOcupado("enviar")
    setError(null)
    const r = await sesion.enviar()
    setOcupado(null)
    if (!r) return
    if (r.ok) return onEnviado(r.pedido)
    setError(r.error)
    setFaltan(r.faltan)
  }

  async function dejarEnEspera() {
    setOcupado("espera")
    setError(null)
    const r = await sesion.dejarEnEspera()
    setOcupado(null)
    if (r.ok) onEnEspera()
    else setError(r.error)
  }

  if (producto) return <FichaPedido id={producto} sucursal={sucursal} manejo={manejo} onVolver={cerrar} />
  if (eligiendo) return <ElegirCliente sucursal={sucursal} onElegir={(c) => { manejo.cliente(c); cerrar() }} onVolver={cerrar} />

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <section aria-label="Total y envío" className="flex flex-col gap-4 rounded-xl p-4 lg:sticky lg:top-4 lg:order-last" style={TARJETA}>
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-lg font-semibold">{b.numero === null ? "Pedido nuevo" : `Pedido ${b.numero}`}</h2>
          <p className="text-sm" style={SUAVE} role="status">{sesion.guardado ? "Guardado" : sesion.fallo ? "Sin guardar" : "Guardando…"}</p>
        </div>
        <ClienteDelPedido cliente={b.cliente} onElegir={() => abrir("cliente", "1", ID_CLIENTE)} onQuitar={() => manejo.cliente(null)} />
        {!b.cliente && (
          <p className="-mt-2 text-sm" style={SUAVE}>Sin cliente, en la caja se identifica por el número de pedido.</p>
        )}
        <MediosDePago renglones={b.renglones} medio={b.medio} onCambio={manejo.medio} />
        {(error ?? sesion.fallo) && <Alert tone="danger">{error ?? sesion.fallo}</Alert>}
        {!error && !sesion.fallo && (sinVenta.length > 0 || sinTotal) && <Alert tone="warning">Hay productos sin precio o que ya no se venden. Quítelos de la lista para continuar.</Alert>}
        <Button onClick={enviar} loading={ocupado === "enviar"} disabled={ocupado !== null || sinVenta.length > 0 || sinTotal} className="h-12 text-base">
          Enviar a la caja
        </Button>
        <Button variant="secondary" onClick={dejarEnEspera} loading={ocupado === "espera"} disabled={ocupado !== null} className="h-11">
          Dejar en espera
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
                <button type="button" aria-label={`Quitar ${r.nombre}`} onClick={() => (b.renglones.length === 1 ? onDescartar() : manejo.quitar(r.id))} className="-mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center" style={SUAVE}>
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
          <Compartir texto={textoCompartir({ titulo: b.cliente ? `Pedido de ${b.cliente.nombre}` : "Pedido", medio: b.medio, renglones: b.renglones })} mayorista={b.medio === "mayorista"} />
          <Button variant="ghost" onClick={onDescartar}>Descartar el pedido</Button>
        </div>
      </section>
    </div>
  )
}
