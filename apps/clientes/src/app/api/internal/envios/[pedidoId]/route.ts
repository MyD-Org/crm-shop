import { NextResponse, after } from "next/server";
import { anotarTracking, leerTracking } from "@/lib/envios/despacho";
import { avisarSeguimiento } from "@/lib/pedido-avisos";
import { bearerMatches } from "@/lib/secure-compare";
import { esIdPedido } from "@/lib/pedido-vista";

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

/**
 * PATCH /api/internal/envios/[pedidoId] `{ tracking }` — contrato CRM → Shop: anota o corrige el número de
 * seguimiento del envío cargado. La primera vez el comprador recibe un mail. Bearer `SHOP_CRM_SECRET`.
 */
export async function PATCH(req: Request, { params }: { params: Promise<{ pedidoId: string }> }) {
  if (!bearerMatches(req.headers.get("authorization"), process.env.SHOP_CRM_SECRET)) return json({ error: "unauthorized" }, 401);
  const { pedidoId } = await params;
  const body = (await req.json().catch(() => null)) as { tracking?: unknown } | null;
  const tracking = leerTracking(body?.tracking);
  if (!esIdPedido(pedidoId) || !tracking) {
    return json({ error: "El número de seguimiento no es válido.", motivo: "dato_invalido", campo: "tracking" }, 400);
  }
  const r = await anotarTracking(pedidoId, tracking);
  if (!r.ok) return json({ error: "El pedido no tiene un envío cargado.", motivo: "sin_envio" }, 409);
  if (r.avisar) after(() => avisarSeguimiento(pedidoId));
  return json({ ok: true, tracking });
}
