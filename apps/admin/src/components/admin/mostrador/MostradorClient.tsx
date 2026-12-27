"use client"

import { useEffect, useRef, useState } from "react"
import { useSearchParams } from "next/navigation"
import { ScanBarcode } from "lucide-react"
import { Alert, Button, SegmentedControl, Select } from "@myd-org/ui"
import { escribirFiltros, type FiltrosCatalogo } from "@/lib/mostrador/catalogo"
import { cargadoConCamara } from "@/lib/mostrador/escaneo"
import { AsociarCodigo } from "./AsociarCodigo"
import { useBorrador } from "./borrador"
import { Escaner } from "./Escaner"
import { LINEA, PantallaLinea, urlLinea } from "./lineas/PantallaLinea"
import { PanelBuscar } from "./PanelBuscar"
import { PanelCatalogo } from "./PanelCatalogo"
import { PanelCaja } from "./PanelCaja"
import { PanelPedido } from "./PanelPedido"
import { useSesionPedido } from "./sesion"

type Vista = "buscar" | "pedido" | "caja"

const ESCANEAR = "escanear"
const CATALOGO = "catalogo"

const urlCatalogo = (f: FiltrosCatalogo) => `?ver=${CATALOGO}&${escribirFiltros(f)}`

export function MostradorClient({ sucursales }: { sucursales: { slug: string; nombre: string }[] }) {
  const params = useSearchParams()
  const v = params.get("v")
  const vista: Vista = v === "pedido" || v === "caja" ? v : "buscar"
  const [sucursal, setSucursal] = useState(sucursales[0].slug)
  const manejo = useBorrador(sucursal)
  const sesion = useSesionPedido(sucursal, manejo)
  // Al volver a Buscar se retoma la búsqueda que había, en la lista.
  const busqueda = useRef("")
  // Lo mismo con el catálogo: su dirección completa, sin el producto abierto.
  const enCatalogo = params.get("ver") === CATALOGO
  const catalogo = useRef("")
  // Cada sección abre desde arriba, aunque la anterior haya quedado por la mitad. El catálogo se
  // ubica solo: al volver a él sigue donde estaba.
  const raiz = useRef<HTMLDivElement>(null)
  const seccion = enCatalogo ? CATALOGO : vista
  const anterior = useRef(seccion)
  useEffect(() => {
    if (anterior.current === seccion) return
    anterior.current = seccion
    if (seccion !== CATALOGO) raiz.current?.scrollIntoView({ block: "start" })
  }, [seccion])
  // El catálogo de una línea se abre encima de todo, en el celular o la tablet que mira el cliente.
  const linea = vista === "buscar" && params.get("ver") === LINEA ? params.get("linea") : null
  const enPedido = manejo.borrador?.renglones.length ?? 0

  function recordar() {
    busqueda.current = enCatalogo ? "" : (params.get("q") ?? "")
    const p = new URLSearchParams(params.toString())
    for (const clave of ["p", "c", ESCANEAR]) p.delete(clave)
    catalogo.current = enCatalogo ? `?${p}` : ""
  }

  function ir(destino: Vista) {
    if (destino === vista) return
    setDesdeCero(false)
    if (vista === "buscar") recordar()
    if (destino === "buscar" && catalogo.current) return window.history.pushState(null, "", catalogo.current)
    const q = busqueda.current && `?${new URLSearchParams({ q: busqueda.current })}`
    window.history.pushState(null, "", destino === "buscar" ? q || window.location.pathname : `?v=${destino}`)
  }

  // El escáner va en la dirección: el botón Atrás del celular lo cierra.
  const escaneando = params.has(ESCANEAR)
  const abiertoAca = useRef(false)
  // Al pasar del escáner a escribir, el buscador arranca vacío y con el cursor puesto.
  const [vuelta, setVuelta] = useState(0)
  const [desdeCero, setDesdeCero] = useState(false)

  function escanear() {
    if (vista === "buscar") recordar()
    const p = new URLSearchParams(window.location.search)
    p.set(ESCANEAR, "1")
    const carga = performance.getEntriesByType("navigation")[0]?.name
    if (!cargadoConCamara(carga)) return window.location.assign(`?${p}`)
    abiertoAca.current = true
    window.history.pushState(null, "", `?${p}`)
  }

  function cerrarEscaner() {
    if (abiertoAca.current) {
      abiertoAca.current = false
      return window.history.back()
    }
    const p = new URLSearchParams(window.location.search)
    p.delete(ESCANEAR)
    window.history.replaceState(null, "", p.size > 0 ? `?${p}` : window.location.pathname)
  }

  // El código va en la dirección: la ficha permite corregirlo si el producto no es ése.
  function abrirEscaneado(producto: string, codigo: string | null) {
    abiertoAca.current = false
    catalogo.current = ""
    const q = busqueda.current || (enCatalogo ? "" : (params.get("q") ?? ""))
    window.history.replaceState(null, "", `?${new URLSearchParams({ ...(q && { q }), p: producto, ...(codigo && { c: codigo }) })}`)
  }

  const asociar = vista === "buscar" ? params.get("asociar") : null
  const desde = params.get("de")

  function asociarCodigo(codigo: string, de: string | null) {
    abiertoAca.current = false
    catalogo.current = ""
    if (vista === "buscar") busqueda.current = enCatalogo ? "" : (params.get("q") ?? "")
    window.history.replaceState(null, "", `?${new URLSearchParams({ asociar: codigo, ...(de && { de }) })}`)
  }

  function terminarAsociar(producto: string | null) {
    // Buscar el código suelto otra vez no muestra nada nuevo: la lista arranca vacía.
    if (producto === null || busqueda.current === asociar) busqueda.current = ""
    if (producto === null) return window.history.replaceState(null, "", window.location.pathname)
    abrirEscaneado(producto, asociar)
  }

  function buscarEscribiendo() {
    abiertoAca.current = false
    catalogo.current = ""
    busqueda.current = ""
    window.history.replaceState(null, "", window.location.pathname)
    setVuelta((n) => n + 1)
    setDesdeCero(true)
  }

  // Una ficha, elegir el cliente o asociar un código ocupan toda la pantalla del celular.
  const abierto = params.has("p") || params.has("cliente") || asociar !== null

  // pb-20 en el celular: el botón de menú flotante no tapa lo último de la pantalla.
  return (
    <div ref={raiz} className="mx-auto flex w-full max-w-6xl flex-col gap-4 pb-20 md:pb-0" style={{ color: "var(--ink)" }}>
      <div className={abierto ? "hidden flex-col gap-3 lg:flex" : "flex flex-col gap-3"}>
        <div className="flex min-h-8 items-center justify-between gap-3">
          <h1 className="text-lg font-semibold">Mostrador</h1>
          {sucursales.length > 1 ? (
            <Select
              aria-label="Sucursal"
              value={sucursal}
              onValueChange={setSucursal}
              options={sucursales.map((s) => ({ value: s.slug, label: s.nombre }))}
            />
          ) : (
            <span className="text-sm" style={{ color: "var(--ink-soft)" }}>{sucursales[0].nombre}</span>
          )}
        </div>
        <SegmentedControl
          ariaLabel="Secciones del Mostrador"
          value={vista}
          onValueChange={(x) => ir(x as Vista)}
          options={[
            { value: "buscar", label: "Buscar" },
            { value: "pedido", label: enPedido > 0 ? `Pedido (${enPedido})` : "Pedido" },
            { value: "caja", label: "Caja" },
          ]}
          className="w-full sm:w-fit [&>button]:whitespace-nowrap max-sm:[&>button]:flex-1"
        />
      </div>

      {sesion.perdido && vista === "buscar" && (
        <Alert tone="warning">
          El pedido que estaba armando cambió en otro dispositivo y no se le pueden agregar productos.{" "}
          <button type="button" onClick={() => ir("pedido")} className="-my-2 py-2 font-semibold underline">Ver el pedido</button>
        </Alert>
      )}

      {asociar !== null ? (
        <AsociarCodigo
          key={`${sucursal}-${asociar}`}
          codigo={asociar}
          desde={desde}
          sucursal={sucursal}
          onListo={terminarAsociar}
          onCancelar={() => terminarAsociar(desde)}
        />
      ) : vista === "buscar" && enCatalogo ? (
        <PanelCatalogo
          key={sucursal}
          sucursal={sucursal}
          manejo={manejo}
          direccion={urlCatalogo}
          onVerPedido={() => ir("pedido")}
          onSalir={() => window.history.pushState(null, "", window.location.pathname)}
        />
      ) : vista === "buscar" ? (
        <PanelBuscar key={`${sucursal}-${vuelta}`} desdeCero={desdeCero} sucursal={sucursal} manejo={manejo} onVerPedido={() => ir("pedido")} onAsociar={asociarCodigo} onCatalogo={(f) => window.history.pushState(null, "", urlCatalogo(f))} onLinea={(slug) => window.history.pushState(null, "", urlLinea(slug))} />
      ) : vista === "pedido" ? (
        <PanelPedido key={sucursal} sucursal={sucursal} manejo={manejo} sesion={sesion} onBuscar={() => ir("buscar")} onOtro={() => { busqueda.current = ""; catalogo.current = ""; ir("buscar") }} />
      ) : (
        <PanelCaja key={sucursal} sucursal={sucursal} sesion={sesion} onModificar={() => ir("pedido")} />
      )}

      {/* Al alcance del pulgar. En la computadora se usa el lector, que escribe en el buscador. */}
      {vista !== "caja" && asociar === null && !(vista === "pedido" && abierto) && (
        <Button
          onClick={escanear}
          className="fixed bottom-4 left-4 z-30 h-14 rounded-full px-6 text-base shadow-lg md:right-6 md:bottom-6 md:left-auto lg:pointer-fine:hidden"
          style={{ marginBottom: "env(safe-area-inset-bottom)" }}
        >
          <ScanBarcode size={22} aria-hidden /> Escanear
        </Button>
      )}
      {linea && (
        <PantallaLinea
          key={`${sucursal}-${linea}`}
          slug={linea}
          sucursal={sucursal}
          manejo={manejo}
          bloqueado={sesion.perdido !== null}
          onVerPedido={() => ir("pedido")}
          onCerrar={() => window.history.pushState(null, "", window.location.pathname)}
        />
      )}
      {escaneando && (
        <Escaner
          sucursal={sucursal}
          onProducto={abrirEscaneado}
          onAsociar={(codigo) => asociarCodigo(codigo, null)}
          onBuscar={buscarEscribiendo}
          onCerrar={cerrarEscaner}
        />
      )}
    </div>
  )
}
