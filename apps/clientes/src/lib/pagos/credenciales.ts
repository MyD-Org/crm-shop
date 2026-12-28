/**
 * Credenciales de los procesadores de pago: el ÚNICO lugar que las lee del entorno. SOLO servidor.
 *
 * Una cuenta de Mercado Pago y una de Payway por sucursal (cada sucursal tiene su CUIT). La cuenta es el
 * slug de la sucursal y es OBLIGATORIA: no hay "cuenta principal" ni variables sin sufijo. El sufijo de
 * cada variable es el slug en mayúsculas con `-` -> `_` (`slugAVariable`):
 *
 * - Mercado Pago: `MP_ACCESS_TOKEN_<S>` (servidor), `MP_PUBLIC_KEY_<S>` (el Brick del navegador, sale del
 *   servidor por pedido) y `MP_WEBHOOK_SECRET_<S>` (firma de los webhooks de esa cuenta).
 * - Payway: `PAYWAY_API_PRIVATE_KEY_<S>` y `PAYWAY_API_PUBLIC_KEY_<S>`; la base de la API,
 *   `PAYWAY_BASE_URL`, es la única variable compartida.
 * - Nave: `NAVE_CLIENT_ID_<S>`, `NAVE_CLIENT_SECRET_<S>`, `NAVE_POS_ID_<S>` y `NAVE_WEBHOOK_KEY_<S>` (clave
 *   propia, aleatoria, con la que firmamos la URL de aviso de cada intento). Opcional, `NAVE_PUBLIC_KEY_<S>`:
 *   la llave pública del checkout embebido (SDK de Nave en el navegador, sale del servidor por pedido); sin
 *   ella el cobro sigue por redirección. Opcional, `NAVE_POS_ID_CUOTAS_<S>`: el punto de venta del crédito en
 *   CUOTAS (en Nave las cuotas las fija la configuración del POS, no el formulario): `NAVE_POS_ID_<S>` queda
 *   para débito y crédito en 1 pago. Sin él, la cuenta no cobra crédito en cuotas. El entorno, `NAVE_ENTORNO`
 *   (`sandbox` | `produccion`), es compartido: ausente o con otro valor, NINGUNA cuenta está configurada
 *   (falla cerrado: nunca se cae a un host por defecto). Los hosts viven en código (`nave-api.ts`).
 *
 * Qué cuenta usa cada pedido lo decide `cuenta-cobro.ts` (puro) con los datos de `cuentas-sucursales.ts`.
 * La guarda de `credenciales.test.ts` impide nombrar estas variables en cualquier otro archivo de `src`.
 *
 * Sin alias `@/` ni dependencias con red o base: lo importa `headers-seguridad.ts`, que corre en
 * next.config.
 */

import { slugAVariable } from "./cuenta-cobro";

/** Variables de entorno (inyectables en los tests). */
export type Entorno = Record<string, string | undefined>;

export interface CredencialesMercadoPago {
  /** La cuenta (slug de la sucursal): logs y cachés por cuenta. */
  cuentaId: string;
  /** Access Token: sólo servidor. */
  accessToken: string | null;
  /** Public Key: la usa el Brick en el navegador. */
  publicKey: string | null;
  /** Clave secreta con la que Mercado Pago firma los webhooks de esta cuenta. */
  webhookSecret: string | null;
}

export interface CredencialesPayway {
  cuentaId: string;
  /** Key privada: sólo servidor. */
  privateKey: string | null;
  /** Key pública: tokeniza la tarjeta en el navegador. */
  publicKey: string | null;
  /** Base de la API, compartida por todas las cuentas: https, sin barra final ni `/api/v2`. */
  baseUrl: string | null;
}

const MP_TOKEN = "MP_ACCESS_TOKEN_";
const MP_PUBLICA = "MP_PUBLIC_KEY_";
const MP_SECRETO = "MP_WEBHOOK_SECRET_";
const PW_PRIVADA = "PAYWAY_API_PRIVATE_KEY_";
const PW_PUBLICA = "PAYWAY_API_PUBLIC_KEY_";
const PW_BASE = "PAYWAY_BASE_URL";
const NV_ID = "NAVE_CLIENT_ID_";
const NV_SECRETO = "NAVE_CLIENT_SECRET_";
const NV_POS = "NAVE_POS_ID_";
const NV_POS_CUOTAS = "NAVE_POS_ID_CUOTAS_";
const NV_CLAVE_WEBHOOK = "NAVE_WEBHOOK_KEY_";
const NV_LLAVE_PUBLICA = "NAVE_PUBLIC_KEY_";
const NV_ENTORNO = "NAVE_ENTORNO";

