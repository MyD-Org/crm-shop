import { requireSeccion } from "@/lib/admin-route-guard"
import { listarLineas } from "@/lib/mostrador/lineas-repo"
import { NO_STORE } from "@/lib/sucursales-respuestas"

// GET /api/admin/mostrador/lineas: las líneas con catálogo propio, para el inicio del Mostrador.
export async function GET(req: Request) {
  const guard = await requireSeccion(req, "mostrador")
  if (!guard.ok) return guard.response
  return Response.json({ lineas: await listarLineas(guard.tenantId) }, { headers: NO_STORE })
}
