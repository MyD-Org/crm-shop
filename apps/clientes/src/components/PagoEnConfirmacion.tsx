"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Button } from "@myd-org/ui";
import { hrefPedido } from "@/lib/mi-cuenta-nav";
import { useSondeoPago } from "./useSondeoPago";
import { useMarca } from "@/components/MarcaProvider";
import { textosDe } from "@/lib/registro";

/**
 * "Estamos confirmando su pago": el procesador tardó en responder y el pedido quedó pendiente.
 *
 * Mientras está en pantalla consulta el estado del pago (`GET /api/pedidos/[id]/pago`, que le pregunta
 * al procesador) cada pocos segundos durante unos minutos y avisa a quien lo usa apenas se resuelve:
 * `onPagado` o `onRechazado` (con el mensaje ya traducido y si el pedido se puede volver a pagar). Si
 * se agota la espera no inventa un resultado: indica que llegará por correo y dónde verlo, y avisa
 * (`onAgotado`) para que el checkout vuelva a ofrecer "Cambiar medio de pago" y "Volver al carrito".
 */
export function PagoEnConfirmacion({
  pedidoId,
  onPagado,
  onRechazado,
  onAgotado,
  silencioso = false,
  pagoMercadoPagoId,
}: {
  pedidoId: string;
  onPagado: () => void;
  onRechazado: (mensaje: string, cobrable: boolean) => void;
  /** Se agotó la espera sin resultado: quien lo usa vuelve a ofrecer otras salidas (otro medio, carrito). */
  onAgotado?: () => void;
  /** Sin texto mientras espera (debajo de la validación del banco, que ya explica qué hacer). */
  silencioso?: boolean;
  /** `payment_id` con el que volvió de Mercado Pago, si lo hay. */
  pagoMercadoPagoId?: string;
}) {
  // `rv` y no `r`: `r` es el resultado del sondeo en el callback de abajo.
  const rv = textosDe(useMarca().registro);
  const { agotado, reiniciar } = useSondeoPago(
    pedidoId,
    (r) => {
      if (r.fase === "pagado") onPagado();
      else onRechazado(r.mensaje, r.cobrable);
    },
    { pagoMercadoPagoId },
  );

  useEffect(() => {
    if (agotado) onAgotado?.();
  }, [agotado, onAgotado]);

  if (agotado && silencioso) {
    return (
      <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-muted">
        <span>{rv("¿Ya completó la validación?", "¿Ya completaste la validación?")}</span>
        <Button variant="secondary" size="sm" onClick={reiniciar}>
          Consultar ahora
        </Button>
      </div>
    );
  }

  if (agotado) {
    return (
      <div className="rounded-xl border border-border bg-surface p-5">
        <p className="text-sm font-bold text-text">
          {rv("Su pago todavía se está confirmando", "Tu pago todavía se está confirmando")}
        </p>
        <p className="mt-1 text-sm text-muted">
          {rv(
            "Le enviaremos un correo con el resultado. También puede verlo en",
            "Te vamos a mandar un correo con el resultado. También podés verlo en",
          )}{" "}
          <Link href={hrefPedido(pedidoId)} className="underline">
            Mi cuenta → Pedidos
          </Link>
          {rv(". No hace falta que pague de nuevo.", ". No hace falta que pagues de nuevo.")}
        </p>
        <Button variant="secondary" className="mt-3" onClick={reiniciar}>
          Consultar ahora
        </Button>
      </div>
    );
  }

  if (silencioso) return null;

  return (
    <div role="status" aria-live="polite" className="rounded-xl border border-border bg-surface p-5">
      <p className="text-sm font-bold text-text">{rv("Estamos confirmando su pago", "Estamos confirmando tu pago")}</p>
      <p className="mt-1 text-sm text-muted">
        {rv(
          "El procesador todavía lo está confirmando. Esta pantalla se actualiza sola apenas haya un resultado; no hace falta que pague de nuevo.",
          "El procesador todavía lo está confirmando. Esta pantalla se actualiza sola apenas haya un resultado; no hace falta que pagues de nuevo.",
        )}
      </p>
    </div>
  );
}
