import { NextResponse } from "next/server";
import { despacharEnvio, type AccionEnvio } from "@/lib/envios/despacho";
import { esIdPedido } from "@/lib/pedido-vista";
import { bearerMatches } from "@/lib/secure-compare";

// Token + carga en el transportista (15 s de tope) con margen.
export const maxDuration = 60;

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
const ACCIONES: readonly unknown[] = ["cargar", "reintentar", "reemplazar"] satisfies AccionEnvio[];

/**
 * POST /api/internal/envios — contrato CRM → Shop: cargar el envío de un pedido en su transportista.
 *
 * Body `{ pedidoId, accion: "cargar" | "reintentar" | "reemplazar", destinatario, direccion, bulto, valorDeclarado,
 * operador }`; `reemplazar` exige además `referencia` (la que reemplaza; 409 `cambio` si ya no es la viva). Responde 200 `{ estado: "cargado" | "error" | "sin_confirmar", referencia, error }`: un rechazo del
 * transportista es un resultado, no una falla del endpoint. 400 (`campo`), 404 o 409 (`motivo`) si no se llegó a
 * llamar. El servicio y la sucursal salen del pedido. Autenticado con `SHOP_CRM_SECRET` (Bearer).
 */
export async function POST(req: Request) {
  if (!bearerMatches(req.headers.get("authorization"), process.env.SHOP_CRM_SECRET)) return json({ error: "unauthorized" }, 401);
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.pedidoId !== "string" || !esIdPedido(body.pedidoId) || !ACCIONES.includes(body.accion)) return json({ error: "body_invalido", motivo: "body_invalido" }, 400);
  try {
    const r = await despacharEnvio({
      pedidoId: body.pedidoId,
      accion: body.accion as AccionEnvio,
      cuerpo: body,
      operador: typeof body.operador === "string" ? body.operador : "",
    });
    if (r.ok) return json({ estado: r.estado, referencia: r.referencia, error: r.error });
    return json({ error: r.error, motivo: r.motivo, ...(r.campo ? { campo: r.campo } : {}) }, r.status);
  } catch (err) {
    console.error("[internal/envios] no se pudo cargar:", (err as Error)?.name ?? "error");
    return json({ error: "No se pudo cargar el envío.", motivo: "interno" }, 500);
  }
}
