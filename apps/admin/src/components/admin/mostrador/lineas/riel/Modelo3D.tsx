"use client"

// El producto en 3D dentro de su ficha: la pieza sola para darla vuelta, o puesta en un riel para ver
// qué hace con el ambiente. Muestra siempre la variante elegida en la ficha.

import { useMemo, useState } from "react"
import { Lightbulb, LightbulbOff, Moon, Plus, Sun } from "lucide-react"
import type { ColorRiel, ConfiguradorRiel, Control, Ejemplo, TipoLuz } from "@/lib/mostrador/riel"
import estilos from "../linea.module.css"
import { Ambiente3D } from "./Ambiente3D"
import { posturaInicial, seGira, seInclina, type Pieza } from "./armado"
import type { Cuadro } from "./escena3d"
import { Angulo } from "./PanelLuces"
import { useEscena } from "./useEscena"
import { Visor3D, type CuadroVisor } from "./visor3d"

const CALIDO = 2700
const LARGO = 2
const CUANTAS = [1, 2, 3]
const nada = () => {}

interface Modelo3DProps {
  nombre: string
  pieza: Pieza
  control: Control
  conf: ConfiguradorRiel
  /** Puesta en un ambiente en vez de sola. */
  enUso: boolean
  onArmar: (tipo: string, color: ColorRiel) => void
}

