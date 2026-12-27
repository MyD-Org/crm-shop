import { requireSeccion, type AdminGuardUser } from "@/lib/admin-route-guard"
import { esIdCliente } from "@/lib/mostrador/clientes"
import type { ConfigActiva } from "@/lib/mostrador/config-repo"
import { sucursalMostrador } from "@/lib/mostrador/contexto"
import { esMedio, esUuid, esVersion, validarEntradaPedido } from "@/lib/mostrador/pedido"
import { cambiarCliente, cambiarEstado, modificarPedido } from "@/lib/mostrador/pedidos-repo"
import { pedidoInvalido, respuestaPedido } from "@/lib/mostrador/pedidos-respuestas"
import { noEncontrado } from "@/lib/sucursales-respuestas"

// /api/admin/mostrador/pedidos/[id]?sucursal= — PUT { version, nombre?, cliente?, medio, items }: cambia
// un pedido que está en la caja. PATCH { version, estado, medio? }: cobrado, anulado o de vuelta en la
// caja; o { version, cliente }: pone, cambia o quita (null) el cliente. Con una `version` vieja → 409:
// nadie cobra ni pisa un pedido que cambió.

type Ctx = { params: Promise<{ id: string }> }

type Pedido =
  | { ok: false; response: Response }
  | { ok: true; tenantId: string; user: AdminGuardUser; config: ConfigActiva; id: string; version: number; body: Record<string, unknown> }

async function leer(req: Request, ctx: Ctx): Promise<Pedido> {
  const guard = await requireSeccion(req, "mostrador")
  if (!guard.ok) return guard
  const sucursal = await sucursalMostrador(req, guard.tenantId)
  if (!sucursal.ok) return sucursal
  const { id } = await ctx.params
  if (!esUuid(id)) return { ok: false, response: noEncontrado() }
  const body = await req.json().catch(() => null)
  if (!esVersion(body?.version)) return { ok: false, response: pedidoInvalido() }
  return { ok: true, tenantId: guard.tenantId, user: guard.user, config: sucursal.config, id, version: body.version, body }
}

export async function PUT(req: Request, ctx: Ctx) {
  const p = await leer(req, ctx)
  if (!p.ok) return p.response
  const entrada = validarEntradaPedido(p.body)
  if (!entrada) return pedidoInvalido()
  return respuestaPedido(await modificarPedido(p.tenantId, p.config, p.id, p.version, entrada))
}

export async function PATCH(req: Request, ctx: Ctx) {
  const p = await leer(req, ctx)
  if (!p.ok) return p.response
  const { estado, medio, cliente } = p.body
  if (estado === undefined && (cliente === null || esIdCliente(cliente))) {
    return respuestaPedido(await cambiarCliente(p.tenantId, p.config, p.id, p.version, cliente))
  }
  if (estado === "cobrado" && esMedio(medio)) {
    return respuestaPedido(await cambiarEstado(p.tenantId, p.config, p.id, p.version, { estado, medio }, p.user.id))
  }
  if (estado === "anulado" || estado === "en_caja") {
    return respuestaPedido(await cambiarEstado(p.tenantId, p.config, p.id, p.version, { estado }, p.user.id))
  }
  return pedidoInvalido()
}
