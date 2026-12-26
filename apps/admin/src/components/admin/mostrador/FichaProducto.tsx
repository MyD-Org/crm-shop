"use client"

import { useEffect, useState } from "react"
import { ArrowLeft, ChevronDown, FileText, ZoomIn } from "lucide-react"
import { Alert, Button, Dialog, Skeleton } from "@myd-org/ui"
import { antiguedad, esPorMetro, filasDeListas, porcentaje, precio, stockTexto } from "@/lib/mostrador/rotulos"
import type { FichaMostrador } from "@/lib/mostrador/repo"
import { leerFicha, type Respuesta } from "./api"
import { AvisoFalla } from "./AvisoFalla"
import { Foto } from "./Foto"

const SUAVE = { color: "var(--ink-soft)" }
const LINEA = { borderTop: "1px solid var(--border)" }

function Precios({ f }: { f: FichaMostrador }) {
  const [abiertas, setAbiertas] = useState(false)
  const l2 = f.precios.transferenciaDebito
  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="text-sm" style={SUAVE}>Precio de lista{esPorMetro(f.unidad) ? ", por metro" : ""}</p>
        <p className="text-3xl font-bold">{precio(f.precios.lista)}</p>
      </div>
      {f.sinIva && <Alert tone="warning">Este producto no tiene el IVA cargado en Alegra, por eso no se muestra el precio.</Alert>}
      {l2 && (
        <div>
          <p className="text-sm" style={SUAVE}>Transferencia o débito</p>
          <p className="flex flex-wrap items-baseline gap-x-2">
            <b className="text-xl">{precio(l2.monto)}</b>
            {l2.descuentoPct !== null && <span className="text-sm" style={SUAVE}>{porcentaje(l2.descuentoPct)}</span>}
          </p>
        </div>
      )}
      <button
        type="button"
        aria-expanded={abiertas}
        onClick={() => setAbiertas((v) => !v)}
        className="flex min-h-11 items-center justify-between rounded-lg px-3 text-base font-medium"
        style={{ border: "1px solid var(--border)" }}
      >
        {abiertas ? "Ocultar listas de precios" : "Ver listas de precios"}
        <ChevronDown size={18} aria-hidden style={{ transform: abiertas ? "rotate(180deg)" : undefined }} />
      </button>
      {abiertas && (
        <dl>
          {filasDeListas(f.precios).map((l) => (
            <div key={l.rotulo} className="flex items-baseline justify-between gap-3 py-2" style={LINEA}>
              <dt>{l.rotulo}</dt>
              <dd className="text-right">
                <b className="whitespace-nowrap">{precio(l.monto)}</b>
                {l.descuentoPct !== null && <span className="ml-2 whitespace-nowrap text-sm" style={SUAVE}>{porcentaje(l.descuentoPct)}</span>}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {f.promoWeb && (
        <p className="text-sm" style={SUAVE}>
          En la tienda online tiene {porcentaje(f.promoWeb.pct)} hasta el{" "}
          {new Date(f.promoWeb.hasta).toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "2-digit", month: "2-digit" })}.
          Los precios de esta pantalla no lo incluyen.
        </p>
      )}
    </div>
  )
}

function Contenido({ f }: { f: FichaMostrador }) {
  const [ampliada, setAmpliada] = useState(false)
  const stockAl = antiguedad(f.stockAl, new Date())
  const preciosAl = antiguedad(f.preciosAl, new Date())
  return (
    <>
      <div className="flex gap-4">
        {f.fotoGrandeUrl ? (
          <button type="button" aria-label="Ampliar la foto" onClick={() => setAmpliada(true)} className="relative self-start">
            <Foto url={f.fotoUrl} lado={112} />
            <span className="absolute bottom-1 right-1 rounded-md p-1" style={{ background: "var(--card)", color: "var(--ink-soft)" }}>
              <ZoomIn size={16} aria-hidden />
            </span>
          </button>
        ) : (
          <Foto url={null} lado={112} />
        )}
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="text-xl font-semibold leading-snug break-words">{f.nombre}</h2>
          {f.variante && <p>{f.variante}</p>}
          <p className="text-sm break-words" style={SUAVE}>{[f.codigo, f.marca].filter(Boolean).join(" · ")}</p>
        </div>
      </div>

      <Precios f={f} />

      <div className="pt-3" style={LINEA}>
        <p className="text-sm" style={SUAVE}>Stock en el local</p>
        <p className="text-xl font-bold">{f.stock === null ? "Sin dato" : stockTexto(f.stock, f.unidad)}</p>
        {stockAl && <p className="text-sm" style={{ color: stockAl.viejo ? "var(--amber)" : "var(--ink-soft)" }}>{stockAl.texto}</p>}
        {preciosAl?.viejo && <p className="text-sm" style={{ color: "var(--amber)" }}>Precios: {preciosAl.texto.toLowerCase()}</p>}
      </div>

      {f.atributos.length > 0 && (
        <div className="pt-3" style={LINEA}>
          <h3 className="mb-1 font-semibold">Características</h3>
          <dl>
            {f.atributos.map((a) => (
              <div key={a.clave} className="flex justify-between gap-4 py-1">
                <dt style={SUAVE}>{a.etiqueta}</dt>
                <dd className="text-right break-words">{a.valor}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      {f.descripcion && (
        <div className="pt-3" style={LINEA}>
          <h3 className="mb-1 font-semibold">Descripción</h3>
          <p className="whitespace-pre-line break-words">{f.descripcion}</p>
        </div>
      )}

      {f.fichaPdfUrl && (
        <a href={f.fichaPdfUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-2 underline">
          <FileText size={18} aria-hidden /> Ver ficha técnica (PDF)
        </a>
      )}

      <Dialog open={ampliada} onOpenChange={setAmpliada} title={f.nombre} size="lg">
        {f.fotoGrandeUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- el host es R2, fuera de los dominios de next/image
          <img src={f.fotoGrandeUrl} alt={f.nombre} style={{ width: "100%", maxHeight: "75dvh", objectFit: "contain", display: "block" }} />
        )}
      </Dialog>
    </>
  )
}

/** El padre la monta con `key={id}`: cada producto arranca de cero (carga y listas cerradas). */
export function FichaProducto({ id, sucursal, onVolver }: { id: string; sucursal: string; onVolver: () => void }) {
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
      className="flex flex-col gap-4 rounded-xl p-4"
      style={{ background: "var(--card)", border: "1px solid var(--border)" }}
    >
      <Button variant="ghost" onClick={onVolver} className="-ml-3 min-h-11 self-start lg:hidden">
        <ArrowLeft size={18} aria-hidden /> Volver
      </Button>
      {r === null ? (
        <div className="flex flex-col gap-4">
          <span className="sr-only" role="status">Cargando el producto</span>
          <div className="flex gap-4"><Skeleton className="h-28 w-28" /><Skeleton className="h-12 flex-1" /></div>
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
        </div>
      ) : r.ok ? (
        <Contenido f={r.valor} />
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
