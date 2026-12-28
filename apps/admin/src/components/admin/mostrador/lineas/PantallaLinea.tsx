"use client"

// El catálogo de una línea a pantalla completa, para mostrárselo al cliente en la tablet. Todo lo que
// se ve sale de la línea; acá sólo se decide qué parte está abierta. La dirección guarda dónde se está:
// el botón Atrás vuelve de a un paso y se puede compartir un lugar.

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import dynamic from "next/dynamic"
import { Figtree, Sora } from "next/font/google"
import { useSearchParams } from "next/navigation"
import { ShoppingCart, X } from "lucide-react"
import { Spinner } from "@myd-org/ui"
import { dondeEsta } from "@/lib/mostrador/lineas"
import type { LineaConProductos } from "@/lib/mostrador/lineas-repo"
import type { ProductoMostrador } from "@/lib/mostrador/repo"
import { leerLinea, type Respuesta } from "../api"
import { AvisoFalla } from "../AvisoFalla"
import type { ManejoBorrador } from "../borrador"
import { FichaFamilia } from "./FichaFamilia"
import estilos from "./linea.module.css"
import type { LuzPedida } from "./riel/Armador"
import { PedidoLateral } from "./PedidoLateral"
import { VistaEscenas, type Seccion } from "./VistaEscenas"
import { VistaProductos } from "./VistaProductos"

