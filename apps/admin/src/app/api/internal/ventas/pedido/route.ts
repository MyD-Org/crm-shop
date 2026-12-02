import { despues } from "@/lib/ventas-alertas/despues"
import { trasCambioPedido } from "@/lib/ventas-alertas/servicio"
import { bearerMatches } from "@/lib/secure-compare"
import { getTenantByIdFromDb } from "@/lib/tenants"

// POST /api/internal/ventas/pedido — el Shop avisa que cambió el cobro en línea de un pedido
// (aprobado o revertido). Contrato: platform contracts (ping de venta). El CRM no confía en nada
// del cuerpo más que en los ids: lee el pedido de la base y lo reconcilia con lo ya avisado
// (`sincronizarPedido`), en un `after()`.
//
// - Auth: Authorization: Bearer <VENTAS_AVISO_SECRET>. Sin secreto configurado → 401 (falla cerrada).
// - Body: { tenantId: string, pedidoId: uuid }.
// - Responde rápido: 200 { ok: true } aunque el pedido no exista (no se confirma qué existe).

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const TENANT_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i

export async function POST(req: Request) {
  if (!bearerMatches(req.headers.get("authorization"), process.env.VENTAS_AVISO_SECRET)) {
    return Response.json({ error: "unauthorized" }, { status: 401 })
  }
  const body = (await req.json().catch(() => null)) as { tenantId?: unknown; pedidoId?: unknown } | null
  const tenantId = typeof body?.tenantId === "string" ? body.tenantId : ""
  const pedidoId = typeof body?.pedidoId === "string" ? body.pedidoId : ""
  if (!TENANT_RE.test(tenantId) || !UUID_RE.test(pedidoId)) {
    return Response.json({ error: "invalid_body" }, { status: 400 })
  }
  try {
    if (await getTenantByIdFromDb(tenantId)) despues(() => trasCambioPedido(tenantId, pedidoId))
  } catch {
    return Response.json({ error: "internal_error" }, { status: 500 })
  }
  return Response.json({ ok: true })
}
