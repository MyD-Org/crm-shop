/**
 * Textos de error que la API devuelve en la compra del invitado (change `compra-como-invitado`), con
 * el trato de la marca (`lib/registro.ts`) o neutros. Viven juntos para poder auditarlos con un test.
 * Las rutas pasan `textosDe((await getMarca()).registro)`; `MENSAJES_INVITADO` es la versión de usted.
 */
import { textosDe, type ElegirTexto } from "./registro";

export function mensajesInvitado(r: ElegirTexto) {
  return {
    /** Turnstile ausente, vencido o rechazado. */
    verificacion: r("No pudimos verificar la solicitud. Inténtelo nuevamente.", "No pudimos verificar la solicitud. Probá de nuevo."),
    /** Origen cruzado o tipo de contenido que no es JSON. */
    solicitudInvalida: "No pudimos procesar la solicitud.",
    /** Más de lo que hace una persona: por minuto o por día desde la misma conexión. */
    demasiadosIntentos: r(
      "Hizo demasiados intentos de confirmar el pedido. Espere unos minutos e inténtelo de nuevo.",
      "Hiciste demasiados intentos de confirmar el pedido. Esperá unos minutos y probá de nuevo.",
    ),
    emailInvalido: r("Ingrese un correo electrónico válido.", "Ingresá un correo electrónico válido."),
    emailsDistintos: "Los correos electrónicos no coinciden.",
    telefonoInvalido: r("Ingrese un teléfono válido, con código de área.", "Ingresá un teléfono válido, con código de área."),
    /**
     * Tope de pedidos pendientes de pago por email. Cuentan los medios manuales (transferencia,
     * efectivo…) y los de pago en línea con un cobro en curso (`contarPendientesInvitado`).
     */
    pendientesTope: r(
      "Ya tiene pedidos pendientes de pago. Complete el pago de esos pedidos o comuníquese con el local.",
      "Ya tenés pedidos pendientes de pago. Completá el pago de esos pedidos o escribile al local.",
    ),
    /** Falta configuración del servidor (Turnstile o el secreto del pedido): la compra sin cuenta no se ofrece. */
    noDisponible: r(
      "La compra sin cuenta no está disponible por el momento. Inicie sesión o inténtelo más tarde.",
      "La compra sin cuenta no está disponible por el momento. Iniciá sesión o probá más tarde.",
    ),
    /** Token de compra vencido: se lo lleva al enlace del mail. */
    tokenVencido: r(
      "Su sesión de compra venció. Para continuar, use el enlace «Pagar su pedido» que le enviamos por correo.",
      "Tu sesión de compra venció. Para continuar, usá el enlace «Pagar su pedido» que te mandamos por correo.",
    ),
    /** Límite de consultas del pedido de invitado. */
    limiteConsultas: r("Demasiadas consultas. Espere unos minutos.", "Demasiadas consultas. Esperá unos minutos."),
    /** El invitado no cancela: contacta al local. */
    sinCancelar: r(
      "Este pedido no se puede cancelar desde la tienda. Comuníquese con el local.",
      "Este pedido no se puede cancelar desde la tienda. Escribile al local.",
    ),
    /** Cuerpo que no es un objeto JSON. */
    cuerpoInvalido: "Body inválido",
  } as const;
}

export type MensajesInvitado = ReturnType<typeof mensajesInvitado>;

export const MENSAJES_INVITADO: MensajesInvitado = mensajesInvitado(textosDe("usted"));

export type MotivoInvitado =
  | "pendientes_tope"
  | "token_vencido"
  | "invitado_no_disponible"
  | "verificacion_fallida"
  | "invitado_sin_cancelar";
