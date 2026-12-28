"use client"

import { Camera, Maximize, Minus, Plus, Sofa, Trash2, X } from "lucide-react"
import { ALTO_MUEBLE, dudosa, TECHO, type Mueble } from "@/lib/mostrador/foto"
import estilos from "../linea.module.css"
import { ElegirFoto, type ModoFoto } from "./FotoAmbiente"
import type { FotoCliente } from "./fotoCliente"

interface PanelFotoProps {
  foto: FotoCliente | null
  modo: ModoFoto
  onModo: (m: ModoFoto) => void
  onFoto: (f: File) => void
  onQuitarFoto: () => void
  onTecho: (alto: number) => void
  onMuebles: (m: Mueble[]) => void
}

const metros = (n: number, cifras = 2) => `${n.toFixed(cifras).replace(".", ",")} m`
const ficha = `${estilos.boton} ${estilos.ficha} flex h-12 items-center justify-center gap-2.5 rounded-full px-5 font-medium`

export function PanelFoto({ foto, modo, onModo, onFoto, onQuitarFoto, onTecho, onMuebles }: PanelFotoProps) {
  if (!foto) {
    return (
      <Grupo titulo="Para que salga bien">
        <ul className="flex list-disc flex-col gap-2 pl-5 text-white/80">
          <li>Un ambiente rectangular, visto desde la punta opuesta.</li>
          <li>Que entren el techo y las dos esquinas del fondo.</li>
          <li>La altura del techo, para que las medidas sean reales.</li>
        </ul>
      </Grupo>
    )
  }
  const { camara, muebles } = foto
  const cambiar = (id: string, alto: number) => onMuebles(muebles.map((m) => (m.id === id ? { ...m, alto } : m)))
  return (
    <div className="flex flex-col gap-7">
      <Grupo titulo="Ambiente">
        <Paso rotulo="Altura del techo" valor={camara.alto} paso={0.05} {...TECHO} onCambio={onTecho} />
        <p role="status" className={`mt-2 text-sm ${dudosa(camara) ? "text-[#ffd0a0]" : "text-white/70"}`}>
          {dudosa(camara) ? "Las esquinas no forman un ambiente. Acérquelas a las de la foto." : `Con esa altura, el fondo mide ${metros(camara.ancho, 1)} de ancho.`}
        </p>
        {modo !== "esquinas" && <button type="button" onClick={() => onModo("esquinas")} className={`${ficha} mt-3 w-full`}><Maximize size={17} aria-hidden /> Ajustar las esquinas</button>}
      </Grupo>
      {modo !== "esquinas" && (
        <Grupo titulo="Muebles">
          <p className="mb-3 text-sm leading-snug text-white/70">Marque los muebles que recibirían luz. Así les cae encima y no en el piso de atrás.</p>
          {muebles.length > 0 && (
            <ul className="mb-3 flex flex-col gap-2">
              {muebles.map((m, i) => (
                <li key={m.id} className="flex items-center gap-1">
                  <div className="min-w-0 flex-1"><Paso rotulo={`Mueble ${i + 1}`} valor={m.alto} paso={0.05} {...ALTO_MUEBLE} onCambio={(n) => cambiar(m.id, n)} /></div>
                  <button type="button" aria-label={`Quitar mueble ${i + 1}`} onClick={() => onMuebles(muebles.filter((x) => x.id !== m.id))} className={`${estilos.boton} flex h-11 w-11 shrink-0 items-center justify-center rounded-full`}><Trash2 size={17} aria-hidden /></button>
                </li>
              ))}
            </ul>
          )}
          <button type="button" aria-pressed={modo === "mueble"} onClick={() => onModo(modo === "mueble" ? "ver" : "mueble")} className={`${ficha} w-full`}>
            {modo === "mueble" ? <><X size={17} aria-hidden /> Dejar de marcar</> : <><Sofa size={18} aria-hidden /> Marcar un mueble</>}
          </button>
        </Grupo>
      )}
      <Grupo titulo="Foto">
        <div className="flex gap-2">
          <ElegirFoto onFoto={onFoto} className={`${estilos.ficha} h-12 flex-1 rounded-full px-4 font-medium!`}><Camera size={17} aria-hidden /> Otra foto</ElegirFoto>
          <button type="button" onClick={onQuitarFoto} className={`${ficha} flex-1`}><Trash2 size={17} aria-hidden /> Quitar</button>
        </div>
        <p className="mt-2 text-sm text-white/60">Queda sólo en este dispositivo y no se guarda.</p>
      </Grupo>
    </div>
  )
}

function Grupo({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return <section aria-label={titulo}><h3 className="mb-2.5 text-sm font-medium text-white/65">{titulo}</h3>{children}</section>
}

function Paso({ rotulo, valor, min, max, paso, onCambio }: { rotulo: string; valor: number; min: number; max: number; paso: number; onCambio: (n: number) => void }) {
  const boton = `${estilos.boton} flex h-11 w-11 items-center justify-center rounded-full disabled:opacity-30`
  const ir = (n: number) => onCambio(Math.min(max, Math.max(min, Math.round(n * 100) / 100)))
  return (
    <div className="flex items-center justify-between gap-3">
      <span>{rotulo}</span>
      <div role="group" aria-label={rotulo} className={`${estilos.ficha} flex items-center rounded-full`}>
        <button type="button" aria-label={`Bajar ${rotulo.toLowerCase()}`} disabled={valor <= min} onClick={() => ir(valor - paso)} className={boton}><Minus size={18} aria-hidden /></button>
        <output className="w-16 text-center font-semibold tabular-nums">{metros(valor)}</output>
        <button type="button" aria-label={`Subir ${rotulo.toLowerCase()}`} disabled={valor >= max} onClick={() => ir(valor + paso)} className={boton}><Plus size={18} aria-hidden /></button>
      </div>
    </div>
  )
}
