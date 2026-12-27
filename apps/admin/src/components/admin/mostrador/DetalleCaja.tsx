import { useEffect, useRef, useState } from "react"
import { Barcode, Check, ChevronRight, Copy } from "lucide-react"
import { Alert, Badge, Button, Dialog, useToast } from "@myd-org/ui"
import type { ClienteMostrador } from "@/lib/mostrador/clientes"
import type { PapelLista } from "@/lib/mostrador/config"
import { subtotal, textoCompartir, tituloPedido, total, type PedidoMostrador, type RenglonPedido } from "@/lib/mostrador/pedido"
import { cantidadTexto, porUnidad, precio } from "@/lib/mostrador/rotulos"
import { cambiarCliente, cambiarEstado } from "./api"
import type { ManejoBorrador } from "./borrador"
import { ClienteDelPedido, ID_CLIENTE } from "./ClienteDelPedido"
import { CodigoBarras } from "./CodigoBarras"
import { Compartir } from "./Compartir"
import { ElegirCliente } from "./ElegirCliente"
import { FichaPedido, idRenglon } from "./FichaPedido"
import { MediosDePago } from "./MediosDePago"
import { useSubvista } from "./subvista"

const SUAVE = { color: "var(--ink-soft)" }

interface RenglonProps {
  r: RenglonPedido
  medio: PapelLista
  /** Con el código de barras a la vista. */
  abierto: boolean
  onAbrir: () => void
  onVer: () => void
}

function Renglon({ r, medio, abierto, onAbrir, onVer }: RenglonProps) {
  const { toast } = useToast()
  // Queda marcado: en un pedido largo se ve por dónde va.
  const [copiado, setCopiado] = useState(false)
  const lectura = r.barras ?? r.codigo

  async function copiar() {
    try {
      await navigator.clipboard.writeText(r.codigo ?? "")
      setCopiado(true)
    } catch {
      toast({ title: "No se pudo copiar", tone: "danger" })
    }
  }

  return (
    <li className="flex flex-col gap-2 py-3" style={{ borderTop: "1px solid var(--border)" }}>
      <div className="flex items-start justify-between gap-4">
        <button type="button" id={idRenglon(r.id)} aria-label={`Ver ${r.nombre}`} onClick={onVer} className="min-h-11 min-w-0 text-left font-medium leading-snug break-words">
          <span className="font-bold tabular-nums">{cantidadTexto(r.cantidad, r.unidad)}</span> · {r.nombre}
          <ChevronRight size={16} aria-hidden className="ml-0.5 inline-block align-text-bottom" style={SUAVE} />
        </button>
        <p className="shrink-0 text-right">
          <span className="block font-semibold tabular-nums">{precio(subtotal(r, medio))}</span>
          {r.cantidad !== 1 && <span className="block text-sm tabular-nums" style={SUAVE}>{precio(r.precios[medio])} {porUnidad(r.unidad)}</span>}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {r.codigo ? (
          <button
            type="button"
            onClick={copiar}
            aria-label={`Copiar el código ${r.codigo}`}
            className="flex min-h-11 min-w-0 items-center gap-2 rounded-lg px-3 text-left font-mono text-sm font-semibold break-all"
            style={{ border: "1px solid var(--border-strong)", background: copiado ? "var(--green-soft)" : undefined }}
          >
            {copiado ? <Check size={16} aria-hidden className="shrink-0" style={{ color: "var(--green)" }} /> : <Copy size={16} aria-hidden className="shrink-0" />}
            {r.codigo}
          </button>
        ) : (
          <span className="text-sm" style={SUAVE}>Sin código</span>
        )}
        {lectura && (
          <Button variant="ghost" aria-expanded={abierto} onClick={onAbrir} className="h-11">
            <Barcode size={18} aria-hidden /> Código de barras
          </Button>
        )}
      </div>
      {abierto && lectura && <CodigoBarras codigo={lectura} />}
    </li>
  )
}

interface DetalleCajaProps {
  p: PedidoMostrador
  sucursal: string
  manejo: ManejoBorrador
  onCambio: (p: PedidoMostrador) => void
  /** Cambió sólo el cliente: sigue siendo el mismo pedido en pantalla. */
  onCliente: (p: PedidoMostrador) => void
  /** Otra persona lo cambió: hay que volver a leer la lista. */
  onConflicto: () => void
  onModificar: () => void
}

