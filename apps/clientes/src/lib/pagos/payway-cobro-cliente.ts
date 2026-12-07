/**
 * Lado navegador del cobro con Payway: arma el cuerpo de `POST /api/pagos/payway` y traduce la
 * respuesta a lo que muestra el formulario. Módulo puro (el `fetch` se inyecta).
 *
 * Al servidor viajan sólo el token, el BIN, el id de medio de pago y las cuotas. NUNCA el número de
 * tarjeta, el código de seguridad ni el monto (el monto sale del pedido, en el servidor).
 */

import { cambioDeCuenta, type ConfigCuentaCobro } from "./cuenta-rechazada-cliente";
import { fetchConToken } from "../invitado-token-cliente";
import type { ElegirTexto } from "../registro";

export interface ParamsCobro {
  pedidoId: string;
  token: string;
  bin: string;
  metodoPagoId: number;
  cuotas: number;
  /** Cuenta (sucursal) cuya key pública tokenizó la tarjeta: el servidor la valida contra la del pedido. */
  cuenta?: string;
}

export function cuerpoCobro(p: ParamsCobro) {
  return {
    pedidoId: p.pedidoId,
    medio: "tarjeta" as const,
    token: p.token,
    bin: p.bin,
    metodoPagoId: String(p.metodoPagoId),
    cuotas: p.cuotas,
    ...(p.cuenta ? { cuenta: p.cuenta } : {}),
  };
}

export type ResultadoCobro =
  | { fase: "pagado" }
  | { fase: "pendiente" }
  /**
   * `config`: el cobro no se hizo porque hay que tokenizar con OTRA cuenta (`cambioDeCuenta`): el
   * formulario se vuelve a armar con esa key y el comprador vuelve a cargar la tarjeta.
   */
  | { fase: "rechazado"; mensaje: string; reintentable: boolean; config?: ConfigCuentaCobro };

interface RespuestaPago {
  estado?: "pagado" | "pendiente" | "fallido";
  mensaje?: string;
  reintentable?: boolean;
  motivo?: string;
  error?: string;
}

export async function enviarCobro(
  p: ParamsCobro,
  /** El trato de la marca (`useRegistro()`), para los textos que se arman acá. */
  r: ElegirTexto,
  doFetch: typeof fetch = fetchConToken,
): Promise<ResultadoCobro> {
  let res: Response;
  try {
    res = await doFetch("/api/pagos/payway", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(cuerpoCobro(p)),
    });
  } catch {
    // El token ya viajó: no sabemos si el cobro llegó a hacerse. No se invita a pagar de nuevo; el
    // servidor y la conciliación lo resuelven y el comprador recibe el aviso.
    return { fase: "pendiente" };
  }

  const json = (await res.json().catch(() => ({}))) as RespuestaPago;

  if (!res.ok) {
    const cambio = cambioDeCuenta(json, r);
    if (cambio) return { fase: "rechazado", mensaje: cambio.mensaje, reintentable: true, config: cambio.config };
    return {
      fase: "rechazado",
      mensaje: json.error ?? r("No pudimos procesar el pago. Inténtelo de nuevo en un momento.", "No pudimos procesar el pago. Probá de nuevo en un momento."),
      // Con un pago ya en curso, otro intento sólo confunde.
      reintentable: json.motivo !== "pago_en_curso",
    };
  }
  if (json.estado === "pagado") return { fase: "pagado" };
  if (json.estado === "fallido") {
    return {
      fase: "rechazado",
      mensaje:
        json.mensaje ??
        r(
          "No pudimos procesar el pago. Inténtelo de nuevo o elija otro medio de pago.",
          "No pudimos procesar el pago. Probá de nuevo o elegí otro medio de pago.",
        ),
      reintentable: json.reintentable ?? false,
    };
  }
  return { fase: "pendiente" };
}
