import { eq } from "drizzle-orm"
import { notFound } from "next/navigation"
import { getDb } from "@/db"
import { tenants } from "@/db/schema"
import { accesoSeccion } from "@/lib/secciones-acceso"
import { listarSucursales, toSucursalDto } from "@/lib/sucursales-repo"
import { listarCuentas } from "@/lib/alegra-cuentas-repo"
import { leerTiendasFuente } from "@/lib/precios-fuente-tiendas"
import type { TiendaStockDto } from "@/lib/tiendas-stock"
import { SucursalesTab } from "@/components/admin/SucursalesTab"

export const dynamic = "force-dynamic"

// Sucursales: dato maestro con alta, baja y estado, por eso es una sección
// propia del menú (grupo Datos) y no una pestaña de configuración. Sección Sucursales (sin ella → 404).
export default async function SucursalesPage() {
  const guard = await accesoSeccion("sucursales")
  if (!guard) notFound()

  // Stock propio por tienda (tiendas-separadas, S1): sólo el superadmin lo ve y lo cambia.
  const esSuperadmin = guard.role === "superadmin"
  const [sucursales, cuentas, [tenant], tiendas] = await Promise.all([
    listarSucursales(guard.tenantId),
    listarCuentas(guard.tenantId),
    getDb()
      .select({ receiptsEmail: tenants.receiptsEmail })
      .from(tenants)
      .where(eq(tenants.id, guard.tenantId)),
    esSuperadmin ? leerTiendasFuente(guard.tenantId) : Promise.resolve(null),
  ])
  const initialTiendas: TiendaStockDto[] | undefined = tiendas?.map((t) => ({
    cuentaId: t.cuentaId,
    cuenta: t.cuenta,
    tienda: t.tienda,
    principal: t.principal,
    stockSoloPropio: t.stockSoloPropio,
  }))

  return (
    <div className="p-4 md:p-6">
      {/* pl-10 md:pl-0: en mobile corre el título para que no lo tape el botón ☰ del sidebar. */}
      <div className="mb-6 pl-10 md:pl-0">
        <h1 className="text-lg font-semibold" style={{ color: "var(--ink)" }}>Sucursales</h1>
        <p className="text-sm mt-0.5" style={{ color: "var(--ink-soft)" }}>
          Locales de retiro, cuentas de Alegra y reglas de venta del negocio
        </p>
      </div>
      <SucursalesTab
        initialSucursales={sucursales.map(toSucursalDto)}
        initialCuentas={cuentas}
        initialReceiptsEmail={tenant?.receiptsEmail ?? ""}
        initialTiendas={initialTiendas}
      />
    </div>
  )
}
