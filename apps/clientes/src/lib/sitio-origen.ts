/**
 * Sitio (origen) donde se hizo un pedido (`orders.sitio_origen`, migración 0044). El mismo código
 * corre en más de un dominio y el mail del pedido tiene que linkear al sitio donde se compró.
 * Nunca sale de headers del request: sólo del entorno del despliegue.
 */
import { textosDe, type ElegirTexto } from "./registro";

const LOCAL = new Set(["localhost", "127.0.0.1"]);

/** Origen normalizado (https; http sólo local) o null si no es una URL válida. */
export function normalizarOrigenSitio(v: string | null | undefined): string | null {
  const s = v?.trim();
  if (!s) return null;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (u.protocol === "http:" && !LOCAL.has(u.hostname)) return null;
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  return u.origin.toLowerCase();
}

/** Sitio de este despliegue: `NEXT_PUBLIC_SITE_URL` normalizada. */
export function sitioOrigenDeEntorno(): string | null {
  return normalizarOrigenSitio(process.env.NEXT_PUBLIC_SITE_URL);
}

/**
 * Base de los links de los mails de un pedido: el sitio guardado si es válido; si no (pedido
 * anterior a 0044 o dato roto), el del entorno, que es lo que usaban los mails hasta ahora.
 */
export function sitioParaMailDelPedido(guardado: string | null | undefined): string | undefined {
  return normalizarOrigenSitio(guardado) ?? sitioOrigenDeEntorno() ?? undefined;
}

/**
 * Guarda de sitio al recotizar un pedido (change `precios-desde-listas-alegra`, D9). Cada despliegue
 * del Shop cotiza con SU cuenta de precios (`shopCuentaPrecios()`), así que cambiar el medio de pago
 * o ver las cuotas de un pedido sólo vale desde el sitio donde se hizo: desde otro, el pedido se
 * recotizaría con los precios de otra tienda. Un pedido sin sitio (anterior a 0044) sólo desde el
 * despliegue de la cuenta `principal` (los pedidos viejos son todos de ahí). Puro: sin entorno.
 */
export function pedidoEsDeEsteSitio(
  sitioDelPedido: string | null | undefined,
  despliegue: { sitio: string | null; cuentaPrecios: string },
): boolean {
  const delPedido = normalizarOrigenSitio(sitioDelPedido);
  if (delPedido === null) return despliegue.cuentaPrecios === "principal";
  return despliegue.sitio !== null && delPedido === despliegue.sitio;
}

/** El 409 de la guarda, con el trato de la marca (`lib/registro.ts`): lo muestra el checkout. */
export function mensajePedidoDeOtroSitio(r: ElegirTexto): string {
  return r(
    "Este pedido se hizo en otra tienda. Cambie el medio de pago o las cuotas desde el sitio donde lo realizó.",
    "Este pedido se hizo en otra tienda. Cambiá el medio de pago o las cuotas desde el sitio donde lo hiciste.",
  );
}

/** La versión de usted, la de siempre. */
export const MENSAJE_PEDIDO_DE_OTRO_SITIO = mensajePedidoDeOtroSitio(textosDe("usted"));
