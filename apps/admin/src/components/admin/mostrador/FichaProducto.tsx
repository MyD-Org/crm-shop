"use client"

import { useEffect, useState, type ReactNode } from "react"
import { ArrowLeft, FileText, ZoomIn } from "lucide-react"
import { Badge, Button, Dialog, Skeleton } from "@myd-org/ui"
import { formatNombreProducto } from "@/lib/formato-nombre"
import { bloquesDescripcion, datoTecnico, type Dato } from "@/lib/mostrador/ficha-textos"
import { antiguedad, porcentaje, stockTexto } from "@/lib/mostrador/rotulos"
import type { FichaMostrador } from "@/lib/mostrador/repo"
import { leerFicha, type Respuesta } from "./api"
import { AvisoFalla } from "./AvisoFalla"
import { AgregarAlPedido } from "./AgregarAlPedido"
import type { ManejoBorrador } from "./borrador"
import { PreciosFicha } from "./PreciosFicha"

const SUAVE = { color: "var(--ink-soft)" }

function Stock({ f }: { f: FichaMostrador }) {
  const al = antiguedad(f.stockAl, new Date())
  const preciosAl = antiguedad(f.preciosAl, new Date())
  const tono = f.stock === null ? "neutral" : f.stock > 0 ? "success" : "danger"
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <Badge tone={tono} className="text-base">
        {f.stock === null ? "Stock sin dato" : f.stock === 0 ? "Sin stock" : `${stockTexto(f.stock, f.unidad)} en stock`}
      </Badge>
      {al && <span className="text-sm" style={{ color: al.viejo ? "var(--amber)" : "var(--ink-soft)" }}>{al.texto}</span>}
      {preciosAl?.viejo && <span className="text-sm" style={{ color: "var(--amber)" }}>Precios: {preciosAl.texto.toLowerCase()}</span>}
    </div>
  )
}

function Tabla({ filas }: { filas: Dato[] }) {
  return (
    <dl>
      {filas.map((d, i) => (
        <div key={i} className="flex justify-between gap-6 py-2" style={i > 0 ? { borderTop: "1px solid var(--border)" } : undefined}>
          <dt style={SUAVE}>{d.etiqueta}</dt>
          <dd className="min-w-0 text-right font-medium break-words">{d.valor}</dd>
        </div>
      ))}
    </dl>
  )
}

function Seccion({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-base font-semibold">{titulo}</h3>
      {children}
    </section>
  )
}

function Descripcion({ f }: { f: FichaMostrador }) {
  const bloques = bloquesDescripcion(f.descripcion ?? "", f.marca)
  if (bloques.length === 0) return null
  return (
    <Seccion titulo="Descripción">
      <div className="flex max-w-prose flex-col gap-2 leading-relaxed break-words">
        {bloques.map((b, i) =>
          b.tipo === "parrafo" ? (
            <p key={i}>{b.texto}</p>
          ) : b.tipo === "datos" ? (
            <Tabla key={i} filas={b.filas} />
          ) : (
            <ul key={i} className="list-disc pl-5 marker:text-ink-faint">
              {b.items.map((t, j) => <li key={j} className="py-0.5">{t}</li>)}
            </ul>
          ),
        )}
      </div>
    </Seccion>
  )
}

