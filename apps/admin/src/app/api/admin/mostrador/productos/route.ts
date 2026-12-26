import { requireSeccion } from "@/lib/admin-route-guard"
import { interpretarBusqueda } from "@/lib/mostrador/busqueda"
import { sucursalMostrador } from "@/lib/mostrador/contexto"
import { buscarProductos, type ResultadoBusqueda } from "@/lib/mostrador/repo"
import { NO_STORE } from "@/lib/sucursales-respuestas"

// GET /api/admin/mostrador/productos?q=&sucursal= — búsqueda del Mostrador. Nunca devuelve costos.

const VACIO: ResultadoBusqueda = { items: [], parcial: false, hayMas: false }

export async function GET(req: Request) {
  const guard = await requireSeccion(req, "mostrador")
  if (!guard.ok) return guard.response
  const sucursal = await sucursalMostrador(req, guard.tenantId)
  if (!sucursal.ok) return sucursal.response

  const busqueda = interpretarBusqueda(new URL(req.url).searchParams.get("q") ?? "")
  const resultado = busqueda ? await buscarProductos(guard.tenantId, sucursal.config, busqueda) : VACIO
  return Response.json(resultado, { headers: NO_STORE })
}
