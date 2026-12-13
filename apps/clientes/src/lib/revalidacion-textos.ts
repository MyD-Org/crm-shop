/**
 * Textos del 409 al retomar el cobro de un pedido que dejó de reservar (change `pedidos-abandonados`):
 * el stock o el cupón ya no alcanzan. Los usan la ruta de cobro (Brick/Payway), la preferencia de
 * Checkout Pro y el cambio de medio. Trato de la marca (`lib/registro.ts`). Parte PURA.
 */
import type { ElegirTexto } from "./registro";

export function textosRevalidacion(r: ElegirTexto) {
  return {
    sinStock: r(
      "Uno o más productos de su pedido ya no tienen stock suficiente. Vuelva al carrito para revisarlo.",
      "Uno o más productos de tu pedido ya no tienen stock suficiente. Volvé al carrito para revisarlo.",
    ),
    cuponNoVigente: r(
      "El cupón de su pedido ya no está disponible. Vuelva al carrito para revisarlo.",
      "El cupón de tu pedido ya no está disponible. Volvé al carrito para revisarlo.",
    ),
  };
}
