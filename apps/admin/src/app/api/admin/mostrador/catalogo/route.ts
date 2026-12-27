import { requireSeccion } from "@/lib/admin-route-guard"
import { interpretarBusqueda } from "@/lib/mostrador/busqueda"
import { leerFiltros, MAX_DESDE } from "@/lib/mostrador/catalogo"
import { verCatalogo } from "@/lib/mostrador/catalogo-repo"
import { sucursalMostrador } from "@/lib/mostrador/contexto"
import { NO_STORE } from "@/lib/sucursales-respuestas"

// GET /api/admin/mostrador/catalogo?cat=&montaje=&tono=&color=&marca=&exterior=1&stock=1&q=&desde=
// Una página del catálogo con fotos y cuántos hay por filtro. Nunca devuelve costos.

export async function GET(req: Request) {
  const guard = await requireSeccion(req, "mostrador")
  if (!guard.ok) return guard.response
  const sucursal = await sucursalMostrador(req, guard.tenantId)
  if (!sucursal.ok) return sucursal.response

  const params = new URL(req.url).searchParams
  const filtros = leerFiltros(params)
  const desde = Number(params.get("desde") ?? 0)
  const fila = Number.isInteger(desde) && desde > 0 ? Math.min(desde, MAX_DESDE) : 0
  const resultado = await verCatalogo(guard.tenantId, sucursal.config, filtros, interpretarBusqueda(filtros.q), fila)
  return Response.json(resultado, { headers: NO_STORE })
}
