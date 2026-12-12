/**
 * Mensajes `{ error }` de las API de comprobantes (CMP-1, CMP-2, CMP-5). Viven acá y no en
 * `route.ts` porque Next no admite exports extra en una ruta; así los tests y el formulario usan el
 * mismo texto.
 *
 * El trato depende de la marca (`lib/registro.ts`): la ruta pasa la `r` de su registro
 * (`textosDe((await getMarca()).registro)`). Los que se pueden decir sin trato van neutros.
 */
import type { ElegirTexto } from "../registro";
import { RECEIPTS_DAILY_LIMIT } from "./validacion";

export const PEDIDO_NO_ENCONTRADO = "No encontramos el pedido.";
export const PEDIDO_NO_INFORMABLE = {
  cancelado: "Este pedido está cancelado: ya no se puede informar un pago.",
  no_transferencia: "Este pedido no se paga por transferencia.",
  pagado: "Este pedido ya figura como pagado.",
  no_pendiente: "Este pedido no tiene un pago pendiente.",
} as const;

export function mensajesComprobantes(r: ElegirTexto) {
  const enUnosMinutos = r("Inténtelo de nuevo en unos minutos.", "Probá de nuevo en unos minutos.");
  const masTarde = r("Inténtelo de nuevo más tarde.", "Probá de nuevo más tarde.");
  return {
    COMPROBANTES_NO_DISPONIBLE: `El servicio de comprobantes no está disponible. ${masTarde}`,
    FORMULARIO_INVALIDO: r("Revise los datos del formulario.", "Revisá los datos del formulario."),
    LIMITE_HORARIO: r(
      "Informó demasiados comprobantes en la última hora. Inténtelo de nuevo más tarde.",
      "Informaste demasiados comprobantes en la última hora. Probá de nuevo más tarde.",
    ),
    LIMITE_DIARIO: r(
      `Llegó al límite de ${RECEIPTS_DAILY_LIMIT} comprobantes por día. Inténtelo de nuevo mañana.`,
      `Llegaste al límite de ${RECEIPTS_DAILY_LIMIT} comprobantes por día. Probá de nuevo mañana.`,
    ),
    INIT_CAIDO: `No pudimos preparar la subida del comprobante. ${enUnosMinutos}`,
    CONFIRM_CAIDO: `No pudimos procesar el comprobante. ${enUnosMinutos}`,
    HISTORIAL_CAIDO: `${r("No pudimos obtener sus comprobantes.", "No pudimos obtener tus comprobantes.")} ${enUnosMinutos}`,
    // Despliegue con cuenta de Alegra secundaria: sólo se informa el pago de un pedido.
    INFORME_CC_NO_DISPONIBLE: `El informe de pagos de cuenta corriente no está disponible en este sitio. ${r(
      "Comuníquese con su vendedor.",
      "Consultá con tu vendedor.",
    )}`,
    // Comprobante por pedido (comprador con o sin cuenta corriente).
    LIMITE_PEDIDO: r(
      "Superó el límite de comprobantes. Inténtelo más tarde.",
      "Llegaste al límite de comprobantes. Probá más tarde.",
    ),
  };
}