function Contenido({ f, manejo, onVerPedido }: { f: FichaMostrador; manejo?: ManejoBorrador; onVerPedido: () => void }) {
  const [ampliada, setAmpliada] = useState(false)
  const nombre = formatNombreProducto(f.nombre, f.marca)
  return (
    <>
      <div className="flex flex-col gap-4 sm:flex-row">
        {f.fotoGrandeUrl && (
          <button
            type="button"
            aria-label="Ampliar la foto"
            onClick={() => setAmpliada(true)}
            className="relative h-48 w-full shrink-0 overflow-hidden rounded-xl bg-white sm:h-44 sm:w-44"
            style={{ border: "1px solid var(--border)" }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- el host es R2, fuera de los dominios de next/image */}
            <img src={f.fotoGrandeUrl} alt="" className="h-full w-full object-contain p-2" />
            <span className="absolute bottom-2 right-2 rounded-lg p-1.5" style={{ background: "var(--card)", color: "var(--ink-soft)", border: "1px solid var(--border)" }}>
              <ZoomIn size={16} aria-hidden />
            </span>
          </button>
        )}
        <div className="flex min-w-0 flex-col gap-2">
          <h2 className="text-xl font-semibold leading-snug break-words">
            {nombre}
            {f.variante && <span style={SUAVE}> · {f.variante}</span>}
          </h2>
          <p className="text-sm break-words" style={SUAVE}>{[f.codigo, f.marca].filter(Boolean).join(" · ")}</p>
          <Stock f={f} />
        </div>
      </div>

      <PreciosFicha f={f} />
      {manejo && <AgregarAlPedido f={f} manejo={manejo} onVerPedido={onVerPedido} />}

      {f.promoWeb && (
        <p className="text-sm" style={SUAVE}>
          En la tienda online tiene {porcentaje(f.promoWeb.pct)} hasta el{" "}
          {new Date(f.promoWeb.hasta).toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "2-digit", month: "2-digit" })}.
          Los precios de esta pantalla no lo incluyen.
        </p>
      )}

      {f.atributos.length > 0 && (
        <Seccion titulo="Características">
          <Tabla filas={f.atributos.map(datoTecnico)} />
        </Seccion>
      )}

      <Descripcion f={f} />

      {f.fichaPdfUrl && (
        <a
          href={f.fichaPdfUrl}
          target="_blank"
          rel="noreferrer"
          className="flex min-h-11 items-center justify-center gap-2 rounded-lg text-sm font-medium"
          style={{ border: "1px solid var(--border-strong)" }}
        >
          <FileText size={18} aria-hidden /> Ver ficha técnica (PDF)
        </a>
      )}

      <Dialog open={ampliada} onOpenChange={setAmpliada} title={nombre} size="lg">
        {f.fotoGrandeUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- el host es R2, fuera de los dominios de next/image
          <img src={f.fotoGrandeUrl} alt={nombre} style={{ width: "100%", maxHeight: "75dvh", objectFit: "contain", display: "block" }} />
        )}
      </Dialog>
    </>
  )
}

interface FichaProductoProps {
  id: string
  sucursal: string
  onVolver: () => void
  /** Rótulo para volver cuando no hay una lista al lado. */
  volver?: string
  /** Sin esto no se ofrece agregarlo al pedido. */
  manejo?: ManejoBorrador
  onVerPedido: () => void
}

/** El padre la monta con `key={id}`: cada producto arranca de cero (carga y listas cerradas). */
export function FichaProducto({ id, sucursal, onVolver, volver, manejo, onVerPedido }: FichaProductoProps) {
  const [r, setR] = useState<Respuesta<FichaMostrador> | null>(null)
  const [intento, setIntento] = useState(0)

  useEffect(() => {
    const corte = new AbortController()
    leerFicha(id, sucursal, corte.signal).then(setR, () => {})
    return () => corte.abort()
  }, [id, sucursal, intento])

  return (
    <article
      aria-busy={r === null}
      className="flex flex-col gap-5 rounded-xl p-4"
      style={{ background: "var(--card)", border: "1px solid var(--border)" }}
    >
      <Button variant="ghost" onClick={onVolver} className={`-ml-3 min-h-11 self-start ${volver ? "" : "lg:hidden"}`}>
        <ArrowLeft size={18} aria-hidden /> {volver ?? "Volver"}
      </Button>
      {r === null ? (
        <div className="flex flex-col gap-4">
          <span className="sr-only" role="status">Cargando el producto</span>
          <div className="flex gap-4"><Skeleton className="h-28 w-28" /><Skeleton className="h-12 flex-1" /></div>
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
        </div>
      ) : r.ok ? (
        <Contenido f={r.valor} manejo={manejo} onVerPedido={onVerPedido} />
      ) : (
        <AvisoFalla
          motivo={r.motivo}
          noExiste="Este producto ya no está disponible en la sucursal."
          onReintentar={() => { setR(null); setIntento((n) => n + 1) }}
        />
      )}
    </article>
  )
}
