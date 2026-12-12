import { NextResponse } from "next/server";
import { resolverPrincipal } from "@/lib/invitado-respuesta";
import { estadoPagoDelPedido } from "@/lib/pagos/estado-pago-pedido";
import { permitirAsync } from "@/lib/rate-limit";
import { getMarca } from "@/lib/marca";
import { elegirRegistro, textosDe } from "@/lib/registro";
import { mensajesRechazo } from "@/lib/pagos/tipos";

/** Una consulta cada 5 s durante unos minutos más las del detalle: holgado para quien espera bien. */
const MAX_CONSULTAS = 120;
const VENTANA_MS = 5 * 60_000;

/**
 * GET /api/pedidos/:id/pago — estado del pago de un pedido propio.
 *
 * Lo sondea el checkout mientras muestra "Estamos confirmando su pago" y lo dispara el detalle del
 * pedido en Mi cuenta cuando el pago sigue pendiente. Si hay un intento abierto, le pregunta al
 * procesador (sólo consulta) y registra el resultado: ver `estadoPagoDelPedido`. Un pedido ajeno
 * responde 404, igual que uno inexistente. Lo consulta también el invitado de ESE pedido, con su
 * token de compra en el header `X-Pedido-Token` (ver `lib/invitado-acceso.ts`).
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const r = await resolverPrincipal(req, id || null);
  if ("respuesta" in r) return r.respuesta;
  const { principal } = r;

  if (!await permitirAsync(`pago-estado:${principal.clave}`, MAX_CONSULTAS, VENTANA_MS)) {
    const { registro } = await getMarca();
    return NextResponse.json(
      { error: elegirRegistro(registro, "Demasiadas consultas. Espere unos minutos.", "Demasiadas consultas. Esperá unos minutos.") },
      { status: 429 },
    );
  }

  if (!id) return NextResponse.json({ error: "Falta el pedido." }, { status: 400 });

  // `?pago_mp=<payment_id>`: vuelve de Mercado Pago con ese pago (ver `estadoPagoDelPedido`).
  const pagoMp = new URL(req.url).searchParams.get("pago_mp");
  const estado = await estadoPagoDelPedido(
    id,
    principal.dueno,
    // Los rechazos con el trato de la marca (los muestra el checkout que espera el resultado).
    mensajesRechazo(textosDe((await getMarca()).registro)),
    pagoMp && /^\d{1,30}$/.test(pagoMp) ? { pagoMercadoPagoId: pagoMp } : {},
  );
  if (!estado) return NextResponse.json({ error: "No encontramos ese pedido." }, { status: 404 });

  return NextResponse.json(estado, { headers: { "Cache-Control": "no-store" } });
}
