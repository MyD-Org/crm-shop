import { requireSeccion } from "@/lib/admin-route-guard"
import { sucursalMostrador } from "@/lib/mostrador/contexto"
import { listarPedidos } from "@/lib/mostrador/pedidos-repo"
import { NO_STORE } from "@/lib/sucursales-respuestas"

// GET /api/admin/mostrador/pedidos?sucursal= — los que se están armando, los que esperan en la caja y
// los cerrados hace poco.

export async function GET(req: Request) {
  const guard = await requireSeccion(req, "mostrador")
  if (!guard.ok) return guard.response
  const sucursal = await sucursalMostrador(req, guard.tenantId)
  if (!sucursal.ok) return sucursal.response
  return Response.json(await listarPedidos(guard.tenantId, sucursal.config), { headers: NO_STORE })
}
