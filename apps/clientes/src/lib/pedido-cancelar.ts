/**
 * Cancelar un pedido pendiente a pedido del comprador. SOLO servidor.
 *
 * Una sola regla para las dos puertas: `POST /api/pedidos/:id/cancelar` (cuenta: checkout y Mi
 * cuenta) y `POST /api/pagar/cancelar` (invitado, desde el link «Pagar su pedido» del mail).
 *
 * Con un pago en curso no se cancela: si después se aprobara, quedaría un pedido cancelado y cobrado.
 * Primero se intenta cerrar ese pago en el procesador (igual que antes de un reintento de cobro); si
 * no se puede, `pago_en_curso`. La cancelación misma (`cancelarPedidoPendiente` /
 * `cancelarPedidoInvitadoPendiente`) vuelve a mirar, con el lock del pedido, estado, pago, factura,
 * intentos abiertos y comprobantes informados.
 */
import { NextResponse } from "next/server";
import {
  cancelarPedidoInvitadoPendiente,
  cancelarPedidoPendiente,
  intentoAbiertoDelPedido,
  type DuenoPedidos,
} from "./pedidos";
import { proveedorDeIntento } from "./pagos/cuentas-sucursales";
import { resolverIntentoAbierto } from "./pagos/intento-abierto";
import { marcarStockCambiado } from "./cache-invalidar";
import { getMarca } from "./marca";
import { elegirRegistro } from "./registro";

export type ResultadoCancelacion =
  | "cancelado"
  /** El cobro abierto resultó aprobado: el pedido ya está pagado. */
  | "pagado"
  | "pago_en_curso"
  | "pago_informado"
  /** No existe, no es de quien lo pide o ya no se puede cancelar: sin desglose a propósito. */
  | "no_cancelable";

export async function cancelarPedidoDelComprador(
  id: string,
  dueno: DuenoPedidos,
  opciones: { invitado?: boolean } = {},
): Promise<ResultadoCancelacion> {
  const abierto = await intentoAbiertoDelPedido(id, dueno);
  if (abierto) {
    // Se cancela con las credenciales de la cuenta del pedido (la misma con la que se cobró).
    const proveedor = await proveedorDeIntento(abierto);
    const resolucion = proveedor ? await resolverIntentoAbierto(id, abierto, proveedor) : "en_curso";
    if (resolucion === "pagado") return "pagado";
    if (resolucion === "en_curso") return "pago_en_curso";
  }

  const resultado = opciones.invitado
    ? await cancelarPedidoInvitadoPendiente(id)
    : await cancelarPedidoPendiente(id, dueno);
  // `pago_en_curso`: se abrió un intento entre el chequeo de arriba y la cancelación.
  if (resultado === "pago_en_curso" || resultado === "pago_informado") return resultado;
  if (!resultado) return "no_cancelable";

  // La cancelación liberó la reserva: el listado cacheado se renueva en la próxima vista. Nunca tira.
  marcarStockCambiado("cancelar un pedido");
  return "cancelado";
}

/** Trato de la marca (`lib/registro.ts`): se lee recién al responder (la marca está cacheada). */
async function rv(usted: string, vos: string): Promise<string> {
  return elegirRegistro((await getMarca()).registro, usted, vos);
}

/**
 * La respuesta HTTP de una cancelación que no se hizo (409 con el motivo, o el 404 genérico de
 * siempre). `cancelado` no pasa por acá: cada ruta arma su 200.
 */
export async function respuestaSinCancelar(
  resultado: Exclude<ResultadoCancelacion, "cancelado">,
  headers?: HeadersInit,
): Promise<NextResponse> {
  if (resultado === "pagado") {
    return NextResponse.json(
      {
        error: await rv(
          "Este pedido ya se pagó, así que no se puede cancelar desde aquí. Escríbanos si necesita modificarlo.",
          "Este pedido ya se pagó, así que no se puede cancelar desde acá. Escribinos si necesitás modificarlo.",
        ),
        motivo: "pagado",
      },
      { status: 409, headers },
    );
  }
  if (resultado === "pago_en_curso") {
    return NextResponse.json(
      {
        error: await rv(
          "Este pedido tiene un pago en proceso. Espere unos minutos a que se confirme antes de cancelarlo.",
          "Este pedido tiene un pago en proceso. Esperá unos minutos a que se confirme antes de cancelarlo.",
        ),
        motivo: "pago_en_curso",
      },
      { status: 409, headers },
    );
  }
  if (resultado === "pago_informado") {
    return NextResponse.json(
      {
        error: await rv(
          "Este pedido ya tiene un pago informado y no se puede cancelar desde la tienda. Si necesita cancelarlo, comuníquese con nosotros.",
          "Este pedido ya tiene un pago informado y no se puede cancelar desde la tienda. Si necesitás cancelarlo, escribinos.",
        ),
        motivo: "pago_informado",
      },
      { status: 409, headers },
    );
  }
  // Puede ser que no exista, no sea de quien lo pide, o ya se haya pagado. No se desglosa: filtrar
  // por el motivo real le da al atacante una señal para adivinar ids.
  return NextResponse.json({ error: "No se pudo cancelar el pedido" }, { status: 404, headers });
}
