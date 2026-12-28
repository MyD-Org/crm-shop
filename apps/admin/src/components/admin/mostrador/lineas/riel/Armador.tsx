"use client"

// Armar un riel como si estuviera instalado: se elige el recorrido, se ponen las luces tocándolo y sale
// la lista de lo que hay que llevar, con las conexiones y la fuente que corresponden.

import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react"
import { Camera, Check, Eye, Lightbulb, LightbulbOff, Maximize2, Minimize2, Moon, Sun } from "lucide-react"
import { acortar, ALTO_MUEBLE, enTopes, lugarInicial, resolver, topesLugar, type Lugar, type P2 } from "@/lib/mostrador/foto"
import type { Linea } from "@/lib/mostrador/lineas"
import type { ProductoMostrador } from "@/lib/mostrador/repo"
import { precio } from "@/lib/mostrador/rotulos"
import { acomodar, lugarConCarga, MAX_W, moverLuz, separar, type Armado, type ColorRiel, type ConfiguradorRiel, type Ejemplo, type LuzPuesta, type TipoLuz } from "@/lib/mostrador/riel"
import estilos from "../linea.module.css"
import { Ambiente3D } from "./Ambiente3D"
import { cambiarRiel, desdeEjemplo, idNuevo, listaDe, posturaInicial, productoDe, seInclina, totalDe, type Productos, type Proyecto, type Renglon } from "./armado"
import type { Cuadro } from "./escena3d"
import type { CuadroFoto } from "./escenaFoto"
import { FotoAmbiente, SinFoto, type ModoFoto } from "./FotoAmbiente"
import { leerFoto, muebleDe, type FotoCliente } from "./fotoCliente"
import { PanelFoto } from "./PanelFoto"
import { PanelLista } from "./PanelLista"
import { PanelLuces } from "./PanelLuces"
import { PanelRiel } from "./PanelRiel"

const PARTES = [{ id: "luces", nombre: "Luces" }, { id: "riel", nombre: "Riel" }, { id: "lista", nombre: "Lista" }] as const
const PARTES_FOTO = [...PARTES, { id: "foto", nombre: "Foto" }] as const
type Parte = (typeof PARTES_FOTO)[number]["id"]
const CALIDO = 2700
const SIN_LUGAR = "No queda lugar en el riel. Alárguelo o quite una luz."
const SIN_CARGA = `Cada tramo de riel soporta hasta ${MAX_W} W y no queda resto. Alárguelo para sumar más luces.`
const OTRA_LINEA = (n: number) => `Pasó los ${MAX_W} W que soporta el riel: ahora son ${n} líneas, cada una con su fuente.`

/** Una luz elegida en su ficha, para sumarla al riel. */
export interface LuzPedida {
  tipo: string
  color: ColorRiel
  /** Cambia con cada pedido: dos iguales seguidos son dos luces. */
  vez: number
}
interface Aviso {
  texto: string
  bien?: boolean
  /** El armado ya se agregó al pedido. */
  enPedido?: boolean
  accion?: { texto: string; hacer: () => void }
}

// Mirar otra sección y volver no pierde lo armado.
const guardados = new Map<string, Proyecto>()
const fotos = new Map<string, FotoCliente>()

interface ArmadorProps {
  linea: Linea
  productos: Productos
  /** El error a mostrar, o null si se agregó. */
  onAgregar: (p: ProductoMostrador, cantidad: number) => string | null
  /** Llega de una ficha; se avisa cuando ya está puesta. */
  pedida: LuzPedida | null
  onPuesta: () => void
  onFamilia: (id: string, producto?: string) => void
  onVerPedido: () => void
}

export function Armador(props: ArmadorProps) {
  return props.linea.configurador ? <ArmadorListo {...props} conf={props.linea.configurador} /> : null
}

