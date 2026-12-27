"use client"

import { useEffect, useRef, useState } from "react"
import { X } from "lucide-react"
import { Button } from "@myd-org/ui"
import { codigoAsociable } from "@/lib/mostrador/barras"
import { interpretarLectura } from "@/lib/mostrador/escaneo"
import type { ProductoMostrador } from "@/lib/mostrador/repo"
import { buscarCodigo, type Motivo } from "./api"
import { AvisoFalla } from "./AvisoFalla"
import { abrirCamara, motivoSinCamara, type Camara } from "./camara"
import { ListaProductos } from "./ListaProductos"

type Estado =
  | { fase: "abriendo" }
  | { fase: "leyendo"; ajeno?: boolean }
  | { fase: "sin_camara"; motivo: string }
  | { fase: "buscando"; leido: string }
  | { fase: "ninguno"; codigo: string | null }
  | { fase: "varios"; codigo: string | null; items: ProductoMostrador[] }
  | { fase: "falla"; leido: string; motivo: Motivo }

const AVISO: Partial<Record<Estado["fase"], string>> = {
  abriendo: "Abriendo la cámara…",
  leyendo: "Apunte al código de barras o al QR.",
  buscando: "Buscando el producto…",
}

/** Un código ya atendido no se vuelve a leer hasta que sale del visor por este tiempo. */
const SALIO_MS = 1000

const asociable = (codigo: string | null) => (codigo === null ? null : (codigoAsociable(codigo)?.codigo ?? null))

interface EscanerProps {
  sucursal: string
  /** `codigo`: el leído, si se puede asociar a otro producto (null con un QR del local). */
  onProducto: (id: string, codigo: string | null) => void
  /** Ningún producto lo tiene: elegir de cuál es. */
  onAsociar: (codigo: string) => void
  /** Buscarlo escribiendo. */
  onBuscar: () => void
  onCerrar: () => void
}

