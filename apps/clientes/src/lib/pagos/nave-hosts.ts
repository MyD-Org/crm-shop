/**
 * Hosts de Nave por entorno: la ALLOWLIST. Módulo puro, sin red.
 *
 * Los hosts viven sólo acá, en código: nunca salen de variables de entorno ni de respuestas de Nave
 * (un aviso trae `payment_check_url` y jamás se sigue). El entorno lo elige una variable compartida (leída en
 * `credenciales.ts`) entre dos valores fijos.
 *
 * Fuentes: documentación pública de Nave (developers de ranty.io) y el plugin oficial de WooCommerce.
 * Pendientes del spike en sandbox (rebanada R6 de `cobro-nave`):
 * - U1: ruta del GET de un pago. Se usa la del plugin (`payments-ms`, host de pagos); la documentación
 *   nombra `/integrations/payments/{id}` en la API. Cambiarla es tocar `RUTA_PAGO` y su host.
 * - Host de `checkout_url`: hasta capturarlo, se acepta cualquier subdominio https de `ranty.io`.
 */
import type { EntornoNave } from "./credenciales";

/** Token m2m (sandbox usa `m2ms`, producción `m2msPrivate`). */
export const AUTH_NAVE: Readonly<Record<EntornoNave, string>> = {
  sandbox: "https://homoservices.apinaranja.com/security-ms/api/security/auth0/b2b/m2ms",
  produccion: "https://services.apinaranja.com/security-ms/api/security/auth0/b2b/m2msPrivate",
};

/** Audience fija del token m2m: la que indica Nave en el alta (con la del plugin de WooCommerce, `https://naranja.com/ranty/merchants/api`, el token da 401). */
export const AUDIENCE_NAVE = "https://api.ranty.io/integrations";

/** Bases de la API por entorno. `api`: intenciones; `pagos`: consulta de un pago. */
export const BASES_NAVE: Readonly<Record<EntornoNave, { api: string; pagos: string }>> = {
  sandbox: { api: "https://api-sandbox.ranty.io/api", pagos: "https://punku-sandbox.ranty.io" },
  produccion: { api: "https://api.ranty.io/api", pagos: "https://punku.ranty.io" },
};

export type BaseNave = keyof (typeof BASES_NAVE)["sandbox"];

/** Crear la intención de pago (POST). */
export const RUTA_CREAR_INTENCION = "/payment_request/ecommerce";
/** Consultar una intención: + id. */
export const RUTA_INTENCION = "/payment_requests/";
/** Cancelar una intención (DELETE): + id. */
export const RUTA_CANCELAR_INTENCION = "/integrations/payment_requests/";
/** U1: consultar un pago (host `pagos`): + id. */
export const RUTA_PAGO = "/payments-ms/payments/";

/** Dominio de los checkouts de Nave (pendiente de captura, ver arriba): el host debe ser éste o un subdominio. */
const DOMINIO_CHECKOUT: Readonly<Record<EntornoNave, string>> = {
  sandbox: "ranty.io",
  produccion: "ranty.io",
};

/** ¿`url` es un checkout de Nave del entorno (https, host de la allowlist, sin credenciales en la URL)? */
export function checkoutNavePermitido(url: unknown, entorno: EntornoNave): url is string {
  if (typeof url !== "string") return false;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return false;
  const dominio = DOMINIO_CHECKOUT[entorno];
  return u.hostname === dominio || u.hostname.endsWith(`.${dominio}`);
}