const titulo = Sora({ subsets: ["latin"], weight: ["600"], variable: "--linea-titulo", display: "swap" })
const texto = Figtree({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--linea-texto", display: "swap" })

const Armador = dynamic(() => import("./riel/Armador").then((m) => m.Armador), {
  ssr: false,
  loading: () => <Cargando que="Preparando el armador" />,
})

export const LINEA = "linea"
export const urlLinea = (slug: string) => `?${new URLSearchParams({ ver: LINEA, linea: slug })}`

function Cargando({ que }: { que: string }) {
  return <div role="status" className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-white/70"><Spinner /> {que}…</div>
}

interface PantallaLineaProps {
  slug: string
  sucursal: string
  manejo: ManejoBorrador
  /** El pedido lo sigue otro dispositivo: no se le puede agregar nada. */
  bloqueado: boolean
  onVerPedido: () => void
  onCerrar: () => void
}

export function PantallaLinea({ slug, sucursal, manejo, bloqueado, onVerPedido, onCerrar }: PantallaLineaProps) {
  const dialogo = useRef<HTMLDialogElement>(null)
  const params = useSearchParams()
  const [r, setR] = useState<Respuesta<LineaConProductos> | null>(null)
  const [intento, setIntento] = useState(0)

  useEffect(() => {
    const d = dialogo.current
    if (d && !d.open) d.showModal()
    return () => d?.close()
  }, [])

  useEffect(() => {
    const corte = new AbortController()
    leerLinea(slug, sucursal, corte.signal).then(setR, () => {})
    return () => corte.abort()
  }, [slug, sucursal, intento])

  // Cuántos pasos se dieron acá adentro: cerrar algo vuelve atrás en vez de sumar otro paso.
  const pasos = useRef(0)
  useEffect(() => {
    const alVolver = () => { pasos.current = Math.max(0, pasos.current - 1) }
    window.addEventListener("popstate", alVolver)
    return () => window.removeEventListener("popstate", alVolver)
  }, [])
  const ir = useCallback((cambios: Record<string, string | null>) => {
    const p = new URLSearchParams(window.location.search)
    for (const [k, v] of Object.entries(cambios)) {
      if (v === null) p.delete(k)
      else p.set(k, v)
    }
    if (`?${p}` === window.location.search) return
    pasos.current += 1
    window.history.pushState(null, "", `?${p}`)
  }, [])
  const cerrarCapa = useCallback((clave: string) => {
    if (pasos.current > 0) return window.history.back()
    const p = new URLSearchParams(window.location.search)
    p.delete(clave)
    window.history.replaceState(null, "", `?${p}`)
  }, [])

  // Una luz elegida en su ficha viaja al armador.
  const [luzPedida, setLuzPedida] = useState<LuzPedida | null>(null)

  const datos = r?.ok ? r.valor : null
  const porId = useMemo(() => new Map((datos?.productos ?? []).map((p) => [p.id, p])), [datos])
  const renglones = manejo.borrador?.renglones ?? []

  function agregar(p: ProductoMostrador, cantidad: number): string | null {
    if (bloqueado) return "El pedido cambió en otro dispositivo. Ábralo para seguir."
    return manejo.agregar(p, cantidad) ? null : "El pedido llegó al máximo de productos."
  }

  const linea = datos?.linea
  const secciones: Seccion[] = linea ? [
    ...(linea.escenas.length > 0 ? [{ id: "escenas", nombre: linea.rotuloEscenas }] : []),
    { id: "productos", nombre: "Productos" },
    ...(linea.configurador ? [{ id: "riel", nombre: linea.configurador.titulo }] : []),
  ] : []
  const pedida = params.get("s")
  const seccion = secciones.some((s) => s.id === pedida) ? pedida : null
  const familia = linea?.familias.find((f) => f.id === params.get("f"))
  const verPedido = params.get("pedido") !== null
  const abrirSeccion = (id: string | null) => ir({ s: id, e: null, g: null, f: null, pedido: null })
  const abrirEscena = (id: string) => ir({ s: "escenas", e: id, g: null, f: null })
  /** Con `producto` abre justo esa variante. */
  const abrirFamilia = (id: string, producto?: string) => ir({ f: id, v: producto ?? null })
  const variante = params.get("v")
  /** Cierra lo último que se abrió; false si ya no queda nada y se sale del catálogo. */
  function retroceder(): boolean {
    if (verPedido) cerrarCapa("pedido")
    else if (familia) cerrarCapa("f")
    else if (seccion) abrirSeccion(null)
    else {
      onCerrar()
      return false
    }
    return true
  }

  return (
    <dialog
      ref={dialogo}
      aria-label={linea ? `Catálogo ${linea.nombre}` : "Catálogo"}
      onCancel={(e) => {
        if (!e.cancelable) return
        e.preventDefault()
        retroceder()
      }}
      // El navegador puede cerrarlo sin preguntar (Escape dos veces, o Atrás en Android): es un paso atrás más.
      onClose={(e) => {
        if (e.target !== e.currentTarget || e.currentTarget.open || !e.currentTarget.isConnected) return
        if (retroceder()) e.currentTarget.showModal()
      }}
      className={`${titulo.variable} ${texto.variable} ${estilos.pantalla} fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden border-0 p-0`}
    >
      <div className="flex h-full flex-col">
        <header className={`${seccion === "productos" ? "bg-[#0a0a0c]" : "absolute inset-x-0 top-0 bg-gradient-to-b from-black/75 to-transparent"} z-30 flex flex-wrap items-center gap-x-4 gap-y-2 px-4 pb-3 md:flex-nowrap md:px-7`} style={{ paddingTop: "calc(0.9rem + env(safe-area-inset-top))" }}>
          <button type="button" aria-label="Volver al Mostrador" onClick={onCerrar} className={`${estilos.boton} ${estilos.vidrio} flex h-12 w-12 shrink-0 items-center justify-center rounded-full`}>
            <X size={20} aria-hidden />
          </button>
          {linea && (
            <>
              <button type="button" onClick={() => abrirSeccion(null)} aria-label={`${linea.nombre}, inicio`} className="flex h-12 min-w-0 items-center">
                {linea.logo
                  // eslint-disable-next-line @next/next/no-img-element -- el host es R2, fuera de los dominios de next/image
                  ? <img src={linea.logo.src} alt={linea.nombre} className="h-9 w-auto md:h-10" />
                  : <span className={`${estilos.titulo} truncate text-xl font-semibold`}>{linea.nombre}</span>}
              </button>
              {seccion && (
                <nav aria-label="Secciones" className={`${estilos.sinBarra} order-last flex w-full gap-1 overflow-x-auto md:order-none md:mx-auto md:w-auto`}>
                  {secciones.map((s) => (
                    <button key={s.id} type="button" aria-current={s.id === seccion ? "page" : undefined} onClick={() => abrirSeccion(s.id)} className={`${estilos.boton} h-11 shrink-0 rounded-full px-5 font-medium whitespace-nowrap max-md:flex-1 max-md:px-3`} style={s.id === seccion ? { background: "#fff", color: "#000" } : { background: "rgb(20 20 23 / 0.5)" }}>{s.nombre}</button>
                  ))}
                </nav>
              )}
              <button type="button" onClick={() => ir({ pedido: "1", f: null })} className={`${estilos.boton} ${estilos.vidrio} ${seccion ? "max-md:ml-auto" : "ml-auto"} flex h-12 shrink-0 items-center gap-2 rounded-full px-5 font-medium`}>
                <ShoppingCart size={18} aria-hidden /> <span className="max-sm:sr-only">Pedido</span>
                {renglones.length > 0 && <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-[#ffe2b8] px-1.5 text-sm font-semibold text-black tabular-nums">{renglones.length}</span>}
              </button>
            </>
          )}
        </header>

        <div className="relative min-h-0 flex-1">
          {!r ? <Cargando que="Abriendo el catálogo" /> : !r.ok ? (
            <div className="absolute inset-0 flex items-center justify-center p-6">
              <div className={`${estilos.claro} max-w-md rounded-2xl p-6`}>
                <AvisoFalla motivo={r.motivo} noExiste="Este catálogo no está disponible." que="el catálogo" onReintentar={() => { setR(null); setIntento((n) => n + 1) }} />
              </div>
            </div>
          ) : seccion === "productos" ? (
            <VistaProductos linea={r.valor.linea} productos={porId} grupo={params.get("g")} onGrupo={(g) => ir({ g })} onFamilia={abrirFamilia} onEscena={abrirEscena} />
          ) : seccion === "riel" ? (
            <Armador linea={r.valor.linea} productos={porId} onAgregar={agregar} pedida={luzPedida} onPuesta={() => setLuzPedida(null)} onFamilia={abrirFamilia} onVerPedido={() => ir({ pedido: "1", f: null })} />
          ) : (
            <VistaEscenas
              linea={r.valor.linea}
              actual={seccion === "escenas" ? (params.get("e") ?? r.valor.linea.escenas[0].id) : null}
              secciones={secciones}
              onEscena={abrirEscena}
              onSeccion={abrirSeccion}
              onFamilia={abrirFamilia}
            />
          )}
        </div>
      </div>

      {familia && !verPedido && (
        <FichaFamilia
          key={`${familia.id} ${variante}`}
          familia={familia}
          inicial={variante ? dondeEsta([familia], variante)?.valores : undefined}
          conf={linea?.configurador}
          onArmar={(tipo, color) => {
            setLuzPedida({ tipo, color, vez: Date.now() })
            ir({ s: "riel", f: null, v: null, e: null, g: null })
          }}
          productos={porId}
          enPedido={(id) => renglones.find((x) => x.id === id)?.cantidad ?? 0}
          onAgregar={agregar}
          onVerPedido={() => ir({ pedido: "1", f: null })}
          onCerrar={() => cerrarCapa("f")}
        />
      )}
      {verPedido && <PedidoLateral manejo={manejo} onSeguir={onVerPedido} onCerrar={() => cerrarCapa("pedido")} />}
    </dialog>
  )
}