/** Escáner a pantalla completa. Un solo producto abre su ficha; con varios, se elige. */
export function Escaner({ sucursal, onProducto, onAsociar, onBuscar, onCerrar }: EscanerProps) {
  const dialogo = useRef<HTMLDialogElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const visor = useRef<HTMLDivElement>(null)
  const [estado, setEstado] = useState<Estado>({ fase: "abriendo" })
  const [intento, setIntento] = useState(0)
  // La cámara sigue abierta mientras se resuelve o se elige: se atiende una lectura por vez.
  const atiende = useRef(true)
  const atendido = useRef({ texto: "", visto: 0 })
  const salida = useRef({ onProducto, sucursal })
  useEffect(() => {
    salida.current = { onProducto, sucursal }
  })

  useEffect(() => {
    const d = dialogo.current
    if (d && !d.open) d.showModal()
    return () => d?.close()
  }, [])

  const consulta = useRef<AbortController | null>(null)
  useEffect(() => () => consulta.current?.abort(), [])

  function resolver(leido: string) {
    const lectura = interpretarLectura(leido)
    if (lectura.tipo === "invalido") return setEstado({ fase: "leyendo", ajeno: true })
    atiende.current = false
    navigator.vibrate?.(60)
    setEstado({ fase: "buscando", leido })
    const corte = (consulta.current = new AbortController())
    buscarCodigo(leido, salida.current.sucursal, corte.signal).then((r) => {
      if (!r.ok) return setEstado({ fase: "falla", leido, motivo: r.motivo })
      const { items } = r.valor
      const codigo = lectura.tipo === "codigo" ? lectura.codigo : null
      if (items.length === 1) return salida.current.onProducto(items[0].id, asociable(codigo))
      setEstado(items.length > 1 ? { fase: "varios", codigo, items } : { fase: "ninguno", codigo })
    }, () => {})
  }

  function alLeer(texto: string) {
    const ahora = Date.now()
    const repetido = texto === atendido.current.texto && ahora - atendido.current.visto < SALIO_MS
    if (!repetido && !atiende.current) return
    atendido.current = { texto, visto: ahora }
    if (!repetido) resolver(texto)
  }

  useEffect(() => {
    if (!video.current || !visor.current) return
    const corte = new AbortController()
    let camara: Camara | null = null
    abrirCamara(video.current, visor.current, alLeer, corte.signal).then(
      (c) => {
        camara = c
        setEstado((e) => (e.fase === "abriendo" ? { fase: "leyendo" } : e))
      },
      (e) => !corte.signal.aborted && setEstado({ fase: "sin_camara", motivo: motivoSinCamara(e) }),
    )
    const alVolver = () => {
      if (document.visibilityState !== "visible" || !camara?.cortada()) return
      setEstado((e) => (e.fase === "leyendo" ? { fase: "abriendo" } : e))
      setIntento((n) => n + 1)
    }
    document.addEventListener("visibilitychange", alVolver)
    return () => {
      document.removeEventListener("visibilitychange", alVolver)
      corte.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `alLeer` sólo usa refs y setters
  }, [intento])

  function seguir() {
    atiende.current = true
    setEstado({ fase: "leyendo" })
  }

  const paraAsociar = estado.fase === "ninguno" || estado.fase === "varios" ? asociable(estado.codigo) : null
  const aviso = estado.fase === "leyendo" && estado.ajeno ? "Ese código no es de un producto. Apunte al del producto." : AVISO[estado.fase]

  return (
    <dialog
      ref={dialogo}
      aria-label="Escanear un producto"
      onCancel={(e) => {
        e.preventDefault()
        onCerrar()
      }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden border-0 bg-black p-0 text-white"
    >
      <video ref={video} muted playsInline className="absolute inset-0 h-full w-full object-cover" />
      <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden">
        <div ref={visor} className="h-52 w-[82vw] max-w-md rounded-xl border-2 border-white" style={{ boxShadow: "0 0 0 100vmax rgb(0 0 0 / 0.5)" }} />
      </div>
      <button
        type="button"
        onClick={onCerrar}
        className="absolute right-3 flex h-12 items-center gap-2 rounded-full bg-black/60 px-4 font-medium"
        style={{ top: "calc(0.75rem + env(safe-area-inset-top))" }}
      >
        <X size={20} aria-hidden /> Cerrar
      </button>

      <div className="absolute inset-x-0 bottom-0 flex max-h-[60dvh] flex-col p-3" style={{ paddingBottom: "calc(0.75rem + env(safe-area-inset-bottom))" }}>
        <p role="status" className={aviso ? "mx-auto mb-4 rounded-lg bg-black/70 px-4 py-3 text-center" : "sr-only"}>{aviso}</p>
        {!aviso && (
          <div className="mx-auto flex min-h-0 w-full max-w-md flex-col gap-3 overflow-y-auto rounded-xl p-4" style={{ background: "var(--card)", color: "var(--ink)" }}>
            {estado.fase === "sin_camara" && (
              <>
                <p role="alert">{estado.motivo}</p>
                <Button className="h-12" onClick={() => { setEstado({ fase: "abriendo" }); setIntento((n) => n + 1) }}>Reintentar</Button>
                <Button variant="secondary" className="h-12" onClick={onBuscar}>Buscar por nombre o código</Button>
              </>
            )}
            {estado.fase === "ninguno" && (
              <>
                <p role="alert">
                  {estado.codigo
                    ? <>Ningún producto tiene el código <b className="break-all">{estado.codigo}</b> cargado.</>
                    : "El producto de este QR no está a la venta en la sucursal."}
                </p>
                {paraAsociar && <Button className="h-12 shrink-0" onClick={() => onAsociar(paraAsociar)}>Asociarlo a un producto</Button>}
                <Button variant={paraAsociar ? "secondary" : "primary"} className="h-12 shrink-0" onClick={seguir}>Escanear otro</Button>
                <Button variant="secondary" className="h-12" onClick={onBuscar}>Buscar por nombre</Button>
              </>
            )}
            {estado.fase === "varios" && (
              <>
                <p role="alert" className="font-medium">Hay {estado.items.length} productos con este código. Elija uno.</p>
                <div className="min-h-0 overflow-y-auto"><ListaProductos items={estado.items} elegido={null} onAbrir={(id) => onProducto(id, paraAsociar)} /></div>
                <Button variant="secondary" className="h-12 shrink-0" onClick={seguir}>Escanear otro</Button>
              </>
            )}
            {estado.fase === "falla" && (
              <AvisoFalla motivo={estado.motivo} noExiste="El Mostrador no está habilitado en esta sucursal." onReintentar={() => resolver(estado.leido)} />
            )}
          </div>
        )}
      </div>
    </dialog>
  )
}
