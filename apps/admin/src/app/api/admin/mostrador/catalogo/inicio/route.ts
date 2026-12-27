import { requireSeccion } from "@/lib/admin-route-guard"
import { inicioCatalogo } from "@/lib/mostrador/catalogo-repo"
import { sucursalMostrador } from "@/lib/mostrador/contexto"
import { NO_STORE } from "@/lib/sucursales-respuestas"

// GET /api/admin/mostrador/catalogo/inicio — las categorías con productos para vender y su foto.

export async function GET(req: Request) {
  const guard = await requireSeccion(req, "mostrador")
  if (!guard.ok) return guard.response
  const sucursal = await sucursalMostrador(req, guard.tenantId)
  if (!sucursal.ok) return sucursal.response
  return Response.json(await inicioCatalogo(guard.tenantId, sucursal.config), { headers: NO_STORE })
}
