"use client"

// La foto del cliente con el riel instalado, y encima lo que se marca con el dedo: las esquinas del
// ambiente y el contorno de los muebles.

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react"
import { Camera } from "lucide-react"
import { aristas, MARCAS, MARGEN, NOMBRE_MARCA, trazo, type Marca, type P2 } from "@/lib/mostrador/foto"
import estilos from "../linea.module.css"
import { EscenaFoto, type AvisosFoto, type CuadroFoto } from "./escenaFoto"
import type { FotoCliente } from "./fotoCliente"
import { useEscena } from "./useEscena"

export type ModoFoto = "ver" | "esquinas" | "mueble"

interface FotoAmbienteProps extends AvisosFoto {
  cuadro: CuadroFoto
  modo: ModoFoto
  descripcion: string
  onMarca: (m: Marca, p: P2) => void
  /** El contorno de un mueble; null si el trazo fue muy chico. */
  onContorno: (borde: P2[] | null) => void
}

export function FotoAmbiente({ cuadro, modo, descripcion, onMarca, onContorno, ...avisos }: FotoAmbienteProps) {
  const ultimos = useRef<AvisosFoto>(avisos)
  useEffect(() => { ultimos.current = avisos })
  const { lienzo, falla } = useEscena((l) => new EscenaFoto(l, {
    onElegir: (id) => ultimos.current.onElegir(id),
    onArrastrar: (id, tramo, en) => ultimos.current.onArrastrar(id, tramo, en),
    onRiel: (tramo, en) => ultimos.current.onRiel(tramo, en),
    onApuntar: (id, p) => ultimos.current.onApuntar(id, p),
    onMover: (x, z) => ultimos.current.onMover(x, z),
  }), cuadro)
  const { foto } = cuadro
  const [marco, lugar] = useMedida<HTMLDivElement>()
  // Entera y lo más grande que se pueda. Al marcar esquinas deja aire: una puede haber quedado fuera de la foto.
  const aire = modo === "esquinas" ? 1 / (1 + MARGEN) : 1
  const k = Math.min(lugar.w / foto.tamano.w, lugar.h / foto.tamano.h) * aire

  if (falla) return <p className="flex h-full items-center justify-center p-10 text-center text-white/75">Este dispositivo no puede mostrar la foto con el riel. La lista de materiales funciona igual.</p>
  return (
    <div ref={marco} className="relative h-full min-h-0 w-full overflow-hidden">
      <div className="absolute top-1/2 left-1/2 -translate-1/2" style={{ width: foto.tamano.w * k, height: foto.tamano.h * k }}>
        <canvas ref={lienzo} role="img" aria-label={descripcion} className={`h-full w-full touch-none select-none ${modo === "ver" ? "" : "pointer-events-none"}`} />
        {modo === "esquinas" && k > 0 && <Esquinas foto={foto} k={k} onMarca={onMarca} />}
        {modo === "mueble" && k > 0 && <Lazo foto={foto} k={k} onContorno={onContorno} />}
      </div>
    </div>
  )
}

function useMedida<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [medida, setMedida] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setMedida({ w: e.contentRect.width, h: e.contentRect.height }))
    o.observe(ref.current!)
    return () => o.disconnect()
  }, [])
  return [ref, medida] as const
}

const LUPA = 132
const PASOS: Record<string, P2> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

function Esquinas({ foto, k, onMarca }: { foto: FotoCliente; k: number; onMarca: (m: Marca, p: P2) => void }) {
  const { tamano: t, marcas } = foto
  const [mueve, setMueve] = useState<{ marca: Marca; dx: number; dy: number } | null>(null)
  const poner = (m: Marca, x: number, y: number) => {
    const dentro = (n: number, largo: number) => Math.min(largo * (1 + MARGEN / 2), Math.max(-largo * (MARGEN / 2), n))
    onMarca(m, [dentro(x, t.w), dentro(y, t.h)])
  }
  function tecla(e: KeyboardEvent, m: Marca) {
    const paso = PASOS[e.key]
    if (!paso) return
    e.preventDefault()
    const n = e.shiftKey ? 12 : 2
    poner(m, marcas[m][0] + paso[0] * n, marcas[m][1] + paso[1] * n)
  }
  // Se corre lo mismo que el dedo, sin saltar debajo de él: la esquina siempre queda a la vista.
  const mover = (e: PointerEvent) => { if (mueve) poner(mueve.marca, e.clientX / k + mueve.dx, e.clientY / k + mueve.dy) }
  return (
    <>
      <svg viewBox={`0 0 ${t.w} ${t.h}`} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
        {aristas(foto.camara, t).map(([a, b], i) => <path key={i} d={`M${a}L${b}`} stroke="#ffe2b8" strokeWidth={2 / k} strokeDasharray={`${8 / k} ${5 / k}`} />)}
      </svg>
      {MARCAS.map((m) => (
        <button
          key={m}
          type="button"
          aria-label={`${NOMBRE_MARCA[m]}. Se mueve con las flechas.`}
          onKeyDown={(e) => tecla(e, m)}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setMueve({ marca: m, dx: marcas[m][0] - e.clientX / k, dy: marcas[m][1] - e.clientY / k }) }}
          onPointerMove={mover}
          onPointerUp={() => setMueve(null)}
          onPointerCancel={() => setMueve(null)}
          className="absolute flex h-12 w-12 -translate-1/2 cursor-grab touch-none items-center justify-center rounded-full active:cursor-grabbing"
          style={{ left: marcas[m][0] * k, top: marcas[m][1] * k }}
        >
          <span aria-hidden className={`flex h-6 w-6 items-center justify-center rounded-full border-2 bg-black/45 ${m.startsWith("borde") ? "border-dashed" : ""} ${mueve?.marca === m ? "border-[#ffe2b8]" : "border-white"}`}><span className="h-1 w-1 rounded-full bg-white" /></span>
        </button>
      ))}
      {mueve && <Lupa foto={foto} punto={marcas[mueve.marca]} k={k} />}
    </>
  )
}

