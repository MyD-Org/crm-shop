"use client"

import { useRef, useState } from "react"
import { useSearchParams } from "next/navigation"
import { SegmentedControl, Select } from "@myd-org/ui"
import { useBorrador } from "./borrador"
import { PanelBuscar } from "./PanelBuscar"
import { PanelCaja } from "./PanelCaja"
import { PanelPedido } from "./PanelPedido"

type Vista = "buscar" | "pedido" | "caja"

export function MostradorClient({ sucursales }: { sucursales: { slug: string; nombre: string }[] }) {
  const params = useSearchParams()
  const v = params.get("v")
  const vista: Vista = v === "pedido" || v === "caja" ? v : "buscar"
  const [sucursal, setSucursal] = useState(sucursales[0].slug)
  const manejo = useBorrador(sucursal)
  // Al volver a Buscar se retoma la búsqueda que había, en la lista.
  const busqueda = useRef("")
  const enPedido = manejo.borrador?.renglones.length ?? 0

  function ir(destino: Vista) {
    if (destino === vista) return
    if (vista === "buscar") busqueda.current = params.get("q") ?? ""
    const q = busqueda.current && `?${new URLSearchParams({ q: busqueda.current })}`
    window.history.pushState(null, "", destino === "buscar" ? q || window.location.pathname : `?v=${destino}`)
  }

  // pb-20 en el celular: el botón de menú flotante no tapa lo último de la pantalla.
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 pb-20 md:pb-0" style={{ color: "var(--ink)" }}>
      {/* En el celular la ficha de un producto ocupa toda la pantalla. */}
      <div className={vista === "buscar" && params.get("p") ? "hidden flex-col gap-3 lg:flex" : "flex flex-col gap-3"}>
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

      {vista === "buscar" ? (
        <PanelBuscar key={sucursal} sucursal={sucursal} manejo={manejo} onVerPedido={() => ir("pedido")} />
      ) : vista === "pedido" ? (
        <PanelPedido key={sucursal} sucursal={sucursal} manejo={manejo} onBuscar={() => ir("buscar")} onOtro={() => { busqueda.current = ""; ir("buscar") }} />
      ) : (
        <PanelCaja key={sucursal} sucursal={sucursal} manejo={manejo} onModificar={() => ir("pedido")} />
      )}
    </div>
  )
}
