import { requireSeccion } from "@/lib/admin-route-guard"
import { interpretarBusqueda } from "@/lib/mostrador/busqueda"
import { leerFiltros, POR_PAGINA } from "@/lib/mostrador/catalogo"
import { productosDelCatalogo, verCatalogo } from "@/lib/mostrador/catalogo-repo"
import { sucursalMostrador } from "@/lib/mostrador/contexto"
import { NO_STORE } from "@/lib/sucursales-respuestas"

// GET /api/admin/mostrador/catalogo?cat=&exterior=1&stock=1&desdePrecio=&hastaPrecio=&orden=&q=&<grupo>=
// El principio del catálogo con fotos, el orden completo y cuántos hay por filtro. Los grupos están
// en `lib/mostrador/catalogo.ts`. Con `id` (hasta una página), sólo esos productos. Nunca devuelve costos.

export async function GET(req: Request) {
  const guard = await requireSeccion(req, "mostrador")
  if (!guard.ok) return guard.response
  const sucursal = await sucursalMostrador(req, guard.tenantId)
  if (!sucursal.ok) return sucursal.response

  const params = new URL(req.url).searchParams
  const ids = params.getAll("id").slice(0, POR_PAGINA)
  if (ids.length > 0) {
    return Response.json({ items: await productosDelCatalogo(guard.tenantId, sucursal.config, ids) }, { headers: NO_STORE })
  }
  const filtros = leerFiltros(params)
  const resultado = await verCatalogo(guard.tenantId, sucursal.config, filtros, interpretarBusqueda(filtros.q))
  return Response.json(resultado, { headers: NO_STORE })
}