/** Lo que queda debajo del dedo, ampliado, en la punta contraria. */
function Lupa({ foto, punto, k }: { foto: FotoCliente; punto: P2; k: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current!
    const d = Math.min(2, window.devicePixelRatio)
    c.width = c.height = LUPA * d
    const g = c.getContext("2d")!
    const lado = LUPA / (k * 2.6)
    g.drawImage(foto.imagen, punto[0] - lado / 2, punto[1] - lado / 2, lado, lado, 0, 0, c.width, c.height)
    g.strokeStyle = "#ffe2b8"
    g.lineWidth = d
    g.beginPath()
    g.moveTo(c.width / 2, c.height * 0.36); g.lineTo(c.width / 2, c.height * 0.64)
    g.moveTo(c.width * 0.36, c.height / 2); g.lineTo(c.width * 0.64, c.height / 2)
    g.stroke()
  }, [foto, punto, k])
  const izquierda = punto[0] > foto.tamano.w / 2
  return <canvas ref={ref} aria-hidden className="pointer-events-none absolute top-2 rounded-full border-2 border-white bg-black shadow-lg" style={{ width: LUPA, height: LUPA, [izquierda ? "left" : "right"]: 8 }} />
}

function Lazo({ foto, k, onContorno }: { foto: FotoCliente; k: number; onContorno: (borde: P2[] | null) => void }) {
  const [puntos, setPuntos] = useState<P2[]>([])
  const { w, h } = foto.tamano
  const donde = (e: PointerEvent): P2 => {
    const r = e.currentTarget.getBoundingClientRect()
    return [Math.min(w, Math.max(0, (e.clientX - r.left) / k)), Math.min(h, Math.max(0, (e.clientY - r.top) / k))]
  }
  const dibujo = (l: P2[]) => (l.length > 1 ? `M${l.map((p) => p.join(" ")).join("L")}Z` : "")
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      role="img"
      aria-label="Rodee el mueble con el dedo"
      className="absolute inset-0 h-full w-full cursor-crosshair touch-none"
      onPointerDown={(e) => { if (!e.isPrimary) return; e.currentTarget.setPointerCapture(e.pointerId); setPuntos([donde(e)]) }}
      onPointerMove={(e) => { if (e.isPrimary && puntos.length > 0) { const p = donde(e); setPuntos((l) => [...l, p]) } }}
      onPointerUp={(e) => { if (!e.isPrimary || puntos.length === 0) return; setPuntos([]); onContorno(trazo(puntos, foto.tamano)) }}
      onPointerCancel={() => setPuntos([])}
    >
      {foto.muebles.map((m) => <path key={m.id} d={dibujo(m.borde)} fill="rgb(255 226 184 / 0.14)" stroke="#ffe2b8" strokeWidth={1.5 / k} strokeDasharray={`${6 / k} ${4 / k}`} />)}
      <path d={dibujo(puntos)} fill="rgb(255 226 184 / 0.24)" stroke="#ffe2b8" strokeWidth={3 / k} strokeLinejoin="round" />
    </svg>
  )
}

/** El botón que abre la cámara o la galería. */
export function ElegirFoto({ onFoto, className, style, children }: { onFoto: (f: File) => void; className?: string; style?: React.CSSProperties; children: ReactNode }) {
  return (
    <label className={`${estilos.boton} flex cursor-pointer items-center justify-center gap-2.5 font-semibold focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-(--linea-luz) ${className ?? ""}`} style={style}>
      {children}
      <input
        type="file"
        accept="image/*"
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0]
          // La misma foto se puede volver a elegir.
          e.target.value = ""
          if (f) onFoto(f)
        }}
      />
    </label>
  )
}

export function SinFoto({ onFoto, cargando }: { onFoto: (f: File) => void; cargando: boolean }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-5 overflow-y-auto px-6 text-center">
      <svg viewBox="0 0 160 100" width="176" aria-hidden className="shrink-0 max-md:hidden" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
        <rect x="2" y="2" width="156" height="96" rx="8" stroke="rgb(255 255 255 / 0.35)" />
        <path d="M46 26h68v44H46zM46 26 14 2M114 26l32-24M46 70 8 98M114 70l38 28" stroke="rgb(255 255 255 / 0.6)" />
        {[[46, 26], [114, 26], [114, 70], [46, 70]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="4" fill="#ffe2b8" stroke="none" />)}
      </svg>
      <div className="flex max-w-md flex-col gap-1.5">
        <h2 className={`${estilos.titulo} text-2xl font-semibold`}>Pruebe el riel en su casa</h2>
        <p className="text-white/75">Saque la foto desde la punta opuesta del ambiente, con el techo y las dos esquinas del fondo a la vista.</p>
      </div>
      <ElegirFoto onFoto={onFoto} className="h-13 shrink-0 rounded-full px-6" style={{ background: "var(--linea-luz)", color: "#1b1204" }}><Camera size={20} aria-hidden /> {cargando ? "Abriendo…" : "Sacar o elegir una foto"}</ElegirFoto>
      <p className="text-sm text-white/60">La foto queda sólo en este dispositivo.</p>
    </div>
  )
}
