import { NextResponse } from "next/server";
import { rechazoInvitadoNoCancela, resolverPrincipal } from "@/lib/invitado-respuesta";
import { lineasDelPedidoParaCarrito } from "@/lib/pedidos";
import { cancelarPedidoDelComprador, respuestaSinCancelar } from "@/lib/pedido-cancelar";

/**
 * POST /api/pedidos/:id/cancelar — cancela un pedido pendiente propio.
 *
 * Se llama desde el checkout cuando el comprador quiere abandonar el pedido
 * que dejó a medias y armar uno nuevo, y desde Mi cuenta. Devuelve sus líneas (`items`) para que
 * vuelvan al carrito. El backend filtra por dueño y por
 * estado `pendiente`: sin esos filtros alguien podría adivinar ids ajenos, y
 * un pedido ya pagado no se cancela por acá — para eso está la devolución.
 *
 * Tampoco se cancela con un pago en curso: si después se aprobara, quedaría un
 * pedido cancelado y cobrado. Primero se intenta cerrar ese pago en el
 * proveedor (igual que antes de un reintento de cobro); si no se puede, 409.
 * La regla vive en `lib/pedido-cancelar.ts` (la comparte el link del mail del invitado).
 *
 * El token de COMPRA del invitado no cancela (403): el invitado cancela desde el link «Pagar su
 * pedido» del mail (`POST /api/pagar/cancelar`). Sin credencial, el 401 de siempre.
 */
export async function POST(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  const r = await resolverPrincipal(req, id || null);
  if ("respuesta" in r) return r.respuesta;
  if (r.principal.tipo === "invitado") return rechazoInvitadoNoCancela();

  if (!id) {
    return NextResponse.json({ error: "Falta el pedido" }, { status: 400 });
  }

  const resultado = await cancelarPedidoDelComprador(id, r.principal.dueno);
  if (resultado !== "cancelado") return respuestaSinCancelar(resultado);

  // Las líneas vuelven al carrito: cancelar desde el checkout no puede dejarlo vacío.
  return NextResponse.json({ ok: true, items: await lineasDelPedidoParaCarrito(id) });
}
