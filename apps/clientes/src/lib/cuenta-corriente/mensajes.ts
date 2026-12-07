/**
 * Mensajes `{ error }` de las API de cuenta corriente. Viven acá y no en cada `route.ts` porque
 * Next no admite exports extra en una ruta; así los tests y la UI usan el mismo texto.
 *
 * El trato depende de la marca (`lib/registro.ts`): quien llama pasa la `r` de su registro
 * (`textosDe((await getMarca()).registro)` en la ruta, `useRegistro()` en la UI). Los que se
 * pueden decir sin trato van neutros, igual para todas las marcas.
 */
import type { ElegirTexto } from "../registro";

export const DOCUMENTO_INVALIDO = "Falta el documento.";
export const DOCUMENTO_NO_ENCONTRADO = "No encontramos el documento.";
export const AVISOS_INVALIDOS = "Faltan los avisos a marcar como leídos.";

/** Mensajes con trato: «Inténtelo de nuevo» / «Probá de nuevo». */
export function mensajesCuentaCorriente(r: ElegirTexto) {
  const reintento = r("Inténtelo de nuevo en unos minutos.", "Probá de nuevo en unos minutos.");
  return {
    ALEGRA_OCUPADO: `El sistema de facturación está ocupado. ${reintento}`,
    FACTURAS_CAIDAS: `${r("No pudimos obtener sus facturas.", "No pudimos obtener tus facturas.")} ${reintento}`,
    PAGOS_CAIDOS: `${r("No pudimos obtener sus pagos.", "No pudimos obtener tus pagos.")} ${reintento}`,
    PRESUPUESTOS_CAIDOS: `${r("No pudimos obtener sus presupuestos.", "No pudimos obtener tus presupuestos.")} ${reintento}`,
    DOCUMENTO_CAIDO: `No pudimos obtener el documento. ${reintento}`,
    AVISOS_CAIDOS: `${r("No pudimos obtener sus avisos.", "No pudimos obtener tus avisos.")} ${reintento}`,
    AVISOS_NO_MARCADOS: `${r("No pudimos marcar sus avisos como leídos.", "No pudimos marcar tus avisos como leídos.")} ${reintento}`,
  };
}

/** Motivo técnico para el log: sólo el código HTTP de Alegra, nunca el cuerpo. */
export function motivoAlegra(err: unknown): string {
  const estado = err instanceof Error ? /Alegra (\d{3})/.exec(err.message)?.[1] : undefined;
  return estado ?? "sin respuesta";
}
