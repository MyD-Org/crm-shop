import { notFound } from "next/navigation"
import { MostradorClient } from "@/components/admin/mostrador/MostradorClient"
import { configsActivas } from "@/lib/mostrador/config-repo"
import { accesoSeccion } from "@/lib/secciones-acceso"

export const dynamic = "force-dynamic"

// Mostrador: consulta de precio y stock en el local. Sin la sección, sin flag o sin configuración
// activa → 404.
export default async function MostradorPage() {
  const acceso = await accesoSeccion("mostrador")
  if (!acceso) notFound()
  const activas = await configsActivas(acceso.tenantId)
  if (activas.length === 0) notFound()

  return (
    <div className="p-4 md:p-6">
      <MostradorClient sucursales={activas.map((c) => ({ slug: c.sucursal, nombre: c.nombre }))} />
    </div>
  )
}
