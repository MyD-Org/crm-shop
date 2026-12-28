/**
 * Proveedor Nave (Banco Galicia / Naranja X), cobro por REDIRECCIÓN. SOLO servidor.
 *
 * El comprador no carga la tarjeta en la tienda: `crearPago` crea una intención de pago
 * (`payment_request`) por el total congelado del pedido y devuelve su `checkout_url`; en Nave elige
 * tarjeta, QR o MODO, y puede reintentar dentro de la misma intención. La referencia de nuestro
 * intento es el id de la intención; `consultarPago` parte SIEMPRE de ella (nunca de un aviso) y
 * resuelve con sus pagos (`nave-estados.ts`, puro).
 *
 * - Aviso: `notification_url` = el webhook genérico con `i` (id del intento) y `f` (HMAC del id con la
 *   clave de webhook de la cuenta). No se manda el bloque `platform` del plugin de WooCommerce.
 * - Duración de la intención: la que pide la ruta (lo que le queda al pedido), nunca más de 1 hora.
 * - Tras un rechazo la intención se puede seguir pagando: `consultarPago` lo informa (`rechazoReintentable`)
 *   y, si le queda tiempo, devuelve en `redireccion` adónde volver a ESA intención en vez de abrir otra.
 * - `cancelarPago`: consulta primero; con un pago aprobado NO cancela (lo devuelve pagado).
 * - Nunca devuelve plata: las devoluciones son manuales en el portal de Nave.
 * - Punto de venta: el formulario de Nave no deja limitar cuotas ni tipo de tarjeta (las cuotas las fija
 *   la configuración del POS). Débito y crédito en 1 pago van al POS de siempre (configurado en 1 pago);
 *   crédito en cuotas, al de cuotas (`posParaCobro`). Sin POS de cuotas, el crédito en cuotas no se cobra.
 *   Consulta, cancelación y webhook no dependen del POS: van por el id de la intención.
 *
 * Inerte sin `configurado()` (credenciales de la cuenta + entorno válido): ninguna llamada sale.
 */
import { cuentaConfigurada, credencialesNave, type CredencialesNave } from "./credenciales";
import { sanearDetalleProveedor } from "./detalle-proveedor";
import {
  cancelarIntencionNave,
  consultarIntencionNave,
  consultarPagoNave,
  crearIntencionNave,
  type RespuestaNave,
} from "./nave-api";
import {
  estadoDeIntencionNave,
  firmaIntento,
  firmaIntentoValida,
  idNaveValido,
  idsDePagosDeIntencion,
  montoNave,
  venceIntencion,
  type IntencionNave,
  type PagoNave,
} from "./nave-estados";
import { checkoutDeIntencion, checkoutNavePermitido } from "./nave-hosts";
import type { DepsNave } from "./nave-token";
import type { FormaPrecio } from "./opciones-cobro";
import { ErrorProveedor, type DatosPago, type EstadoPago, type ProveedorPago } from "./tipos";

/** Tope de la duración de la intención (decisión de la usuaria: 1 hora). */
export const DURACION_MAX_SEG_NAVE = 3600;
/** Intentos de pago que se leen por intención (los últimos). */
const MAX_PAGOS_POR_INTENCION = 10;
/** Con menos que esto de vida, no se manda al comprador de vuelta a la misma intención. */
const MARGEN_PARA_VOLVER_MS = 5 * 60_000;

/**
 * URL del webhook genérico para el dominio por el que entró el comprador. Sólo https y dominio
 * público (Nave no puede avisar a localhost); si no, undefined y la conciliación por cron lo cubre.
 */
