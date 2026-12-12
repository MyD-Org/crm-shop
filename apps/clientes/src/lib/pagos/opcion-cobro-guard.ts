import { NextResponse } from "next/server";
import { leerMediosPagoTolerante } from "@/lib/medios-pago-repo";
import type { MedioPago } from "@/lib/medios-pago";
import { opcionHabilitada, type OpcionCobro } from "./opciones-cobro";
import { getMarca } from "@/lib/marca";
import { elegirRegistro, textosDe } from "@/lib/registro";
import { mensajesRechazo } from "./tipos";

/** Versión de usted; al comprador va con el trato de la marca (`rechazoPorOpcionDeCobro`). */
export const MSG_MEDIO_NO_VERIFICADO =
  "No pudimos verificar el medio de pago. Inténtelo de nuevo en unos minutos.";

/**
 * ¿El medio del pedido acepta esta forma de pago (migración 0073 del CRM)? Devuelve la respuesta de
 * rechazo, o `null` si se puede seguir. Lo llaman las rutas de cobro ANTES de reservar el intento y de
 * hablar con el procesador.
 *
 * Lee los medios SIN caché: deshabilitar una opción en el admin rige en el próximo cobro. Si el medio
 * no se puede leer (o no está), falla cerrado con 502: no se cobra lo que no se pudo verificar. NO se
 * exige que el medio esté activo (un pedido en vuelo se paga aunque el operador lo desactive): sólo
 * cuenta la forma de pago. `medios`: los ya leídos (sin caché) por quien llama, para no leerlos dos veces.
 */
export async function rechazoPorOpcionDeCobro(
  pagoMetodo: string,
  procesadorId: string,
  opcion: OpcionCobro,
  medios?: readonly MedioPago[],
): Promise<NextResponse | null> {
  const medio = (medios ?? (await leerMediosPagoTolerante())).find((m) => m.slug === pagoMetodo);
  if (!medio) {
    const error = elegirRegistro(
      (await getMarca()).registro,
      MSG_MEDIO_NO_VERIFICADO,
      "No pudimos verificar el medio de pago. Probá de nuevo en unos minutos.",
    );
    return NextResponse.json({ error, motivo: "medio_no_verificado" }, { status: 502 });
  }
  if (opcionHabilitada(procesadorId, medio.opcionesCobro, opcion)) return null;
  const rechazo = mensajesRechazo(textosDe((await getMarca()).registro));
  return NextResponse.json(
    { error: rechazo.opcion_no_habilitada, motivo: "opcion_no_habilitada" },
    { status: 422 },
  );
}
