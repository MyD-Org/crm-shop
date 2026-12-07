import { NextResponse } from "next/server";
import { rechazoInvitadoNoCancela, resolverPrincipal } from "@/lib/invitado-respuesta";
import { cancelarPedidoPendiente, intentoAbiertoDelPedido, lineasDelPedidoParaCarrito } from "@/lib/pedidos";
import { proveedorDeIntento } from "@/lib/pagos/cuentas-sucursales";
import { resolverIntentoAbierto } from "@/lib/pagos/intento-abierto";
import { marcarStockCambiado } from "@/lib/cache-invalidar";
import { getMarca } from "@/lib/marca";
import { elegirRegistro } from "@/lib/registro";

/**
 * Trato de la marca (`lib/registro.ts`) en los mensajes que ve el comprador: `await rv(usted, vos)`.
 * Se lee recién al responder (la marca está cacheada).
 */
async function rv(usted: string, vos: string): Promise<string> {
  return elegirRegistro((await getMarca()).registro, usted, vos);
}

/**
 * POST /api/pedidos/:id/cancelar — cancela un pedido pendiente propio.
 *
 * Se llama desde el checkout cuando el comprador quiere abandonar el pedido
 * que dejó a medias y armar uno nuevo. Devuelve sus líneas (`items`) para que
 * vuelvan al carrito. El backend filtra por dueño y por
 * estado `pendiente`: sin esos filtros alguien podría adivinar ids ajenos, y
 * un pedido ya pagado no se cancela por acá — para eso está la devolución.
 *
 * Tampoco se cancela con un pago en curso: si después se aprobara, quedaría un
 * pedido cancelado y cobrado. Primero se intenta cerrar ese pago en el
 * proveedor (igual que antes de un reintento de cobro); si no se puede, 409.
 *
 * El invitado NO cancela (403 aun con su token): contacta al local. Sin credencial, el 401 de siempre.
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

  const dueno = r.principal.dueno;

  const abierto = await intentoAbiertoDelPedido(id, dueno);
  if (abierto) {
    // Se cancela con las credenciales de la cuenta del pedido (la misma con la que se cobró).
    const proveedor = await proveedorDeIntento(abierto);
    const resolucion = proveedor
      ? await resolverIntentoAbierto(id, abierto, proveedor)
      : "en_curso";
    if (resolucion === "pagado") {
      return NextResponse.json(
        {
          error: await rv("Este pedido ya se pagó, así que no se puede cancelar desde aquí. Escríbanos si necesita modificarlo.", "Este pedido ya se pagó, así que no se puede cancelar desde acá. Escribinos si necesitás modificarlo."),
          motivo: "pagado",
        },
        { status: 409 },
      );
    }
    if (resolucion === "en_curso") return pagoEnCurso();
  }

  const resultado = await cancelarPedidoPendiente(id, dueno);
  // Se abrió un intento entre el chequeo de arriba y la cancelación.
  if (resultado === "pago_en_curso") return pagoEnCurso();
  if (resultado === "pago_informado") {
    return NextResponse.json(
      {
        error:
          await rv("Este pedido ya tiene un pago informado y no se puede cancelar desde la tienda. Si necesita cancelarlo, comuníquese con nosotros.", "Este pedido ya tiene un pago informado y no se puede cancelar desde la tienda. Si necesitás cancelarlo, escribinos."),
        motivo: "pago_informado",
      },
      { status: 409 },
    );
  }

  if (!resultado) {
    // Puede ser que no exista, no sea del user, o ya se haya pagado. No
    // desglosamos motivos: filtrar por el motivo real le da al atacante una
    // señal para adivinar ids.
    return NextResponse.json(
      { error: "No se pudo cancelar el pedido" },
      { status: 404 },
    );
  }

  // La cancelación liberó la reserva: el listado cacheado se renueva en la
  // próxima vista. Nunca tira.
  marcarStockCambiado("cancelar un pedido");
  // Las líneas vuelven al carrito: cancelar desde el checkout no puede dejarlo vacío.
  return NextResponse.json({ ok: true, items: await lineasDelPedidoParaCarrito(id) });
}

async function pagoEnCurso() {
  return NextResponse.json(
    {
      error: await rv(
        "Este pedido tiene un pago en proceso. Espere unos minutos a que se confirme antes de cancelarlo.",
        "Este pedido tiene un pago en proceso. Esperá unos minutos a que se confirme antes de cancelarlo.",
      ),
      motivo: "pago_en_curso",
    },
    { status: 409 },
  );
}
