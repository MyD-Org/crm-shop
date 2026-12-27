/**
 * Pago con Nave DENTRO de la tienda (`/checkout/nave`): lo que comparten el paso de pago, que deja los datos, y
 * la página, que los lee y monta el SDK oficial de Nave (`<payfac-sdk>`). Sin red ni secretos.
 *
 * Por qué una página propia y no un bloque dentro del checkout: el SDK pesa unos 2 MB comprimido y trae scripts
 * de terceros, así que no comparte documento con el resto del checkout; tiene su propia política de seguridad
 * (`headersPagoNave`), que sólo rige con una navegación completa; y el botón de MODO del SDK cambia la página
 * entera para abrir la app, algo que en un iframe no funciona.
 *
 * El resultado NUNCA sale del SDK: sus mensajes sólo deciden cuándo volver al checkout, que consulta el estado
 * al servidor (`PagoEnConfirmacion`).
 */
import type { PagoEmbebido } from "./tipos";

export const RUTA_PAGO_NAVE = "/checkout/nave";

/**
 * Versión fija del SDK, con su hash: el navegador no lo ejecuta si el archivo cambió. Se carga el paquete
 * directo (no `dist/index.js`, que sólo lo reexporta) para que el hash cubra el código que corre.
 * Al subir de versión, también en la política de seguridad (`NAVE` en headers-seguridad.ts), y el hash con
 * `openssl dgst -sha384 -binary <archivo> | openssl base64 -A`.
 */
export const URL_SDK_NAVE = "https://cdn.jsdelivr.net/npm/@ranty/ranty-sdk@4.0.14/dist/index-91dff8ca.js";
export const INTEGRIDAD_SDK_NAVE = "sha384-czw0q9C6z50PmJ9+zIyOgGpe7PvP6SXjO56ZXO8mJf52eMD3VNHnGSxnwb7T8mKp";
export const ETIQUETA_SDK_NAVE = "payfac-sdk";

/** Qué muestra el SDK: el pedido y su total ya los muestra la tienda, y la vuelta la maneja la página. */
export const AJUSTES_SDK_NAVE = {
  customerProperties: {
    show_title: false,
    show_subtitle: true,
    show_order_detail: false,
    enable_auto_redirect: false,
    hide_footer: false,
    show_new_checkout: false,
  },
};

export interface DatosPagoNave extends PagoEmbebido {
  numero: string;
  total: number;
  /** Página de pago de Nave para la misma intención: el respaldo si el SDK no carga. */
  redireccion: string;
  /** Ruta del checkout a la que se vuelve, SIN el token del invitado. */
  volver: string;
  /** El pedido es de un invitado: sin su token no se puede volver al checkout. */
  invitado: boolean;
}

const CLAVE = "pago-nave";

type Almacen = Pick<Storage, "getItem" | "setItem">;

/** Respuesta de `POST /api/pagos/nave` con datos para pagar en la tienda. */
export interface RespuestaEmbebida {
  embebido?: unknown;
  volver?: unknown;
  redireccion?: unknown;
}

const texto = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/**
 * Deja listos los datos y devuelve la URL de la página de pago, o null si la respuesta no los trae (se paga en
 * el sitio de Nave). El token del invitado viaja sólo en el fragmento, que no llega a ningún servidor: la
 * página lo lee y lo borra de la barra. Nunca se guarda.
 */
export function prepararPagoNave(
  r: RespuestaEmbebida,
  pedido: { numero: string; total: number },
  origen: string,
  almacen: Almacen,
): string | null {
  const e = r.embebido as Partial<PagoEmbebido> | null | undefined;
  const referencia = texto(e?.referencia);
  const publicKey = texto(e?.publicKey);
  const redireccion = texto(r.redireccion);
  const volverCrudo = texto(r.volver);
  if (!referencia || !publicKey || !redireccion || !volverCrudo) return null;
  if (e?.entorno !== "sandbox" && e?.entorno !== "produccion") return null;
  let volver: URL;
  try {
    volver = new URL(volverCrudo, origen);
  } catch {
    return null;
  }
  if (volver.origin !== origen) return null;
  const token = volver.searchParams.get("t");
  volver.searchParams.delete("t");
  const datos: DatosPagoNave = {
    referencia,
    publicKey,
    entorno: e.entorno,
    numero: pedido.numero,
    total: pedido.total,
    redireccion,
    volver: `${volver.pathname}${volver.search}`,
    invitado: token !== null,
  };
  try {
    almacen.setItem(CLAVE, JSON.stringify(datos));
  } catch {
    return null; // sin almacenamiento (modo privado estricto): se paga en el sitio de Nave
  }
  return token ? `${RUTA_PAGO_NAVE}#t=${encodeURIComponent(token)}` : RUTA_PAGO_NAVE;
}

/** Los datos que dejó `prepararPagoNave`, o null si no hay ninguno (se abrió la página suelta). */
export function leerPagoNave(almacen: Pick<Storage, "getItem">): DatosPagoNave | null {
  try {
    const d = JSON.parse(almacen.getItem(CLAVE) ?? "null") as DatosPagoNave | null;
    if (!d || !texto(d.referencia) || !texto(d.publicKey) || !texto(d.redireccion)) return null;
    if (!texto(d.volver) || !d.volver.startsWith("/checkout?")) return null;
    return new URL(d.redireccion).protocol === "https:" ? d : null;
  } catch {
    return null;
  }
}

/** Token del invitado que vino en el fragmento de la URL. */
export function tokenDelFragmento(hash: string): string | null {
  return texto(new URLSearchParams(hash.replace(/^#/, "")).get("t"));
}

/** Adónde volver, o null si es de un invitado y su token se perdió (recargó la página). */
export function urlDeVuelta(d: Pick<DatosPagoNave, "volver" | "invitado">, token: string | null): string | null {
  if (token) return `${d.volver}&t=${encodeURIComponent(token)}`;
  return d.invitado ? null : d.volver;
}

/** `env` del SDK. */
export const entornoSdkNave = (e: DatosPagoNave["entorno"]) => (e === "produccion" ? "production" : "sandbox");

/**
 * Qué hacer con un mensaje del SDK (`window.postMessage`):
 * - `volver`: terminó (aprobado, o Nave no deja más intentos): el checkout consulta el resultado.
 * - `error`: el SDK no pudo abrir la intención: se ofrece el sitio de Nave.
 * - null: nada. Un rechazo se queda acá: el SDK ofrece probar con otro medio sobre la misma intención, y un
 *   error al pagar (`DIRECT_PAYMENT_ERROR`) lo explica el propio SDK.
 */
export function accionDeMensajeNave(datos: unknown): "volver" | "error" | null {
  const tipo = (datos as { type?: unknown } | null | undefined)?.type;
  switch (tipo) {
    case "SUCCESS_PROCESSED":
    case "BLOCKED":
      return "volver";
    case "AUTH_ERROR":
    case "AUTH_PAYMENT_REQUEST":
    case "PAYMENT_REQUEST_ERROR":
    case "LOAD_DATA_ERROR":
      return "error";
    default:
      return null;
  }
}
