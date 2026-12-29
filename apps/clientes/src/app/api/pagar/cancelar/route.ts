import { NextResponse } from "next/server";
import { origenDelMismoSitio } from "@/lib/invitado-guarda";
import { ipDelRequest } from "@/lib/ip-cliente";
import { verificarToken } from "@/lib/pedido-token";
import { cancelarPedidoDelComprador, respuestaSinCancelar } from "@/lib/pedido-cancelar";
import { permitirAsync } from "@/lib/rate-limit";
import { getMarca } from "@/lib/marca";
import { textosDe } from "@/lib/registro";
import { textosPagar } from "@/lib/pagar-textos";

/**
 * POST /api/pagar/cancelar — el invitado cancela su pedido pendiente desde el link «Pagar su pedido»
 * del mail (`/pagar/[token]`). Cuerpo `{ token }`: el MISMO token de propósito `pago` del link, que
 * es la autorización (el token de compra de las rutas del pedido no sirve: firma con otra subclave).
 *
 * - Sólo POST del mismo sitio con JSON (403): no se cancela desde otro sitio ni con un formulario.
 * - Límite por IP (nunca por token), como la página: un token adivinado no se prueba a ritmo de máquina.
 * - Token inválido, vencido, alterado, de otro propósito o tenant, pedido inexistente, con cuenta o que
 *   ya no se puede cancelar: el MISMO 404 genérico (no revela si el pedido existe). Un token inválido
 *   ni consulta la base.
 * - Mismas reglas que cancelar desde la cuenta (`lib/pedido-cancelar.ts`): pendiente, sin pagar, sin
 *   factura, sin comprobante informado; un cobro abierto se intenta cerrar en el procesador antes.
 * - Funciona con el flag `compra-invitado` apagado, como la página: el flag gobierna crear pedidos.
 */
const POR_MINUTO_Y_IP = 10;
const SIN_CACHE = { "Cache-Control": "no-store" };

async function noDisponible(): Promise<NextResponse> {
  const T = textosPagar(textosDe((await getMarca()).registro));
  return NextResponse.json({ error: T.noDisponible }, { status: 404, headers: SIN_CACHE });
}

export async function POST(req: Request) {
  if (
    !origenDelMismoSitio(req) ||
    !(req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")
  ) {
    return NextResponse.json({ error: "No pudimos procesar la solicitud." }, { status: 403, headers: SIN_CACHE });
  }

  const ip = ipDelRequest(req);
  if (!(await permitirAsync(`pagar-cancelar:ip:${ip ?? "desconocida"}`, POR_MINUTO_Y_IP, 60_000))) {
    const T = textosPagar(textosDe((await getMarca()).registro));
    return NextResponse.json(
      { error: T.limite },
      { status: 429, headers: { ...SIN_CACHE, "Retry-After": "60" } },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return noDisponible();
  }
  const token = body && typeof body === "object" ? (body as { token?: unknown }).token : undefined;
  if (typeof token !== "string") return noDisponible();

  const link = verificarToken(token, "pago");
  if (!link.ok) return noDisponible();

  const resultado = await cancelarPedidoDelComprador(
    link.orderId,
    { clerkUserId: null, invitadoOrderId: link.orderId },
    { invitado: true },
  );
  if (resultado === "no_cancelable") return noDisponible();
  if (resultado !== "cancelado") return respuestaSinCancelar(resultado, SIN_CACHE);
  return NextResponse.json({ ok: true }, { headers: SIN_CACHE });
}