export function Modelo3D({ nombre, pieza, control, conf, enUso, onArmar }: Modelo3DProps) {
  const luz = pieza.que === "luz" ? pieza.tipo : null
  const inicial = luz ? posturaInicial(luz) : { giro: 0, inclina: 0 }
  // En uso entra encendida; sola, primero se ve la pieza.
  const [encendida, setEncendida] = useState<boolean | null>(null)
  const prendido = encendida ?? enUso
  const [nivel, setNivel] = useState(1)
  const [kelvin, setKelvin] = useState(CALIDO)
  const [inclina, setInclina] = useState(inicial.inclina)
  const [giro, setGiro] = useState(0)
  const [dia, setDia] = useState(false)
  const [cuantas, setCuantas] = useState(1)
  const [ejemplo, setEjemplo] = useState(() => conf.ejemplos.find((e) => e.ambiente === (luz?.cuerpo.startsWith("colgante") ? "cocina" : "living")) ?? conf.ejemplos[0])
  const tono = control === "smart" ? kelvin : CALIDO
  const fuerza = control === "simple" ? 1 : nivel

  return (
    <div className="flex h-full flex-col bg-[#121215] text-white" style={{ colorScheme: "dark" }}>
      <div className="relative min-h-0 flex-1">
        {enUso && luz
          ? <EnUso {...{ nombre, luz, ejemplo, cuantas, dia, inclina, giro, prendido }} color={pieza.color} nivel={fuerza} kelvin={tono} />
          : <Sola {...{ nombre, pieza, inclina, giro, prendido }} nivel={fuerza} kelvin={tono} />}
      </div>
      {luz && (
        <div className="flex shrink-0 flex-col gap-2 px-5 py-3 text-sm">
          {enUso && (
            <div className={`${estilos.sinBarra} -mx-5 flex gap-1.5 overflow-x-auto px-5`}>
              {conf.ejemplos.map((e) => <button key={e.id} type="button" aria-pressed={e === ejemplo} onClick={() => setEjemplo(e)} className={`${estilos.boton} ${estilos.ficha} h-11 shrink-0 rounded-full px-3.5 font-medium`}>{e.nombre}</button>)}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <button type="button" onClick={() => setEncendida(!prendido)} className={`${estilos.boton} flex h-11 items-center gap-2 rounded-full px-4 font-semibold`} style={prendido ? { background: "#fff", color: "#0a0a0c" } : { background: "var(--linea-luz)", color: "#1b1204" }}>
              {prendido ? <LightbulbOff size={18} aria-hidden /> : <Lightbulb size={18} aria-hidden />}{prendido ? "Apagar" : "Encender"}
            </button>
            {enUso && <button type="button" aria-label={dia ? "Ver de noche" : "Ver de día"} onClick={() => setDia(!dia)} className={`${estilos.boton} ${estilos.ficha} flex h-11 w-11 items-center justify-center rounded-full`}>{dia ? <Moon size={18} aria-hidden /> : <Sun size={18} aria-hidden />}</button>}
            {enUso && (
              <span role="group" aria-label="Cuántas luces" className="flex shrink-0 gap-1.5">
                {CUANTAS.map((n) => <button key={n} type="button" aria-label={n === 1 ? "Una luz" : `${n} luces`} aria-pressed={n === cuantas} onClick={() => setCuantas(n)} className={`${estilos.boton} ${estilos.ficha} h-11 w-11 rounded-full font-semibold`}>{n}</button>)}
              </span>
            )}
            {control !== "simple" && (
              <label className="flex min-w-36 flex-1 items-center gap-3">Intensidad
                <input type="range" min={10} max={100} value={Math.round(nivel * 100)} disabled={!prendido} onChange={(e) => setNivel(Number(e.target.value) / 100)} className={`${estilos.rango} min-w-0 flex-1`} />
              </label>
            )}
          </div>
          {control === "smart" && (
            <label className="flex items-center gap-3"><span className="w-14">Tono</span>
              <input type="range" min={2000} max={5000} step={100} value={kelvin} disabled={!prendido} onChange={(e) => setKelvin(Number(e.target.value))} className={`${estilos.rango} min-w-0 flex-1`} style={{ "--pista": "linear-gradient(to right,#ff9a3c,#ffd9a6,#fff,#dbe8ff)" } as React.CSSProperties} />
              <span className="w-13 text-right tabular-nums">{kelvin} K</span>
            </label>
          )}
          <div className="flex flex-wrap gap-x-8 [&>*]:min-w-72 [&>*]:flex-1">
            {seInclina(luz) && <Angulo rotulo="Inclinar" valor={inclina} min={-80} max={80} onCambio={setInclina} />}
            {seGira(luz) && <Angulo rotulo="Girar" valor={giro} min={-180} max={180} onCambio={setGiro} />}
          </div>
          {enUso && (
            <button type="button" onClick={() => onArmar(luz.id, pieza.color)} className={`${estilos.boton} ${estilos.ficha} mt-1 flex h-11 items-center justify-center gap-2 rounded-full px-4 font-medium`}>
              <Plus size={17} aria-hidden /> Sumarla a mi riel
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function Sola({ nombre, pieza, prendido, nivel, kelvin, inclina, giro }: CuadroVisor & { nombre: string }) {
  const cuadro = useMemo<CuadroVisor>(() => ({ pieza, prendido, nivel, kelvin, inclina, giro }), [pieza, prendido, nivel, kelvin, inclina, giro])
  const { lienzo, falla } = useEscena((l) => new Visor3D(l), cuadro)
  if (falla) return <p className="absolute inset-0 flex items-center justify-center p-10 text-center text-white/75">Este dispositivo no puede mostrar el modelo en 3D.</p>
  return <canvas ref={lienzo} tabIndex={0} role="img" aria-label={`${nombre} en 3D. Se gira arrastrando o con las flechas.`} className="absolute inset-0 h-full w-full cursor-grab touch-none select-none active:cursor-grabbing" />
}

interface EnUsoProps {
  nombre: string
  luz: TipoLuz
  color: ColorRiel
  ejemplo: Ejemplo
  cuantas: number
  dia: boolean
  prendido: boolean
  nivel: number
  kelvin: number
  inclina: number
  giro: number
}

function EnUso({ nombre, luz, color, ejemplo, cuantas, dia, prendido, nivel, kelvin, inclina, giro }: EnUsoProps) {
  const cuadro = useMemo<Cuadro>(() => ({
    armado: {
      sistema: "slim", color, montaje: "aplicar", forma: "recta", a: LARGO, b: 1, control: "dimerizable",
      luces: Array.from({ length: cuantas }, (_, i) => ({ id: `uso-${i}`, tipo: luz.id, tramo: 0, en: (LARGO * (i + 1)) / (cuantas + 1), color, giro, inclina })),
    },
    tipos: [luz], ambiente: ejemplo.ambiente, prendido, nivel, kelvin, dia, marcadas: [], cortes: [], cerca: true,
  }), [luz, color, ejemplo, cuantas, dia, prendido, nivel, kelvin, inclina, giro])
  return <Ambiente3D cuadro={cuadro} descripcion={`${nombre} en ${ejemplo.nombre.toLowerCase()}`} onElegir={nada} onArrastrar={nada} onRiel={nada} />
}
