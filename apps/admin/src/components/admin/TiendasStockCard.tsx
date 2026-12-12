"use client"

import { useState } from "react"
import { Card, Switch, useToast } from "@myd-org/ui"
import type { CuentasYAsignaciones } from "@/lib/alegra-cuentas-repo"
import type { SucursalDto } from "@/lib/sucursales-repo"
import { AVISO_SIN_SUCURSALES, TEXTO_STOCK_PROPIO, sucursalesDeTienda, type TiendaStockDto } from "@/lib/tiendas-stock"

// Stock propio por tienda (change `tiendas-separadas`, S1). SÓLO se monta para superadmin (lo
// decide la página; la API además lo exige). Con el interruptor encendido, el Shop de esa tienda
// sólo usa el stock, el retiro y el cobro de las sucursales de su cuenta de Alegra. Las sucursales
// propias se calculan con las asignaciones actuales de la pantalla (cambian al asignar cuentas).

interface Props {
  initialTiendas: TiendaStockDto[]
  sucursales: SucursalDto[]
  cuentas: CuentasYAsignaciones
}

export function TiendasStockCard({ initialTiendas, sucursales, cuentas }: Props) {
  const [tiendas, setTiendas] = useState(initialTiendas)
  const [guardando, setGuardando] = useState<string | null>(null)
  const { toast } = useToast()

  async function cambiar(t: TiendaStockDto, valor: boolean) {
    setGuardando(t.cuentaId)
    try {
      const res = await fetch("/api/admin/tiendas/stock-propio", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cuentaId: t.cuentaId, stockSoloPropio: valor }),
      })
      const json = (await res.json().catch(() => null)) as { error?: string; propagado?: unknown } | null
      if (!res.ok) {
        toast({ title: json?.error ?? "No pudimos guardar el cambio. Inténtelo nuevamente.", tone: "danger" })
        return
      }
      setTiendas((prev) => prev.map((x) => (x.cuentaId === t.cuentaId ? { ...x, stockSoloPropio: valor } : x)))
      const titulo = valor ? `${t.tienda} usa sólo el stock de sus sucursales` : `${t.tienda} vuelve a usar el stock de todas las sucursales`
      if (json?.propagado === true) toast({ title: titulo, tone: "success" })
      else toast({ title: titulo, description: "El Shop se actualizará en el próximo ciclo.", tone: "warning" })
    } catch {
      toast({ title: "Error de conexión. Inténtelo nuevamente.", tone: "danger" })
    } finally {
      setGuardando(null)
    }
  }

  return (
    <Card
      title="Tiendas"
      description="Con la opción activada, la tienda solo muestra y vende el stock de las sucursales de su cuenta de Alegra: no ofrece retiro, envío ni cobro desde sucursales de otra tienda. Los productos de la otra tienda se siguen mostrando, sin stock."
    >
      <ul className="flex flex-col gap-4">
        {tiendas.map((t) => {
          const propias = sucursalesDeTienda(t.cuenta, sucursales, cuentas)
          const sinSucursales = propias.length === 0
          const idAviso = `tienda-${t.cuentaId}-aviso`
          return (
            <li key={t.cuentaId} className="flex flex-col gap-1.5">
              <span className="text-sm font-medium" style={{ color: "var(--ink)" }}>{t.tienda}</span>
              <Switch
                id={`tienda-${t.cuentaId}-stock`}
                checked={t.stockSoloPropio}
                // Apagar siempre se puede (es el rollback); encender necesita sucursales propias.
                disabled={guardando !== null || (sinSucursales && !t.stockSoloPropio)}
                onCheckedChange={(v) => cambiar(t, v)}
                label={TEXTO_STOCK_PROPIO}
                aria-describedby={idAviso}
              />
              <p id={idAviso} className="text-xs" style={{ color: sinSucursales ? "var(--red)" : "var(--ink-soft)" }}>
                {sinSucursales ? AVISO_SIN_SUCURSALES : `Sucursales de esta tienda: ${propias.map((s) => s.nombre).join(", ")}.`}
              </p>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
