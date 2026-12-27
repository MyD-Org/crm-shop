"use client"

import { useState } from "react"
import { Check, Package } from "lucide-react"
import { fotosDe, varianteMasCercana, type Familia } from "@/lib/mostrador/lineas"
import type { ProductoMostrador } from "@/lib/mostrador/repo"
import { cantidadTexto, porUnidad, precio } from "@/lib/mostrador/rotulos"
import { Cantidad } from "../Cantidad"
import { Haz } from "./Haz"
import estilos from "./linea.module.css"
import { Panel } from "./Panel"

const CALIDA = "#ffd9a0"

interface FichaFamiliaProps {
  familia: Familia
  productos: ReadonlyMap<string, ProductoMostrador>
  /** Valores con los que se abre. */
  inicial?: Record<string, string>
  enPedido: (id: string) => number
  /** El error a mostrar, o null si se agregó. */
  onAgregar: (p: ProductoMostrador, cantidad: number) => string | null
  onVerPedido: () => void
  onCerrar: () => void
}

export function FichaFamilia({ familia: f, productos, inicial, enPedido, onAgregar, onVerPedido, onCerrar }: FichaFamiliaProps) {
  const [valores, setValores] = useState(() => (inicial && varianteMasCercana(f, inicial)?.valores) || f.variantes[0].valores)
  const [foto, setFoto] = useState(0)
  const [grados, setGrados] = useState(f.haz?.[Math.min(1, f.haz.length - 1)] ?? null)
  const [cantidad, setCantidad] = useState(1)
  const [vuelta, setVuelta] = useState(0)
  const [aviso, setAviso] = useState<string | null>(null)

  const variante = varianteMasCercana(f, valores)!
  const p = productos.get(variante.producto)
  const fotos = fotosDe(f, valores)
  const vista = fotos[foto] ?? fotos[0]
  const elegidos = f.opciones.map((o) => o.valores.find((v) => v.id === valores[o.id]))
  const propio = elegidos.find((v) => v?.grados)?.grados ?? null
  const luz = elegidos.find((v) => v?.luz)?.luz ?? CALIDA
  const apertura = propio ?? grados
  const van = enPedido(variante.producto)

  function elegir(opcion: string, valor: string) {
    const v = varianteMasCercana(f, { ...valores, [opcion]: valor }, opcion)
    if (!v) return
    setValores(v.valores)
    setFoto(0)
    setAviso(null)
  }
  function agregar() {
    if (!p) return
    const falla = onAgregar(p, cantidad)
    setAviso(falla)
    if (falla) return
    setCantidad(1)
    setVuelta((n) => n + 1)
  }

  return (
    <Panel
      titulo={f.nombre}
      onCerrar={onCerrar}
      pie={p && (
        <div className="flex flex-col gap-3">
          <div className="flex items-baseline justify-between gap-3">
            <p className={`${estilos.titulo} text-2xl font-semibold tabular-nums`}>{precio(p.precios.lista)}</p>
            <p className="text-sm" style={{ color: "var(--ink-soft)" }}>
              {porUnidad(p.unidad)}{p.stock !== null && p.stock > 0 ? ` · ${cantidadTexto(p.stock, p.unidad)} en stock` : " · Consultar entrega"}
            </p>
          </div>
          {p.precios.lista !== null && (
            <div className="flex gap-3">
              <Cantidad key={vuelta} valor={cantidad} unidad={p.unidad} rotulo="Cantidad" onCambio={setCantidad} />
              <button type="button" onClick={agregar} className={`${estilos.boton} h-11 min-w-0 flex-1 rounded-lg bg-[#16191d] px-4 font-semibold text-white`}>Agregar al pedido</button>
            </div>
          )}
          <p role="status" className="min-h-5 text-sm">
            {aviso ? <span style={{ color: "var(--red)" }}>{aviso}</span> : van > 0 && (
              <span className="flex items-center gap-1.5">
                <Check size={16} aria-hidden style={{ color: "var(--green)" }} /> En el pedido: <b>{cantidadTexto(van, p.unidad)}</b>
                <button type="button" onClick={onVerPedido} className="-my-3 min-h-11 px-2 font-medium underline" style={{ color: "var(--blue)" }}>Ver pedido</button>
              </span>
            )}
          </p>
        </div>
      )}
    >
      <div className="relative flex aspect-[4/3] items-center justify-center bg-[#f3f2ef] md:aspect-square">
        {vista
          // eslint-disable-next-line @next/next/no-img-element -- el host es R2, fuera de los dominios de next/image
          ? <img key={vista.src} src={vista.src} alt={f.nombre} className={`${vista.recortada ? estilos.recorte : estilos.foto} ${estilos.velo} h-full w-full object-contain p-8`} />
          : <Package size={64} strokeWidth={1} aria-hidden style={{ color: "var(--ink-faint)" }} />}
      </div>
      {fotos.length > 1 && (
        <ul className={`${estilos.sinBarra} flex gap-2 overflow-x-auto px-6 pt-3`}>
          {fotos.map((x, i) => (
            <li key={x.src}>
              <button type="button" aria-label={`Foto ${i + 1}`} aria-pressed={x === vista} onClick={() => setFoto(i)} className="block h-14 w-14 overflow-hidden rounded-lg bg-[#f3f2ef] p-1" style={{ boxShadow: x === vista ? "inset 0 0 0 2px var(--ink)" : undefined }}>
                {/* eslint-disable-next-line @next/next/no-img-element -- el host es R2, fuera de los dominios de next/image */}
                <img src={x.src} alt="" loading="lazy" className={`${x.recortada ? estilos.recorte : estilos.foto} h-full w-full object-contain`} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-col gap-6 px-6 pt-5 pb-7">
        <div>
          <h2 className={`${estilos.titulo} text-3xl leading-tight font-semibold`}>{f.nombre}</h2>
          <p className="mt-2 leading-relaxed" style={{ color: "var(--ink-soft)" }}>{f.texto}</p>
        </div>
        {f.opciones.filter((o) => o.valores.length > 1).map((o) => (
          <fieldset key={o.id} className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-semibold">{o.nombre}: <span className="font-normal">{o.valores.find((v) => v.id === valores[o.id])?.nombre}</span></legend>
            <div className="flex flex-wrap gap-2">
              {o.valores.map((v) => {
                const activo = valores[o.id] === v.id
                const marco = activo ? "inset 0 0 0 2px var(--ink)" : "inset 0 0 0 1px var(--border-strong)"
                return v.muestra ? (
                  <button key={v.id} type="button" aria-pressed={activo} aria-label={v.nombre} title={v.nombre} onClick={() => elegir(o.id, v.id)} className={`${estilos.boton} flex h-12 w-12 items-center justify-center rounded-full`} style={{ boxShadow: marco }}>
                    <span aria-hidden className="h-8 w-8 rounded-full" style={{ background: v.muestra, boxShadow: "inset 0 0 0 1px rgb(0 0 0 / 0.14)" }} />
                  </button>
                ) : (
                  <button key={v.id} type="button" aria-pressed={activo} onClick={() => elegir(o.id, v.id)} className={`${estilos.boton} h-12 min-w-14 rounded-full px-4 font-medium`} style={{ boxShadow: marco }}>{v.nombre}</button>
                )
              })}
            </div>
          </fieldset>
        ))}
        {apertura !== null && <Haz grados={propio === null ? (f.haz ?? []) : []} elegido={apertura} onElegir={propio === null ? setGrados : undefined} color={luz} />}
        {f.datos.length > 0 && (
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
            {f.datos.map((d) => (
              <div key={d.que} className="flex flex-col-reverse">
                <dt className="text-sm" style={{ color: "var(--ink-soft)" }}>{d.que}</dt>
                <dd className={`${estilos.titulo} text-lg font-semibold`}>{d.valor}</dd>
              </div>
            ))}
          </dl>
        )}
        {p?.codigo && <p className="text-sm" style={{ color: "var(--ink-soft)" }}>Código {p.codigo}</p>}
      </div>
    </Panel>
  )
}
