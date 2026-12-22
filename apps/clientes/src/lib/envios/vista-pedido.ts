/** Lo que Mi cuenta muestra de un pedido que va por un transportista. Puro. */
import { esDetalleTransporte } from "../envio-snapshot";
import { ENTREGA_TRANSPORTISTA, textoDemora } from "./textos";
import type { EventoEnvio } from "./tipos";

export interface TransportePedidoVista {
  nombre: string;
  entrega: string;
  demora: string | null;
  seguimiento?: { numero: string; url: string | null; eventos: EventoEnvio[] };
}

export function transporteDeDetalle(detalle: unknown): TransportePedidoVista | null {
  if (!esDetalleTransporte(detalle)) return null;
  return { nombre: detalle.nombre, entrega: ENTREGA_TRANSPORTISTA[detalle.entrega], demora: textoDemora(detalle) };
}
