/**
 * Ping al CRM cuando el cobro en línea de un pedido entra o sale de "pagado" (alertas de venta del
 * bot de Telegram; contrato en `platform`, endpoint `/api/internal/ventas/pedido` del CRM). SOLO
 * servidor.
 *
 * Manda sólo ids: el CRM lee el pedido de la base y decide qué avisar. Nunca lanza ni demora el
 * cobro más de unos segundos: si el ping se pierde, el CRM lo recupera solo (red del webhook de
 * Alegra y cron diario). Sin `CRM_ADMIN_URL` o `VENTAS_AVISO_SECRET` no hace nada.
 */
import { shopTenantId } from "./tenant";

const TIMEOUT_MS = 4_000;

export async function avisarVentaAlCrm(pedidoId: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  const base = process.env.CRM_ADMIN_URL?.trim().replace(/\/+$/, "");
  const secreto = process.env.VENTAS_AVISO_SECRET?.trim();
  if (!base || !secreto) return;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetchImpl(`${base}/api/internal/ventas/pedido`, {
      method: "POST",
      headers: { authorization: `Bearer ${secreto}`, "content-type": "application/json" },
      body: JSON.stringify({ tenantId: shopTenantId(), pedidoId }),
      signal: controller.signal,
    });
    if (!res.ok) console.warn(`[aviso-crm-venta] status=${res.status}`);
  } catch {
    console.warn("[aviso-crm-venta] sin respuesta del CRM");
  } finally {
    clearTimeout(timer);
  }
}