export function urlNotificacionNave(origen: string | null | undefined): string | undefined {
  if (!origen) return undefined;
  let url: URL;
  try {
    url = new URL(origen);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:") return undefined;
  const host = url.hostname;
  if (host === "localhost" || host === "127.0.0.1" || host.endsWith(".local")) return undefined;
  return `${url.origin}/api/pagos/nave/webhook`;
}

const sinPago = (mensaje: string) => new ErrorProveedor(mensaje, 400);

/** ¿El cobro va al punto de venta de cuotas? Crédito en cuotas; un pedido sin forma, si va en 2 o más cuotas. */
function vaEnCuotas(forma: FormaPrecio | null | undefined, cuotas: number | undefined): boolean {
  if (forma) return forma === "credito";
  return (cuotas ?? 1) >= 2;
}

/**
 * Punto de venta de la intención según la forma congelada del pedido (y, sin forma, sus cuotas): el de
 * cuotas o el de siempre. null = la cuenta no puede cobrarlo (crédito en cuotas sin POS de cuotas; o una
 * forma de 1 pago pedida en cuotas, que el POS de 1 pago no respetaría). Puro.
 */
export function posParaCobro(
  c: Pick<CredencialesNave, "posId" | "posIdCuotas">,
  forma: FormaPrecio | null | undefined,
  cuotas: number | undefined,
): string | null {
  if (vaEnCuotas(forma, cuotas)) return c.posIdCuotas;
  if (forma && (cuotas ?? 1) >= 2) return null;
  return c.posId;
}

function errorHttp(cuenta: string, r: RespuestaNave, donde: string): ErrorProveedor {
  console.error(`[nave] cuenta=${cuenta} ${donde} respondió ${r.status}`);
  // 5xx: el procesador falló (no es un rechazo del request ni de las credenciales).
  const status = r.status >= 500 ? 502 : r.status;
  return new ErrorProveedor(`Nave respondió ${r.status}`, status, sanearDetalleProveedor(r.cuerpo) ?? `respondio ${r.status}`);
}

export function crearNave(cuenta: string, deps: DepsNave = {}): ProveedorPago {
  /** Credenciales completas de la cuenta o error ANTES de cualquier request. */
  function cred(): CredencialesNave & { posId: string; webhookKey: string } {
    const c = credencialesNave(cuenta);
    if (!cuentaConfigurada("nave", cuenta) || !c.posId || !c.webhookKey) {
      throw new Error(`Nave: la cuenta ${cuenta} no tiene credenciales completas o el entorno no es válido.`);
    }
    return { ...c, posId: c.posId, webhookKey: c.webhookKey };
  }

  function armarCuerpo(c: ReturnType<typeof cred>, datos: DatosPago): Record<string, unknown> {
    const intentoId = datos.intentoId;
    if (!idNaveValido(intentoId)) throw sinPago("Falta el intento de cobro o no sirve como referencia externa.");
    if (!datos.urlRetorno) throw sinPago("Falta la URL de vuelta al checkout.");
    if (!(datos.monto > 0)) throw sinPago("Monto inválido.");
    let valor: string;
    try {
      valor = montoNave(datos.monto);
    } catch {
      throw sinPago("Monto inválido.");
    }
    const vence = datos.venceEnSeg ?? DURACION_MAX_SEG_NAVE;
    if (!Number.isFinite(vence) || vence < 1) throw sinPago("La ventana de pago del pedido ya venció.");
    const duracion = Math.min(DURACION_MAX_SEG_NAVE, Math.floor(vence));
    const posId = posParaCobro(c, datos.forma, datos.cuotas);
    // Falla cerrado ANTES de cualquier request: nunca se cobra en cuotas en el POS de 1 pago ni al revés.
    if (!posId) throw sinPago("La cuenta de Nave no tiene punto de venta para esa forma de pago.");

    let aviso: string | undefined;
    if (datos.urlNotificacion) {
      const u = new URL(datos.urlNotificacion);
      u.searchParams.set("i", intentoId);
      u.searchParams.set("f", firmaIntento(c.webhookKey, intentoId));
      aviso = u.toString();
    }

    const nombre = datos.descripcion.slice(0, 100);
    const comprador = datos.comprador;
    return {
      external_payment_id: intentoId,
      seller: { pos_id: posId },
      transactions: [
        {
          amount: { currency: "ARS", value: valor },
          // Un solo producto por el total congelado: nunca un detalle que no sume exacto.
          products: [{ name: nombre, description: nombre, quantity: 1, unit_price: { currency: "ARS", value: valor } }],
        },
      ],
      ...(comprador
        ? {
            buyer: {
              user_id: comprador.id,
              ...(comprador.nombre ? { name: comprador.nombre } : {}),
              ...(comprador.email ? { user_email: comprador.email } : {}),
              ...(comprador.telefono ? { phone: comprador.telefono } : {}),
              ...(comprador.tipoDoc && comprador.nroDoc ? { doc_type: comprador.tipoDoc, doc_number: comprador.nroDoc } : {}),
            },
          }
        : {}),
      additional_info: { callback_url: datos.urlRetorno, ...(aviso ? { notification_url: aviso } : {}) },
      duration_time: duracion,
    };
  }

  const noEncontrado = (referencia: string): EstadoPago => ({
    estado: "pendiente",
    referencia,
    detalle: "no_encontrado",
    noEncontrado: true,
  });

  async function consultar(c: CredencialesNave, referencia: string): Promise<EstadoPago> {
    if (!idNaveValido(referencia)) throw sinPago("Referencia de Nave inválida.");
    const r = await consultarIntencionNave(c, referencia, deps);
    if (r.status === 404) return noEncontrado(referencia);
    if (r.status !== 200 || !r.cuerpo || typeof r.cuerpo !== "object") throw errorHttp(cuenta, r, "consulta de intención");
    const intencion = r.cuerpo as IntencionNave;

    const pagos: PagoNave[] = [];
    for (const id of idsDePagosDeIntencion(intencion).slice(-MAX_PAGOS_POR_INTENCION)) {
      const p = await consultarPagoNave(c, id, deps);
      if (p.status === 404) continue;
      if (p.status !== 200 || !p.cuerpo || typeof p.cuerpo !== "object") throw errorHttp(cuenta, p, "consulta de pago");
      pagos.push(p.cuerpo as PagoNave);
    }
    const estado = estadoDeIntencionNave(intencion, pagos, referencia);
    if (!estado.rechazoReintentable) return estado;
    // Sólo se vuelve a una intención con tiempo de sobra para pagarla.
    const vence = venceIntencion(intencion);
    if (vence === null || vence - Date.now() < MARGEN_PARA_VOLVER_MS) return estado;
    const redireccion = checkoutDeIntencion(referencia, intencion.checkout_url, c.entorno!);
    return redireccion ? { ...estado, redireccion } : estado;
  }

  return {
    id: "nave",
    cuenta,
    configurado: () => cuentaConfigurada("nave", cuenta),
    urlNotificacion: (origen) => urlNotificacionNave(origen),
    admiteForma: (forma, cuotas) => posParaCobro(credencialesNave(cuenta), forma, cuotas) !== null,

    async crearPago(datos: DatosPago): Promise<EstadoPago> {
      const c = cred();
      const cuerpo = armarCuerpo(c, datos);
      const r = await crearIntencionNave(c, cuerpo, deps);
      if (r.status !== 200 && r.status !== 201) throw errorHttp(cuenta, r, "creación de intención");

      const resp = (r.cuerpo ?? {}) as { id?: unknown; checkout_url?: unknown };
      if (!idNaveValido(resp.id)) {
        console.error(`[nave] cuenta=${cuenta} la intención creada no trae un id válido`);
        throw new ErrorProveedor("Respuesta de Nave sin id", 502, "respuesta_sin_id");
      }
      if (!checkoutNavePermitido(resp.checkout_url, c.entorno!)) {
        // Nunca se lleva al comprador a un host que no es de Nave. La intención no sirve: se cancela.
        console.error(`[nave] cuenta=${cuenta} checkout_url fuera de la allowlist; se cancela la intención`);
        await cancelarIntencionNave(c, resp.id, deps).catch(() => undefined);
        throw new ErrorProveedor("checkout_url de Nave no permitida", 502, "checkout_url_no_permitida");
      }
      return {
        estado: "pendiente",
        referencia: resp.id,
        detalle: "nave:CREADA",
        redireccion: resp.checkout_url,
        ...(c.publicKey ? { embebido: { paymentRequestId: resp.id, publicKey: c.publicKey, entorno: c.entorno! } } : {}),
      };
    },

    async consultarPago(referencia: string): Promise<EstadoPago> {
      return consultar(cred(), referencia);
    },

    async cancelarPago(referencia: string): Promise<EstadoPago> {
      const c = cred();
      const antes = await consultar(c, referencia);
      // Aprobado (no se pierde un pago), inexistente o ya terminada: nada que cancelar.
      if (antes.estado !== "pendiente" || antes.noEncontrado) return antes;
      const r = await cancelarIntencionNave(c, referencia, deps);
      if (r.status >= 300 && r.status !== 404) throw errorHttp(cuenta, r, "cancelación de intención");
      return consultar(c, referencia);
    },

    /**
     * El aviso trae en la URL el id del intento (`i`) y su firma (`f`) con la clave de ESTA cuenta.
     * No devuelve referencia: la sale de la base por el id del intento (el payload no es fuente de verdad).
     */
    async verificarWebhook(req: Request): Promise<{ valido: boolean; referencia?: string; intentoId?: string }> {
      const clave = credencialesNave(cuenta).webhookKey;
      if (!clave || !cuentaConfigurada("nave", cuenta)) return { valido: false };
      const params = new URL(req.url).searchParams;
      const intentoId = params.get("i");
      if (!idNaveValido(intentoId)) return { valido: false };
      return firmaIntentoValida(clave, intentoId, params.get("f")) ? { valido: true, intentoId } : { valido: false };
    },
  };
}