/** Un pedido en la caja. El cobro y la factura se hacen en Alegra: acá sólo se marca. */
export function DetalleCaja({ p, sucursal, manejo, onCambio, onCliente, onConflicto, onModificar }: DetalleCajaProps) {
  const [medio, setMedio] = useState<PapelLista>(p.medio)
  // De a uno: con varios en pantalla el lector puede tomar el de al lado.
  const [barras, setBarras] = useState<string | null>(null)
  const [guardando, setGuardando] = useState<"cobrado" | "anulado" | "en_caja" | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reemplazar, setReemplazar] = useState(false)
  const [cliente, setCliente] = useState<{ guardando: boolean; error: string | null }>({ guardando: false, error: null })
  const { producto, eligiendo, abrir, cerrar } = useSubvista("caja")
  const abierto = p.estado === "en_caja"

  // Mientras se guarda, los botones del cliente se desactivan y pierden el foco: al terminar vuelve.
  const guardabaCliente = useRef(false)
  useEffect(() => {
    if (guardabaCliente.current && !cliente.guardando && document.activeElement === document.body) {
      document.getElementById(ID_CLIENTE)?.focus({ preventScroll: true })
    }
    guardabaCliente.current = cliente.guardando
  }, [cliente.guardando])

  async function cambiar(cambio: Parameters<typeof cambiarEstado>[2]) {
    setGuardando(cambio.estado)
    setError(null)
    const r = await cambiarEstado(sucursal, p, cambio)
    setGuardando(null)
    if (r.ok) return onCambio(r.pedido)
    setError(r.error)
    if (r.code === "conflicto" || r.code === "not_found") onConflicto()
  }

  async function ponerCliente(c: ClienteMostrador | null) {
    setCliente({ guardando: true, error: null })
    const r = await cambiarCliente(sucursal, p, c?.id ?? null)
    setCliente({ guardando: false, error: r.ok ? null : r.error })
    if (r.ok) return onCliente(r.pedido)
    if (r.code === "conflicto" || r.code === "not_found") onConflicto()
  }

  function modificar(seguro: boolean) {
    if (!seguro && manejo.borrador && manejo.borrador.id !== p.id) return setReemplazar(true)
    manejo.modificar(p)
    onModificar()
  }

  const encima = producto ? (
    <FichaPedido id={producto} sucursal={sucursal} onVolver={cerrar} />
  ) : eligiendo && abierto ? (
    <ElegirCliente sucursal={sucursal} onElegir={(c) => { cerrar(); void ponerCliente(c) }} onVolver={cerrar} />
  ) : null

  // El pedido sigue montado debajo: conserva los códigos copiados y el medio de pago elegido.
  return (
    <>
      {encima}
      <article className={`flex-col gap-4 rounded-xl p-4 ${encima ? "hidden" : "flex"}`} style={{ background: "var(--card)", border: "1px solid var(--border)" }}>
        <header className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-xl font-semibold break-words">{tituloPedido(p)}</h2>
            <p className="text-sm" style={SUAVE}>{p.vendedor ? `Lo armó ${p.vendedor}` : "Sin vendedor"}</p>
          </div>
          {!abierto && <Badge tone={p.estado === "cobrado" ? "success" : "neutral"}>{p.estado === "cobrado" ? "Cobrado" : "Quitado de la caja"}</Badge>}
        </header>

        <ClienteDelPedido
          cliente={p.cliente}
          guardando={cliente.guardando}
          {...(abierto && { onElegir: () => abrir("cliente", "1", ID_CLIENTE), onQuitar: () => ponerCliente(null) })}
        />
        {cliente.error && <Alert tone="danger">{cliente.error}</Alert>}

        <ul>
          {p.renglones.map((r) => (
            <Renglon
              key={r.id}
              r={r}
              medio={medio}
              abierto={barras === r.id}
              onAbrir={() => setBarras(barras === r.id ? null : r.id)}
              onVer={() => abrir("p", r.id, idRenglon(r.id))}
            />
          ))}
        </ul>

        {abierto ? (
          <MediosDePago renglones={p.renglones} medio={medio} onCambio={setMedio} />
        ) : (
          <p className="flex items-baseline justify-between gap-3 text-lg">Total <b className="text-2xl tabular-nums">{precio(total(p.renglones, p.medio))}</b></p>
        )}

        {error && <Alert tone="danger">{error}</Alert>}
        {abierto ? (
          <>
            <Button onClick={() => cambiar({ estado: "cobrado", medio })} loading={guardando === "cobrado"} disabled={guardando !== null} className="h-12 text-base">
              Marcar como cobrado
            </Button>
            <p className="-mt-2 text-sm" style={SUAVE}>El cobro y la factura se hacen en Alegra, como siempre.</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => modificar(false)} className="h-11 flex-1">Modificar</Button>
              <Button variant="secondary" onClick={() => cambiar({ estado: "anulado" })} loading={guardando === "anulado"} disabled={guardando !== null} className="h-11 flex-1">
                Quitar de la caja
              </Button>
            </div>
          </>
        ) : (
          <Button variant="secondary" onClick={() => cambiar({ estado: "en_caja" })} loading={guardando === "en_caja"} className="h-11">Volver a la caja</Button>
        )}
        <Compartir texto={textoCompartir({ titulo: tituloPedido(p), medio, renglones: p.renglones })} mayorista={medio === "mayorista"} />

        <Dialog
          open={reemplazar}
          onOpenChange={setReemplazar}
          title="Hay un pedido sin enviar"
          description="Si modifica este pedido, se pierde el que está armando en este dispositivo."
          footer={
            <>
              <Button variant="secondary" onClick={() => setReemplazar(false)}>Cancelar</Button>
              <Button onClick={() => modificar(true)}>Modificar este pedido</Button>
            </>
          }
        />
      </article>
    </>
  )
}
