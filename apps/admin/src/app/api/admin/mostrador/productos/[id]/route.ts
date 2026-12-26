import { requireSeccion } from "@/lib/admin-route-guard"
import { sucursalMostrador } from "@/lib/mostrador/contexto"
import { leerProducto } from "@/lib/mostrador/repo"
import { idDeRuta } from "@/lib/shop-media"
import { noEncontrado, NO_STORE } from "@/lib/sucursales-respuestas"

// GET /api/admin/mostrador/productos/[id]?sucursal= — ficha de un producto. Nunca devuelve costos.

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireSeccion(req, "mostrador")
  if (!guard.ok) return guard.response
  const sucursal = await sucursalMostrador(req, guard.tenantId)
  if (!sucursal.ok) return sucursal.response

  const producto = await leerProducto(guard.tenantId, sucursal.config, idDeRuta((await params).id))
  if (!producto) return noEncontrado()
  return Response.json(producto, { headers: NO_STORE })
}
