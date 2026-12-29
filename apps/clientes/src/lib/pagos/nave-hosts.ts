/**
 * Hosts de Nave por entorno: la ALLOWLIST. Módulo puro, sin red.
 *
 * Los hosts viven sólo acá, en código: nunca salen de variables de entorno ni de respuestas de Nave
 * (un aviso trae `payment_check_url` y jamás se sigue). El entorno lo elige una variable compartida (leída en
 * `credenciales.ts`) entre dos valores fijos.
 *
 * Fuente: el portal de desarrolladores de Nave (Cobros online › Checkout, navenegocios.ar/home/developers).
 * Todo cuelga de `/integrations` en la API (crear, consultar y cancelar intenciones; consultar pagos). Las rutas
 * del plugin de WooCommerce (`/api/payment_request/ecommerce`, `payments-ms` en `punku`) responden 403 con las
 * credenciales del alta actual.
 * - Host de `checkout_url`: hasta capturarlo, se acepta cualquier subdominio https de `ranty.io`.
 */
import type { EntornoNave } from "./credenciales";

/** Token m2m (`m2msPrivate` en los dos entornos, según el portal). */
export const AUTH_NAVE: Readonly<Record<EntornoNave, string>> = {
  sandbox: "https://homoservices.apinaranja.com/security-ms/api/security/auth0/b2b/m2msPrivate",
  produccion: "https://services.apinaranja.com/security-ms/api/security/auth0/b2b/m2msPrivate",
};

/** Audience fija del token m2m: la que indica Nave en el alta (con la del plugin de WooCommerce, `https://naranja.com/ranty/merchants/api`, el token da 401). */
export const AUDIENCE_NAVE = "https://api.ranty.io/integrations";

/** Bases de la API por entorno. `api`: intenciones; `pagos`: consulta de un pago (hoy la misma base). */
export const BASES_NAVE: Readonly<Record<EntornoNave, { api: string; pagos: string }>> = {
  sandbox: { api: "https://api-sandbox.ranty.io/integrations", pagos: "https://api-sandbox.ranty.io/integrations" },
  produccion: { api: "https://api.ranty.io/integrations", pagos: "https://api.ranty.io/integrations" },
};

export type BaseNave = keyof (typeof BASES_NAVE)["sandbox"];

/** Crear la intención de pago (POST). */
export const RUTA_CREAR_INTENCION = "/payment_requests/ecommerce";
/** Consultar una intención: + id. */
export const RUTA_INTENCION = "/payment_requests/";
/** Cancelar una intención (DELETE): + id. */
export const RUTA_CANCELAR_INTENCION = "/payment_requests/";
/** Consultar un pago (base `pagos`): + id. */
export const RUTA_PAGO = "/payments/";

/**
 * SDK del checkout embebido (`@ranty/ranty-sdk`), servido por jsDelivr con la versión FIJA en la ruta: un
 * cambio de versión es un cambio de código (y de la CSP, que habilita sólo esta ruta). Sus chunks se piden
 * con rutas relativas, dentro de la misma carpeta.
 */
export const VERSION_SDK_NAVE = "4.0.12";
export const BASE_SDK_NAVE = `https://cdn.jsdelivr.net/npm/@ranty/ranty-sdk@${VERSION_SDK_NAVE}/`;
export const URL_SDK_NAVE = `${BASE_SDK_NAVE}dist/index.js`;

/** Dominio de los checkouts de Nave (pendiente de captura, ver arriba): el host debe ser éste o un subdominio. */
const DOMINIO_CHECKOUT: Readonly<Record<EntornoNave, string>> = {
  sandbox: "ranty.io",
  produccion: "ranty.io",
};

/**
 * Checkout de una intención ya creada, para volver a ella (la consulta de Nave no documenta `checkout_url`).
 * Capturado del sandbox el 2026-12-27. El de producción se completa al capturarlo; mientras tanto, sin
 * `checkout_url` en la consulta no se vuelve a la misma intención: se cierra y se abre otra.
 */
const CHECKOUT_DE_INTENCION: Readonly<Record<EntornoNave, string | null>> = {
  sandbox: "https://sandbox-hosted-checkout.ranty.io/nave/sdk",
  produccion: null,
};

/** Adónde mandar al comprador para seguir pagando la intención `id`: la URL que informe Nave o la conocida. */
export function checkoutDeIntencion(id: string, informada: unknown, entorno: EntornoNave): string | undefined {
  if (checkoutNavePermitido(informada, entorno)) return informada;
  const base = CHECKOUT_DE_INTENCION[entorno];
  return base ? `${base}?payment_request_id=${encodeURIComponent(id)}` : undefined;
}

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
