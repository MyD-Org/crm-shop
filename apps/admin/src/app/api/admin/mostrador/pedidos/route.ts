import { requireSeccion } from "@/lib/admin-route-guard"
import { sucursalMostrador } from "@/lib/mostrador/contexto"
import { esUuid, validarEntradaPedido } from "@/lib/mostrador/pedido"
import { crearPedido, listarPedidos } from "@/lib/mostrador/pedidos-repo"
import { pedidoInvalido, respuestaPedido } from "@/lib/mostrador/pedidos-respuestas"
import { NO_STORE } from "@/lib/sucursales-respuestas"

// /api/admin/mostrador/pedidos?sucursal= — GET: los que esperan en la caja y los cerrados hace poco.
// POST { id, nombre?, cliente?, medio, items:[{ id, cantidad }] }: lo envía a la caja; los precios los pone el
// servidor y repetir el envío con el mismo `id` no crea otro.

export async function GET(req: Request) {
  const guard = await requireSeccion(req, "mostrador")
  if (!guard.ok) return guard.response
  const sucursal = await sucursalMostrador(req, guard.tenantId)
  if (!sucursal.ok) return sucursal.response
  return Response.json(await listarPedidos(guard.tenantId, sucursal.config), { headers: NO_STORE })
}

export async function POST(req: Request) {
  const guard = await requireSeccion(req, "mostrador")
  if (!guard.ok) return guard.response
  const sucursal = await sucursalMostrador(req, guard.tenantId)
  if (!sucursal.ok) return sucursal.response

  const body = await req.json().catch(() => null)
  const entrada = validarEntradaPedido(body)
  if (!entrada || !esUuid(body.id)) return pedidoInvalido()
  return respuestaPedido(await crearPedido(guard.tenantId, sucursal.config, body.id, entrada, guard.user.id), 201)
}
