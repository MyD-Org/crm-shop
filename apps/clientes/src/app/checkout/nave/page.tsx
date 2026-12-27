import type { Metadata } from "next";
import { PagoNaveEnTienda } from "@/components/PagoNaveEnTienda";

export const metadata: Metadata = { title: "Pago del pedido", robots: { index: false, follow: false } };

/**
 * Pago con Nave sin salir de la tienda. La página no sabe nada del pedido en el servidor: el paso de pago del
 * checkout ya validó al dueño y abrió la intención, y deja los datos (públicos) para el navegador. Ver
 * `lib/pagos/nave-embebido.ts`. Sus headers (política de seguridad propia) están en next.config.ts.
 */
export default function PagoNavePage() {
  return (
    <>
      <span data-sin-footer-mobile hidden />
      <PagoNaveEnTienda />
    </>
  );
}
