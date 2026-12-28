"use client"

import { useState } from "react"
import dynamic from "next/dynamic"
import { Check, Maximize2, Minimize2, Package } from "lucide-react"
import { fotosDe, varianteMasCercana, type Familia } from "@/lib/mostrador/lineas"
import type { ProductoMostrador } from "@/lib/mostrador/repo"
import type { ColorRiel, ConfiguradorRiel, Control } from "@/lib/mostrador/riel"
import { cantidadTexto, porUnidad, precio } from "@/lib/mostrador/rotulos"
import { Cantidad } from "../Cantidad"
import { Haz } from "./Haz"
import estilos from "./linea.module.css"
import { Panel } from "./Panel"
import { piezaDe } from "./riel/armado"

const Modelo3D = dynamic(() => import("./riel/Modelo3D").then((m) => m.Modelo3D), {
  ssr: false,
  loading: () => <p role="status" className="flex h-full items-center justify-center" style={{ color: "var(--ink-soft)" }}>Preparando el modelo…</p>,
})
type Modo = "fotos" | "3d" | "uso"

const CALIDA = "#ffd9a0"

interface FichaFamiliaProps {
  familia: Familia
  productos: ReadonlyMap<string, ProductoMostrador>
  /** Valores con los que se abre. */
  inicial?: Record<string, string>
  /** Con armador, sus piezas se pueden ver en 3D. */
  conf?: ConfiguradorRiel
  onArmar: (tipo: string, color: ColorRiel) => void
  enPedido: (id: string) => number
  /** El error a mostrar, o null si se agregó. */
  onAgregar: (p: ProductoMostrador, cantidad: number) => string | null
  onVerPedido: () => void
  onCerrar: () => void
}

export function FichaFamilia({ familia: f, productos, inicial, conf, onArmar, enPedido, onAgregar, onVerPedido, onCerrar }: FichaFamiliaProps) {
  const [valores, setValores] = useState(() => (inicial && varianteMasCercana(f, inicial)?.valores) || f.variantes[0].valores)
  const [foto, setFoto] = useState(0)
  const [grados, setGrados] = useState(f.haz?.[Math.min(1, f.haz.length - 1)] ?? null)
  const [cantidad, setCantidad] = useState(1)
  const [vuelta, setVuelta] = useState(0)
  const [aviso, setAviso] = useState<string | null>(null)
  const [modo, setModo] = useState<Modo>("fotos")
  const [amplio, setAmplio] = useState(false)

  const variante = varianteMasCercana(f, valores)!
  const p = productos.get(variante.producto)
  const fotos = fotosDe(f, valores)
  const vista = fotos[foto] ?? fotos[0]
  const elegidos = f.opciones.map((o) => o.valores.find((v) => v.id === valores[o.id]))
  const propio = elegidos.find((v) => v?.grados)?.grados ?? null
  const luz = elegidos.find((v) => v?.luz)?.luz ?? CALIDA
  const apertura = propio ?? grados
  const van = enPedido(variante.producto)
  const pieza = piezaDe(conf, f.id, variante.valores, variante.producto)
  const modos: { id: Modo; nombre: string }[] = pieza ? [{ id: "fotos", nombre: "Fotos" }, { id: "3d", nombre: "3D" }, ...(pieza.que === "luz" ? [{ id: "uso" as const, nombre: "En uso" }] : [])] : []
  const viendo = pieza ? modo : "fotos"

  function ver(m: Modo) {
    setModo(m)
    // Un ambiente entero no se aprecia en la hoja del costado.
    if (m === "uso") setAmplio(true)
  }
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
      amplio={amplio}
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
      <div className={amplio ? "flex min-h-0 flex-col lg:h-full" : ""}>
        <div className={`relative ${amplio ? `${viendo === "uso" ? "h-[76dvh] md:h-[66dvh]" : "h-[62dvh]"} lg:h-auto lg:min-h-0 lg:flex-1` : viendo === "fotos" ? "aspect-[4/3] md:aspect-square" : "h-[66dvh] md:h-[34rem]"} bg-[#f3f2ef]`}>
          {viendo !== "fotos" && conf && pieza ? (
            <Modelo3D key={viendo} nombre={f.nombre} pieza={pieza} control={(valores.control ?? "simple") as Control} conf={conf} enUso={viendo === "uso"} onArmar={onArmar} />
          ) : vista ? (
            // eslint-disable-next-line @next/next/no-img-element -- el host es R2, fuera de los dominios de next/image
            <img key={vista.src} src={vista.src} alt={f.nombre} className={`${vista.recortada ? estilos.recorte : estilos.foto} ${estilos.velo} absolute inset-0 h-full w-full object-contain p-8`} />
          ) : (
            <span className="flex h-full items-center justify-center"><Package size={64} strokeWidth={1} aria-hidden style={{ color: "var(--ink-faint)" }} /></span>
          )}
          {modos.length > 0 && (
            <div role="group" aria-label="Cómo verlo" className="absolute top-3 left-3 flex rounded-full bg-white/90 p-1 text-sm shadow-md" style={{ color: "var(--ink)" }}>
              {modos.map((m) => <button key={m.id} type="button" aria-pressed={m.id === viendo} onClick={() => ver(m.id)} className={`${estilos.boton} h-11 rounded-full px-4 font-semibold`} style={m.id === viendo ? { background: "#16191d", color: "#fff" } : undefined}>{m.nombre}</button>)}
            </div>
          )}
          <button type="button" aria-label={amplio ? "Achicar" : "Ver más grande"} onClick={() => setAmplio(!amplio)} className={`${estilos.boton} absolute top-3 flex h-12 w-12 items-center justify-center rounded-full bg-white/90 shadow-md max-md:hidden right-18 ${amplio ? "lg:right-3" : ""}`} style={{ color: "var(--ink)" }}>
            {amplio ? <Minimize2 size={18} aria-hidden /> : <Maximize2 size={18} aria-hidden />}
          </button>
        </div>
        {viendo === "fotos" && fotos.length > 1 && (
          <ul className={`${estilos.sinBarra} flex gap-2 overflow-x-auto px-6 pt-3 ${amplio ? "pb-3" : ""}`}>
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
      </div>
      <div className={`flex flex-col gap-6 px-6 pb-7 ${amplio ? "pt-6 lg:overflow-y-auto lg:overscroll-contain lg:pt-16" : "pt-5"}`}>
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
