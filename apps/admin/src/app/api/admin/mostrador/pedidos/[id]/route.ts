import { requireSeccion, type AdminGuardUser } from "@/lib/admin-route-guard"
import { esIdCliente } from "@/lib/mostrador/clientes"
import type { ConfigActiva } from "@/lib/mostrador/config-repo"
import { sucursalMostrador } from "@/lib/mostrador/contexto"
import { esMedio, esUuid, esVersion, validarEntradaPedido } from "@/lib/mostrador/pedido"
import { cambiarCliente, cambiarEstado, descartarPedido, guardarPedido, soltarPedido, tomarPedido } from "@/lib/mostrador/pedidos-repo"
import { pedidoInvalido, respuestaPedido } from "@/lib/mostrador/pedidos-respuestas"
import { noEncontrado } from "@/lib/sucursales-respuestas"

// /api/admin/mostrador/pedidos/[id]?sucursal=
//
// PUT { toma, cliente?, medio, items:[{ id, cantidad }], enviar? }: guarda el pedido que está armando
// un dispositivo (la primera vez lo crea) y con `enviar` lo manda a la caja. Los precios los pone el
// servidor. `toma` la genera el dispositivo: si otro vendedor siguió el pedido → 409.
//
// PATCH, del vendedor: { accion: "tomar" | "soltar" | "descartar", toma }.
// PATCH, de la caja: { version, estado, medio? } → cobrado, anulado o de vuelta en la caja; o
// { version, cliente }: pone, cambia o quita (null) el cliente. Con una `version` vieja → 409: nadie
// cobra un pedido que cambió.

type Ctx = { params: Promise<{ id: string }> }

type Pedido =
  | { ok: false; response: Response }
  | { ok: true; tenantId: string; user: AdminGuardUser; config: ConfigActiva; id: string; body: Record<string, unknown> }

async function leer(req: Request, ctx: Ctx): Promise<Pedido> {
  const guard = await requireSeccion(req, "mostrador")
  if (!guard.ok) return guard
  const sucursal = await sucursalMostrador(req, guard.tenantId)
  if (!sucursal.ok) return sucursal
  const { id } = await ctx.params
  if (!esUuid(id)) return { ok: false, response: noEncontrado() }
  const body = await req.json().catch(() => null)
  if (!body || typeof body !== "object") return { ok: false, response: pedidoInvalido() }
  return { ok: true, tenantId: guard.tenantId, user: guard.user, config: sucursal.config, id, body }
}

export async function PUT(req: Request, ctx: Ctx) {
  const p = await leer(req, ctx)
  if (!p.ok) return p.response
  const { toma, enviar = false } = p.body
  const entrada = validarEntradaPedido(p.body)
  if (!entrada || !esUuid(toma) || typeof enviar !== "boolean") return pedidoInvalido()
  return respuestaPedido(await guardarPedido(p.tenantId, p.config, p.id, { ...entrada, toma, enviar }, p.user.id))
}

export async function PATCH(req: Request, ctx: Ctx) {
  const p = await leer(req, ctx)
  if (!p.ok) return p.response
  const { accion, toma, version, estado, medio, cliente } = p.body
  if (accion !== undefined) {
    if (!esUuid(toma)) return pedidoInvalido()
    if (accion === "tomar") return respuestaPedido(await tomarPedido(p.tenantId, p.config, p.id, toma, p.user.id))
    if (accion === "soltar") return respuestaPedido(await soltarPedido(p.tenantId, p.config, p.id, toma))
    if (accion === "descartar") return respuestaPedido(await descartarPedido(p.tenantId, p.config, p.id, toma, p.user.id))
    return pedidoInvalido()
  }
  if (!esVersion(version)) return pedidoInvalido()
  if (estado === undefined && (cliente === null || esIdCliente(cliente))) {
    return respuestaPedido(await cambiarCliente(p.tenantId, p.config, p.id, version, cliente))
  }
  if (estado === "cobrado" && esMedio(medio)) {
    return respuestaPedido(await cambiarEstado(p.tenantId, p.config, p.id, version, { estado, medio }, p.user.id))
  }
  if (estado === "anulado" || estado === "en_caja") {
    return respuestaPedido(await cambiarEstado(p.tenantId, p.config, p.id, version, { estado }, p.user.id))
  }
  return pedidoInvalido()
}
