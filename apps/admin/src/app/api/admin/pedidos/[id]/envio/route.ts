import { adminNotFoundResponse, requireSeccion } from "@/lib/admin-route-guard"
import { cuerpoDespacho, esAccionDespacho, leerDespacho, pedirAlShop, type RespuestaShop } from "@/lib/envio-despacho"
import { getPedido } from "@/lib/pedidos-repo"

// Despacho por transportista del detalle de pedido (change `envios-multiproveedor`).
//
//   GET   → DespachoDto: envío cargado (si hay) y formulario precargado.
//   POST  { accion: "cargar" | "reintentar" | "reemplazar", formulario, referencia? } → DespachoDto. `referencia` = la
//         que se reemplaza. Un rechazo del
//         transportista es 200 con `envio.estado = "error"` y su motivo: quedó registrado.
//   PATCH { tracking } → DespachoDto. El primer número le manda un mail al comprador (lo manda el Shop).
//
// El CRM no habla con el transportista: se lo pide al Shop donde se hizo el pedido, que tiene las credenciales.
// El valor declarado y el operador salen del servidor. Pedido inexistente, ajeno o sin transportista → el mismo 404.

export const maxDuration = 60

const NO_STORE = { "Cache-Control": "private, no-store" }
type IdParams = { params: Promise<{ id: string }> }

const fail = (status: number, code: string, error: string, extra: Record<string, unknown> = {}) =>
  Response.json({ error, code, ...extra }, { status, headers: NO_STORE })

async function conPedido(
  req: Request,
  { params }: IdParams,
  hacer?: (pedido: NonNullable<Awaited<ReturnType<typeof getPedido>>>["pedido"], operador: string, tenantId: string) => Promise<RespuestaShop | Response>,
): Promise<Response> {
  const guard = await requireSeccion(req, "pedidos")
  if (!guard.ok) return guard.response
  const { id } = await params
  try {
    const found = await getPedido(guard.tenantId, id)
    const actual = found && (await leerDespacho(guard.tenantId, found.pedido))
    if (!found || !actual) return adminNotFoundResponse()
    if (!hacer) return Response.json(actual, { headers: NO_STORE })

    const r = await hacer(found.pedido, guard.user.name, guard.tenantId)
    if (r instanceof Response) return r
    // Sin datos del comprador: ids, actor y resultado.
    console.info(
      JSON.stringify({
        event: `shop_order_envio_${req.method === "POST" ? "despacho" : "seguimiento"}`,
        tenant: guard.tenantId,
        orderId: id,
        actor: { id: guard.user.id, name: guard.user.name },
        resultado: r.ok ? (r.cuerpo.estado ?? "ok") : r.code,
      }),
    )
    if (!r.ok) return fail(r.status, r.code, r.error, r.campo ? { campo: r.campo } : {})
    return Response.json(await leerDespacho(guard.tenantId, found.pedido), { headers: NO_STORE })
  } catch (err) {
    console.error("[admin/pedidos/envio] error", { tenant: guard.tenantId, orderId: id, err: err instanceof Error ? err.name : "error" })
    return fail(500, "internal", "No se pudo procesar el envío. Actualice la página e inténtelo nuevamente.")
  }
}

export const GET = (req: Request, ctx: IdParams) => conPedido(req, ctx)

export const POST = (req: Request, ctx: IdParams) =>
  conPedido(req, ctx, async (pedido, operador, tenantId) => {
    const body = (await req.json().catch(() => null)) as { accion?: unknown; formulario?: unknown; referencia?: unknown } | null
    if (!esAccionDespacho(body?.accion)) return fail(400, "invalid", "Los datos enviados no son válidos.")
    return pedirAlShop(tenantId, pedido.sitioOrigen, "POST", "/api/internal/envios", cuerpoDespacho(pedido, body.accion, body.formulario, operador, body.referencia))
  })

export const PATCH = (req: Request, ctx: IdParams) =>
  conPedido(req, ctx, async (pedido, _operador, tenantId) => {
    const body = (await req.json().catch(() => null)) as { tracking?: unknown } | null
    if (typeof body?.tracking !== "string" || !body.tracking.trim()) {
      return fail(400, "invalid", "Indique el número de seguimiento.", { campo: "tracking" })
    }
    return pedirAlShop(tenantId, pedido.sitioOrigen, "PATCH", `/api/internal/envios/${pedido.id}`, { tracking: body.tracking })
  })