function ArmadorListo({ linea, conf, productos, onAgregar, pedida, onPuesta, onFamilia, onVerPedido }: ArmadorProps & { conf: ConfiguradorRiel }) {
  const [proyecto, setProyecto] = useState<Proyecto>(() => guardados.get(linea.slug) ?? desdeEjemplo(conf.ejemplos[0], conf))
  const [parte, setParte] = useState<Parte>("luces")
  const [elegida, setElegida] = useState<string | null>(null)
  const [activa, setActiva] = useState<string | null>(null)
  const [prendido, setPrendido] = useState(true)
  const [nivel, setNivel] = useState(1)
  const [kelvin, setKelvin] = useState(CALIDO)
  const [dia, setDia] = useState(false)
  const [aviso, setAviso] = useState<Aviso | null>(null)
  const [abierto, setAbierto] = useState<string | null>(null)
  const [estrenado, setEstrenado] = useState(false)
  const [foto, setFoto] = useState<FotoCliente | null>(() => fotos.get(linea.slug) ?? null)
  const [modoElegido, setModo] = useState<ModoFoto>("ver")
  const [original, setOriginal] = useState(false)
  const [grande, setGrande] = useState(false)
  const [cargando, setCargando] = useState(false)
  const cajon = useRef<HTMLDivElement>(null)

  const { armado, ambiente } = proyecto
  const luz = armado.luces.find((l) => l.id === elegida) ?? null
  const guardar = (p: Proyecto) => {
    guardados.set(linea.slug, p)
    setProyecto(p)
    setEstrenado(true)
    setAviso(null)
  }
  const lineas = separar(armado, conf.luces)?.lineas ?? []
  /** Guarda un cambio del armado, y avisa si por la carga pasó a ser más de una línea. */
  const poner = (a: Armado) => {
    guardar({ ...proyecto, armado: a, tocado: true })
    const n = separar(a, conf.luces)?.lineas.length ?? 0
    if (n > Math.max(1, lineas.length)) setAviso({ texto: OTRA_LINEA(n) })
  }
  const irA = (p: Parte) => {
    setParte(p)
    cajon.current?.scrollTo({ top: 0 })
  }

  function sumar(t: TipoLuz, color = armado.color, cerca?: { tramo: number; en: number }, postura = posturaInicial(t)) {
    if (!productoDe(linea, productos, t, color, armado.control)) return
    const lugar = lugarConCarga(armado, conf.luces, t, cerca ?? luz ?? undefined)
    if (typeof lugar === "string") return setAviso({ texto: lugar === "carga" ? SIN_CARGA : SIN_LUGAR })
    const nueva: LuzPuesta = { id: idNuevo(), tipo: t.id, color, ...lugar, ...postura }
    poner({ ...armado, luces: [...armado.luces, nueva] })
    setElegida(nueva.id)
    setActiva(t.id)
    setPrendido(true)
  }
  const sumarPedida = useEffectEvent((x: LuzPedida) => {
    const t = conf.luces.find((y) => y.id === x.tipo)
    onPuesta()
    if (!t) return
    setParte("luces")
    if (productoDe(linea, productos, t, x.color, armado.control)) sumar(t, x.color)
    else setAviso({ texto: `Esa luz no viene ${armado.control === "smart" ? "en Smart" : "para este control"}. Se cambia en Riel, «Cómo se maneja».` })
  })
  // eslint-disable-next-line react-hooks/set-state-in-effect -- llega de la ficha, que se abre encima del armador
  useEffect(() => { if (pedida) sumarPedida(pedida) }, [pedida])
  function cambiarLuz(c: Partial<LuzPuesta>) {
    if (!luz) return
    // Primero la que cambia, para que conserve su lugar.
    const otras = armado.luces.filter((l) => l.id !== luz.id)
    const r = c.tipo ? acomodar({ ...armado, luces: [{ ...luz, ...c }, ...otras] }, conf.luces) : { ...armado, luces: armado.luces.map((l) => (l.id === luz.id ? { ...l, ...c } : l)) }
    if (r.luces.length < armado.luces.length) return setAviso({ texto: SIN_LUGAR })
    if (!separar(r, conf.luces)) return setAviso({ texto: SIN_CARGA })
    poner(r)
  }
  function cambiar(c: Partial<Armado>) {
    const r = cambiarRiel(armado, c, conf, (t, color, control) => productoDe(linea, productos, t, color, control) !== null)
    poner(r.armado)
    setElegida(null)
    if (r.salieron > 0) setAviso({ texto: r.salieron === 1 ? "Una luz no entraba y se quitó." : `${r.salieron} luces no entraban y se quitaron.` })
  }
  function empezar(e: Ejemplo) {
    const p = desdeEjemplo(e, conf)
    guardar({ ...p, armado: cambiarRiel(p.armado, {}, conf, (t, color, control) => productoDe(linea, productos, t, color, control) !== null).armado })
    setElegida(null)
    setPrendido(true)
  }
  const enFoto = ambiente === "foto"
  // Sin las esquinas aceptadas no hay dónde poner el riel: al volver a la foto se sigue por ahí.
  const modo: ModoFoto = !enFoto ? "ver" : foto && !foto.lugar ? "esquinas" : modoElegido
  const guardarFoto = (f: FotoCliente | null) => {
    if (f) fotos.set(linea.slug, f)
    else fotos.delete(linea.slug)
    setFoto(f)
  }
  // Donde quedó, sin salirse del ambiente aunque haya cambiado el recorrido o las esquinas.
  const lugar = useMemo<Lugar | null>(() => (foto?.lugar ? enTopes(foto.lugar, armado, foto.camara) : null), [foto, armado])
  const corto = foto && lugar && acortar(armado, foto.camara, lugar.girado)
  function abrirFoto() {
    if (!enFoto) guardar({ ...proyecto, ambiente: "foto" })
    irA("foto")
  }
  async function traerFoto(archivo: File) {
    setCargando(true)
    try {
      const f = await leerFoto(archivo)
      guardarFoto(f)
      setElegida(null)
      setModo("esquinas")
      setOriginal(false)
      setAviso(null)
      irA("foto")
    } catch {
      setAviso({ texto: "No se pudo abrir esa foto. Pruebe con otra." })
    } finally {
      setCargando(false)
    }
  }
  const alambrar = (f: FotoCliente, c: Partial<Pick<FotoCliente, "marcas">>, alto = f.camara.alto) => {
    const marcas = c.marcas ?? f.marcas
    guardarFoto({ ...f, marcas, camara: resolver(marcas, f.tamano, alto) })
  }
  /** Aceptadas las esquinas, el riel aparece en ese techo; el de ejemplo se acorta solo si no entra. */
  function aceptarEsquinas(f: FotoCliente) {
    setModo("ver")
    if (f.lugar) return
    const entra = proyecto.tocado ? null : acortar(armado, f.camara, false)
    const a = entra ? cambiarRiel(armado, entra, conf, (t, color, control) => productoDe(linea, productos, t, color, control) !== null).armado : armado
    if (entra) guardar({ ...proyecto, armado: a })
    guardarFoto({ ...f, lugar: lugarInicial(a, f.camara) })
    setPrendido(true)
    irA("luces")
  }
  function marcarMueble(f: FotoCliente, borde: P2[] | null) {
    if (!borde) return setAviso({ texto: "Rodee el mueble entero, sin levantar el dedo." })
    guardarFoto({ ...f, muebles: [...f.muebles, muebleDe(f, borde, ALTO_MUEBLE.usual)] })
    setModo("ver")
    setAviso({ texto: "Mueble marcado. Ajuste la altura si hace falta.", bien: true })
  }
  /** Cambiar de ambiente trae su riel de ejemplo, salvo que ya se haya armado uno propio. */
  function irAlAmbiente(e: Ejemplo) {
    if (e.ambiente === ambiente) return
    setModo("ver")
    setGrande(false)
    if (parte === "foto") irA("luces")
    if (!proyecto.tocado) return empezar(e)
    guardar({ ...proyecto, ambiente: e.ambiente })
    setAviso({ texto: "Su riel quedó igual en el nuevo ambiente.", bien: true, accion: { texto: "Usar el de ejemplo", hacer: () => empezar(e) } })
  }
  function sacarLuces(ids: string[]) {
    poner({ ...armado, luces: armado.luces.filter((l) => !ids.includes(l.id)) })
    if (elegida && ids.includes(elegida)) setElegida(null)
  }

  const renglones = useMemo(() => listaDe(linea, conf, productos, armado), [linea, conf, productos, armado])
  const van = renglones.filter((r) => !proyecto.yaTiene.includes(r.clave))
  const vendibles = van.filter((r) => r.producto && r.producto.precios.lista !== null)

  function llevar() {
    for (const r of vendibles) {
      const falla = onAgregar(r.producto!, r.cantidad)
      if (falla) return setAviso({ texto: falla })
    }
    setAviso({ texto: vendibles.length === van.length ? "Todo quedó en el pedido." : "Se agregó lo que está en el catálogo.", bien: true, enPedido: true })
  }

  // En la lista se señalan las luces del renglón abierto; si no, la que se está ajustando.
  const renglon = parte === "lista" ? renglones.find((r) => r.clave === abierto) : undefined
  const marcadas = useMemo(() => (parte === "lista" ? (renglon?.luces ?? []) : elegida ? [elegida] : []), [parte, renglon, elegida])
  const deLuz = (r: Renglon) => armado.luces.find((l) => l.id === r.luces[r.luces.length - 1])
  const ejemploDeAca = conf.ejemplos.find((e) => e.ambiente === ambiente) ?? null

  const smart = armado.control === "smart"
  const comun = useMemo(
    () => ({ armado, tipos: conf.luces, prendido, nivel: armado.control === "simple" ? 1 : nivel, kelvin: armado.control === "smart" ? kelvin : CALIDO, marcadas, cortes: parte === "lista" ? (separar(armado, conf.luces)?.cortes ?? []) : [] }),
    [armado, conf.luces, prendido, nivel, kelvin, marcadas, parte],
  )
  const cuadro = useMemo<Cuadro | null>(() => (ambiente === "foto" ? null : { ...comun, ambiente, dia }), [comun, ambiente, dia])
  const cuadroFoto = useMemo<CuadroFoto | null>(() => (enFoto && foto ? { ...comun, foto, lugar, original: original || modo === "esquinas" } : null), [enFoto, comun, foto, lugar, original, modo])
  const elegir = (id: string | null) => { setElegida(id); if (id) { irA("luces"); setActiva(armado.luces.find((l) => l.id === id)?.tipo ?? null) } }
  const arrastrar = (id: string, tramo: number, en: number) => { const r = moverLuz(armado, conf.luces, id, tramo, en); if (r !== armado) poner(r) }
  const enRiel = (tramo: number, en: number) => {
    const t = conf.luces.find((x) => x.id === activa) ?? conf.luces.find((x) => productoDe(linea, productos, x, armado.color, armado.control))
    if (t) { sumar(t, armado.color, { tramo, en }); irA("luces") }
  }
  const moverRiel = (l: Lugar) => { if (foto) guardarFoto({ ...foto, lugar: enTopes(l, armado, foto.camara) }) }
  const descripcion = `con un riel ${armado.sistema} ${armado.color} y ${armado.luces.length} luces`
  const apuntable = conf.luces.some((x) => x.id === luz?.tipo && seInclina(x))
  const mirando = !enFoto || (foto !== null && modo === "ver")
  const pastilla = (activa: boolean, mas = "") => ({ className: `${estilos.boton} ${mas} flex h-11 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-medium`, style: activa ? { background: "rgb(255 255 255 / 0.2)" } : { color: "rgb(255 255 255 / 0.78)" } })

  return (
    <div className="absolute inset-0 flex flex-col lg:flex-row">
      <div className={`relative min-h-0 min-w-0 flex-1 ${enFoto ? "flex flex-col pt-32 md:pt-20" : ""}`}>
        {cuadro && <Ambiente3D cuadro={cuadro} descripcion={`Ambiente ${descripcion}`} onElegir={elegir} onArrastrar={arrastrar} onRiel={enRiel} />}
        {enFoto && (
          <div className="min-h-0 flex-1">
            {foto && cuadroFoto ? (
              <FotoAmbiente
                key={foto.tamano.w / foto.tamano.h}
                cuadro={cuadroFoto} modo={modo} descripcion={`Foto del cliente ${descripcion}`}
                onElegir={elegir} onArrastrar={arrastrar} onRiel={enRiel}
                onApuntar={(id, p) => poner({ ...armado, luces: armado.luces.map((l) => (l.id === id ? { ...l, ...p } : l)) })}
                onMover={(x, z) => { if (lugar) moverRiel({ ...lugar, x, z }) }}
                onMarca={(m, p) => alambrar(foto, { marcas: { ...foto.marcas, [m]: p } })}
                onContorno={(borde) => marcarMueble(foto, borde)}
              />
            ) : <SinFoto onFoto={traerFoto} cargando={cargando} />}
          </div>
        )}
        <div className={`${enFoto ? "shrink-0" : "pointer-events-none absolute inset-x-0 bottom-0 [&_:is(button,label)]:pointer-events-auto"} flex flex-col items-start gap-3 p-4 md:p-6 ${enFoto ? "max-md:gap-2.5 max-md:py-3" : ""}`}>
          {!estrenado && !enFoto && <p className={`${estilos.vidrio} ${estilos.entra} rounded-full px-4 py-2 text-sm max-md:hidden`} style={{ "--espera": "1600ms" } as React.CSSProperties}>Toque el riel para sumar una luz. Arrástrela para moverla.</p>}
          {/* Siempre ocupa su renglón: si apareciera y se fuera, la foto cambiaría de tamaño. */}
          {enFoto && foto && modo === "ver" && !grande && <p className="text-sm text-white/75">{luz && apuntable ? "Toque la foto donde quiera que apunte esta luz." : "Toque el riel para sumar una luz o arrástrelo para moverlo."}</p>}
          {enFoto && foto && modo !== "ver" && (
            <div className="flex w-full flex-wrap items-center justify-between gap-3">
              <p className="min-w-0 flex-1 basis-60 leading-snug">{modo === "esquinas" ? "Lleve los cuatro puntos a las esquinas del fondo y los otros dos a los bordes del techo." : "Rodee el mueble con el dedo."}</p>
              <button type="button" onClick={() => (modo === "esquinas" ? aceptarEsquinas(foto) : setModo("ver"))} className={`${estilos.boton} h-12 shrink-0 rounded-full px-6 font-semibold`} style={{ background: "#fff", color: "#0a0a0c" }}>{modo === "esquinas" ? "Listo" : "Cancelar"}</button>
            </div>
          )}
          {!grande && modo === "ver" && (
            <div role="group" aria-label="Ambiente" className={`${estilos.vidrio} ${estilos.sinBarra} flex max-w-full overflow-x-auto rounded-full p-1`}>
              {conf.ejemplos.map((e) => <button key={e.id} type="button" aria-pressed={e.ambiente === ambiente} onClick={() => irAlAmbiente(e)} {...pastilla(e.ambiente === ambiente)}>{e.nombre}</button>)}
              <button type="button" aria-pressed={enFoto} onClick={abrirFoto} {...pastilla(enFoto, "max-md:order-first")}><Camera size={16} aria-hidden /> Foto del cliente</button>
            </div>
          )}
          {mirando && <div className={`flex items-center gap-2 md:flex-wrap ${enFoto ? `${estilos.sinBarra} w-full max-md:-mx-4 max-md:w-screen max-md:overflow-x-auto max-md:px-4 [&>*]:shrink-0` : "flex-wrap"}`}>
            <button type="button" onClick={() => setPrendido(!prendido)} className={`${estilos.boton} flex h-12 items-center gap-2.5 rounded-full px-5 font-semibold`} style={prendido ? { background: "#fff", color: "#0a0a0c" } : { background: "var(--linea-luz)", color: "#1b1204" }}>
              {prendido ? <LightbulbOff size={20} aria-hidden /> : <Lightbulb size={20} aria-hidden />}{prendido ? "Apagar" : "Encender"}
            </button>
            {!enFoto && <button type="button" aria-label={dia ? "Ver de noche" : "Ver de día"} onClick={() => setDia(!dia)} className={`${estilos.boton} ${estilos.vidrio} flex h-12 w-12 items-center justify-center rounded-full`}>{dia ? <Moon size={20} aria-hidden /> : <Sun size={20} aria-hidden />}</button>}
            {enFoto && foto && (
              <>
                <button type="button" aria-pressed={original} onClick={() => setOriginal(!original)} className={`${estilos.boton} ${estilos.vidrio} flex h-12 items-center gap-2 rounded-full px-4 text-sm font-medium`}><Eye size={18} aria-hidden /> {original ? "Con riel" : "Original"}</button>
                <button type="button" aria-label={grande ? "Mostrar el panel" : "Ver más grande"} onClick={() => setGrande(!grande)} className={`${estilos.boton} ${estilos.vidrio} flex h-12 w-12 items-center justify-center rounded-full`}>{grande ? <Minimize2 size={18} aria-hidden /> : <Maximize2 size={18} aria-hidden />}</button>
                <label className={`${estilos.vidrio} flex h-12 items-center gap-3 rounded-full px-4 text-sm`}>
                  <span className="max-md:sr-only">Luz actual</span><Sun size={18} aria-hidden className="md:hidden" />
                  <input type="range" min={5} max={100} value={Math.round(foto.luz * 100)} onChange={(e) => guardarFoto({ ...foto, luz: Number(e.target.value) / 100 })} className={`${estilos.rango} w-24`} />
                </label>
              </>
            )}
            {armado.control !== "simple" && (
              <label className={`${estilos.vidrio} flex h-12 items-center gap-3 rounded-full px-4 text-sm`}>
                <span className="max-md:sr-only">Intensidad</span>{enFoto && <Lightbulb size={18} aria-hidden className="md:hidden" />}
                <input type="range" min={10} max={100} value={Math.round(nivel * 100)} disabled={!prendido} onChange={(e) => setNivel(Number(e.target.value) / 100)} className={`${estilos.rango} w-24 ${enFoto ? "" : "md:w-32"}`} />
              </label>
            )}
            {smart && (
              <label className={`${estilos.vidrio} flex h-12 items-center gap-3 rounded-full px-4 text-sm`}>
                <span className="max-md:sr-only">Tono</span>
                <input type="range" min={2000} max={5000} step={100} value={kelvin} disabled={!prendido} onChange={(e) => setKelvin(Number(e.target.value))} className={`${estilos.rango} w-24 md:w-32`} style={{ "--pista": "linear-gradient(to right,#ff9a3c,#ffd9a6,#fff,#dbe8ff)" } as React.CSSProperties} />
                <span className="w-13 tabular-nums">{kelvin} K</span>
              </label>
            )}
          </div>}
        </div>
      </div>

      <aside aria-label="Armado" hidden={grande} className={`flex ${!enFoto ? "h-[48%]" : modo === "ver" ? "h-[44%]" : "h-[34%]"} shrink-0 flex-col bg-[#121215] lg:h-full lg:w-[380px] lg:pt-20 [&[hidden]]:hidden`}>
        <div role="tablist" aria-label="Partes del armado" className="flex shrink-0 gap-1 px-5 pt-3 pb-2">
          {(enFoto ? PARTES_FOTO : PARTES).map((x) => (
            <button key={x.id} id={`armado-${x.id}`} role="tab" type="button" aria-selected={x.id === parte} aria-controls="armado-panel" onClick={() => irA(x.id)} className={`${estilos.boton} h-11 flex-1 rounded-full font-medium`} style={x.id === parte ? { background: "rgb(255 255 255 / 0.16)" } : { color: "rgb(255 255 255 / 0.7)" }}>{x.nombre}</button>
          ))}
        </div>
        <div ref={cajon} id="armado-panel" role="tabpanel" aria-labelledby={`armado-${parte}`} className={`${estilos.sinBarra} min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-2 pb-6`}>
          {parte === "riel" ? <PanelRiel conf={conf} armado={armado} onCambio={cambiar} ejemplo={proyecto.tocado ? ejemploDeAca : null} onEjemplo={empezar} techo={enFoto && foto && lugar ? { lugar, topes: topesLugar(armado, foto.camara, lugar.girado), onCambio: moverRiel } : undefined} />
            : parte === "foto" ? (
              <PanelFoto
                foto={foto} modo={modo} onModo={(m) => { setModo(m); setOriginal(false); setElegida(null) }} onFoto={traerFoto}
                onQuitarFoto={() => { guardarFoto(null); setModo("ver"); setOriginal(false); setElegida(null) }}
                onTecho={(alto) => { if (foto) alambrar(foto, {}, alto) }}
                onMuebles={(muebles) => { if (foto) guardarFoto({ ...foto, muebles }) }}
              />
            )
            : parte === "lista" ? (
              <PanelLista
                renglones={renglones} lineas={lineas} control={armado.control} yaTiene={proyecto.yaTiene}
                abierto={abierto} onAbrir={setAbierto}
                onSumar={(r) => { const l = deLuz(r); const t = conf.luces.find((x) => x.id === l?.tipo); if (l && t) sumar(t, l.color, l, { giro: l.giro, inclina: l.inclina }) }}
                onRestar={(r) => sacarLuces(r.luces.slice(-1))}
                onQuitar={(r) => { sacarLuces(r.luces); setAbierto(null) }}
                onAjustar={(r) => { setElegida(r.luces[0]); setActiva(deLuz(r)?.tipo ?? null); irA("luces") }}
                onYaTiene={(clave) => guardar({ ...proyecto, tocado: true, yaTiene: proyecto.yaTiene.includes(clave) ? proyecto.yaTiene.filter((x) => x !== clave) : [...proyecto.yaTiene, clave] })}
                onFicha={onFamilia}
              />
            )
              : (
                <PanelLuces
                  linea={linea} conf={conf} productos={productos} armado={armado} elegida={luz}
                  onAgregar={(t) => sumar(t)}
                  onCambiar={cambiarLuz}
                  onDuplicar={() => { const t = conf.luces.find((x) => x.id === luz?.tipo); if (luz && t) sumar(t, luz.color, luz, { giro: luz.giro, inclina: luz.inclina }) }}
                  onQuitar={() => { if (elegida) sacarLuces([elegida]) }}
                  onSoltar={() => setElegida(null)}
                  onFamilia={onFamilia}
                />
              )}
        </div>
        <div className="shrink-0 border-t border-white/10 px-5 pt-3" style={{ paddingBottom: "calc(1rem + env(safe-area-inset-bottom))" }}>
          <p role="status" className="text-sm empty:hidden">
            {!aviso && enFoto && mirando && corto && foto && <span className="block pb-2 text-[#ffd0a0]">El riel no entra: el fondo mide {foto.camara.ancho.toFixed(1).replace(".", ",")} m.<button type="button" onClick={() => cambiar(corto)} className="-my-3 ml-1.5 min-h-11 font-semibold whitespace-nowrap text-white underline">Acortarlo</button></span>}
            {aviso && <span className={`flex items-center gap-1.5 pb-2 ${aviso.bien ? "text-[#9be3b0]" : "text-[#ffd0a0]"}`}>{aviso.bien && <Check size={16} aria-hidden className="shrink-0" />}<span>{aviso.texto}{aviso.accion && <button type="button" onClick={aviso.accion.hacer} className="-my-3 ml-1.5 min-h-11 font-semibold whitespace-nowrap text-white underline">{aviso.accion.texto}</button>}</span></span>}
          </p>
          <div className="flex items-center justify-between gap-4">
            <p className={`${estilos.titulo} text-xl font-semibold tabular-nums`}>{precio(totalDe(van))}</p>
            {/* Agregado el armado, el mismo lugar lleva al pedido: así no se agrega dos veces sin querer. */}
            <button
              type="button"
              onClick={() => (parte !== "lista" ? irA("lista") : aviso?.enPedido ? onVerPedido() : llevar())}
              disabled={parte === "lista" && vendibles.length === 0}
              className={`${estilos.boton} h-12 shrink-0 rounded-full px-5 font-semibold whitespace-nowrap`}
              style={parte === "lista" && !aviso?.enPedido ? { background: "var(--linea-luz)", color: "#1b1204" } : { background: "#fff", color: "#0a0a0c" }}
            >
              {parte !== "lista" ? "Ver la lista" : aviso?.enPedido ? "Ver pedido" : "Agregar al pedido"}
            </button>
          </div>
        </div>
      </aside>
    </div>
  )
}
