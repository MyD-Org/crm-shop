import { requireSeccion } from "@/lib/admin-route-guard"
import { sucursalMostrador } from "@/lib/mostrador/contexto"
import { esSlug } from "@/lib/mostrador/lineas"
import { leerLinea } from "@/lib/mostrador/lineas-repo"
import { noEncontrado, NO_STORE } from "@/lib/sucursales-respuestas"

// GET /api/admin/mostrador/lineas/[slug]?sucursal=: el catálogo completo de una línea, con el precio y
// el stock de la sucursal. Nunca devuelve costos.
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const guard = await requireSeccion(req, "mostrador")
  if (!guard.ok) return guard.response
  const sucursal = await sucursalMostrador(req, guard.tenantId)
  if (!sucursal.ok) return sucursal.response

  const { slug } = await params
  const linea = esSlug(slug) ? await leerLinea(guard.tenantId, sucursal.config, slug) : null
  return linea ? Response.json(linea, { headers: NO_STORE }) : noEncontrado()
}
