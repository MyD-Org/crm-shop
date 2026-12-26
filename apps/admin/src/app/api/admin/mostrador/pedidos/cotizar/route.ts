import { requireSeccion } from "@/lib/admin-route-guard"
import { sucursalMostrador } from "@/lib/mostrador/contexto"
import { validarItems } from "@/lib/mostrador/pedido"
import { pedidoInvalido } from "@/lib/mostrador/pedidos-respuestas"
import { cotizarRenglones } from "@/lib/mostrador/repo"
import { NO_STORE } from "@/lib/sucursales-respuestas"

// POST /api/admin/mostrador/pedidos/cotizar?sucursal= { items:[{ id, cantidad }] } — precios y stock
// de este momento para un pedido que todavía no se envió. No guarda nada. Nunca devuelve costos.

export async function POST(req: Request) {
  const guard = await requireSeccion(req, "mostrador")
  if (!guard.ok) return guard.response
  const sucursal = await sucursalMostrador(req, guard.tenantId)
  if (!sucursal.ok) return sucursal.response

  const items = validarItems((await req.json().catch(() => null))?.items)
  if (!items) return pedidoInvalido()
  return Response.json(await cotizarRenglones(guard.tenantId, sucursal.config, items), { headers: NO_STORE })
}
