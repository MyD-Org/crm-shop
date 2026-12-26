import { requireSeccion } from "@/lib/admin-route-guard"
import { sucursalMostrador } from "@/lib/mostrador/contexto"
import { interpretarLectura } from "@/lib/mostrador/escaneo"
import { productosEscaneados, type ProductoMostrador } from "@/lib/mostrador/repo"
import { NO_STORE } from "@/lib/sucursales-respuestas"

// GET /api/admin/mostrador/codigo?c=&sucursal= — los productos de un código de barras o un QR del
// local (`c`: lo leído, tal cual). Lista vacía: no hay ninguno. Nunca devuelve costos.

export async function GET(req: Request) {
  const guard = await requireSeccion(req, "mostrador")
  if (!guard.ok) return guard.response
  const sucursal = await sucursalMostrador(req, guard.tenantId)
  if (!sucursal.ok) return sucursal.response

  const lectura = interpretarLectura(new URL(req.url).searchParams.get("c") ?? "")
  const items: ProductoMostrador[] =
    lectura.tipo === "invalido" ? [] : await productosEscaneados(guard.tenantId, sucursal.config, lectura)
  return Response.json({ items }, { headers: NO_STORE })
}