/** Entornos de Nave. Los hosts de cada uno están en `nave-api.ts`, nunca en variables. */
export type EntornoNave = "sandbox" | "produccion";

export interface CredencialesNave {
  cuentaId: string;
  /** Client id del alta m2m: sólo servidor. */
  clientId: string | null;
  /** Client secret del alta m2m: sólo servidor. */
  clientSecret: string | null;
  /** Punto de venta (`seller.pos_id`) de la cuenta: débito y crédito en 1 pago (configurado en Nave sólo en 1 pago). */
  posId: string | null;
  /** Punto de venta del crédito en cuotas (configurado en Nave con las cuotas). Opcional: sin él, no hay cuotas. */
  posIdCuotas: string | null;
  /** Clave propia con la que se firma la URL de aviso de cada intento (no la da Nave). */
  webhookKey: string | null;
  /** Llave pública del checkout embebido (va al navegador). Opcional: sin ella, cobro por redirección. */
  publicKey: string | null;
  entorno: EntornoNave | null;
}

/** Valor de la variable, sin espacios; vacío = ausente. */
function leer(valor: string | undefined): string | null {
  const v = valor?.trim();
  return v ? v : null;
}

function sufijo(cuenta: string): string {
  if (typeof cuenta !== "string") throw new Error("Falta la cuenta del procesador de pago.");
  return slugAVariable(cuenta);
}

export function credencialesMercadoPago(cuenta: string, env: Entorno = process.env): CredencialesMercadoPago {
  const s = sufijo(cuenta);
  return {
    cuentaId: cuenta,
    accessToken: leer(env[MP_TOKEN + s]),
    publicKey: leer(env[MP_PUBLICA + s]),
    webhookSecret: leer(env[MP_SECRETO + s]),
  };
}

/** Base de la API de Payway (compartida), o null si falta o no es https. */
export function paywayBaseUrl(env: Entorno = process.env): string | null {
  const crudo = leer(env[PW_BASE]);
  if (!crudo) return null;
  let url: URL;
  try {
    url = new URL(crudo);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  return `${url.origin}${url.pathname.replace(/\/+$/, "").replace(/\/api\/v2$/, "")}`;
}

export function credencialesPayway(cuenta: string, env: Entorno = process.env): CredencialesPayway {
  const s = sufijo(cuenta);
  return {
    cuentaId: cuenta,
    privateKey: leer(env[PW_PRIVADA + s]),
    publicKey: leer(env[PW_PUBLICA + s]),
    baseUrl: paywayBaseUrl(env),
  };
}

/** Entorno de Nave, o null si falta o no es uno de los dos valores fijos. */
export function naveEntorno(env: Entorno = process.env): EntornoNave | null {
  const v = leer(env[NV_ENTORNO]);
  return v === "sandbox" || v === "produccion" ? v : null;
}

export function credencialesNave(cuenta: string, env: Entorno = process.env): CredencialesNave {
  const s = sufijo(cuenta);
  return {
    cuentaId: cuenta,
    clientId: leer(env[NV_ID + s]),
    clientSecret: leer(env[NV_SECRETO + s]),
    posId: leer(env[NV_POS + s]),
    posIdCuotas: leer(env[NV_POS_CUOTAS + s]),
    webhookKey: leer(env[NV_CLAVE_WEBHOOK + s]),
    publicKey: leer(env[NV_LLAVE_PUBLICA + s]),
    entorno: naveEntorno(env),
  };
}

function naveCompleta(c: CredencialesNave): boolean {
  return Boolean(c.clientId && c.clientSecret && c.posId && c.webhookKey && c.entorno);
}

/**
 * ¿La cuenta tiene el juego completo para cobrar? Mercado Pago: access token y public key (el secreto
 * del webhook hace falta para validar avisos, no para cobrar). Payway: key privada, pública y base https.
 * Nave: id, secret, pos, clave de webhook y entorno válido. Un procesador desconocido nunca está configurado.
 */
export function cuentaConfigurada(procesador: string, cuenta: string, env: Entorno = process.env): boolean {
  if (procesador === "mercadopago") {
    const c = credencialesMercadoPago(cuenta, env);
    return Boolean(c.accessToken && c.publicKey);
  }
  if (procesador === "payway") {
    const c = credencialesPayway(cuenta, env);
    return Boolean(c.privateKey && c.publicKey && c.baseUrl);
  }
  if (procesador === "nave") return naveCompleta(credencialesNave(cuenta, env));
  return false;
}

/** ¿La cuenta de Nave está completa y además tiene el punto de venta del crédito en cuotas? */
export function naveConPosCuotas(cuenta: string, env: Entorno = process.env): boolean {
  const c = credencialesNave(cuenta, env);
  return naveCompleta(c) && c.posIdCuotas !== null;
}

/**
 * ¿Alguna cuenta de Nave completa tiene el punto de venta del crédito en cuotas? Decide si la forma
 * `credito` (en cuotas) de Nave se ofrece; el cobro vuelve a mirar la cuenta del pedido (`naveConPosCuotas`).
 */
export function hayCuentaNaveConCuotas(env: Entorno = process.env): boolean {
  if (!naveEntorno(env)) return false;
  // El sufijo ya está en la forma de la variable (`slugAVariable` lo deja igual).
  return sufijosCon(NV_POS_CUOTAS, env).some((s) => naveConPosCuotas(s, env));
}

/** Sufijos presentes en el entorno con ese prefijo y valor no vacío. */
function sufijosCon(prefijo: string, env: Entorno): string[] {
  return Object.keys(env)
    .filter((k) => k.startsWith(prefijo) && k.length > prefijo.length && leer(env[k]) !== null)
    .map((k) => k.slice(prefijo.length));
}

/**
 * ¿Hay AL MENOS una cuenta del procesador con el juego completo? Es lo que decide si el medio se ofrece.
 * Sincrónica y sin base: recorre los nombres de las variables (no recupera el slug, sólo responde sí/no).
 */
export function hayCuentaConfigurada(procesador: string, env: Entorno = process.env): boolean {
  if (procesador === "mercadopago") {
    return sufijosCon(MP_TOKEN, env).some((s) => leer(env[MP_PUBLICA + s]) !== null);
  }
  if (procesador === "payway") {
    if (!paywayBaseUrl(env)) return false;
    return sufijosCon(PW_PRIVADA, env).some((s) => leer(env[PW_PUBLICA + s]) !== null);
  }
  if (procesador === "nave") {
    if (!naveEntorno(env)) return false;
    return sufijosCon(NV_ID, env).some(
      (s) => leer(env[NV_SECRETO + s]) !== null && leer(env[NV_POS + s]) !== null && leer(env[NV_CLAVE_WEBHOOK + s]) !== null,
    );
  }
  return false;
}

/** De los slugs conocidos (sucursales del CRM), los que tienen el juego completo del procesador. */
export function cuentasConfiguradas(procesador: string, slugs: readonly string[], env: Entorno = process.env): string[] {
  return slugs.filter((s) => cuentaConfigurada(procesador, s, env));
}

/**
 * De los slugs conocidos, los que pueden validar avisos: Mercado Pago con el secreto del webhook cargado;
 * Nave con la clave de webhook y un entorno válido.
 */
export function cuentasConSecreto(
  procesador: "mercadopago" | "nave",
  slugs: readonly string[],
  env: Entorno = process.env,
): string[] {
  if (procesador === "nave") {
    return slugs.filter((s) => {
      const c = credencialesNave(s, env);
      return c.webhookKey !== null && c.entorno !== null;
    });
  }
  return slugs.filter((s) => credencialesMercadoPago(s, env).webhookSecret !== null);
}

/**
 * Lo que la CSP del checkout necesita de Payway: el ORIGEN de la base compartida, sólo si hay alguna
 * cuenta Payway completa. La key pública nunca estuvo en la política.
 */
/**
 * ¿La CSP del checkout tiene que dejar correr el checkout embebido de Nave? Sí si alguna cuenta Nave
 * completa tiene llave pública. Los hosts viven en `headers-seguridad.ts`.
 */
export function naveEmbebidoParaCsp(env: Entorno = process.env): boolean {
  return sufijosCon(NV_LLAVE_PUBLICA, env).some((s) => {
    const c = credencialesNave(s, env);
    return naveCompleta(c) && c.publicKey !== null;
  });
}

export function paywayParaCsp(env: Entorno = process.env): { origen: string } | null {
  if (!hayCuentaConfigurada("payway", env)) return null;
  const base = paywayBaseUrl(env);
  return base ? { origen: new URL(base).origin } : null;
}
