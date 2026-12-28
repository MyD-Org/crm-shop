/**
 * Textos de `/pagar/[token]` (change `compra-como-invitado`, S3), con el trato de la marca
 * (`lib/registro.ts`) o neutros; viven juntos para poder auditarlos con un test. La página pasa
 * `textosDe(marca.registro)` y el CTA `useRegistro()`; las constantes son las versiones de usted.
 */
import { textosDe, type ElegirTexto } from "./registro";

export function textosPagar(r: ElegirTexto) {
  return {
    /** Una sola respuesta para todo lo que no se puede pagar: no revela si el pedido existe. */
    noDisponibleTitulo: "Enlace no disponible",
    noDisponible: r(
      "Este enlace ya no está disponible. Comuníquese con el local.",
      "Este enlace ya no está disponible. Escribile al local.",
    ),
    pagadoTitulo: "Pedido pagado",
    pagado: "Este pedido ya fue pagado.",
    limiteTitulo: "Demasiadas consultas",
    limite: r(
      "Hizo demasiados intentos. Espere unos minutos e inténtelo de nuevo.",
      "Hiciste demasiados intentos. Esperá unos minutos y probá de nuevo.",
    ),
    verCatalogo: "Ver catálogo",
    /** Pedido pendiente de pago en línea: pagarlo o cancelarlo. */
    pendienteTitulo: "Pedido pendiente de pago",
    pendiente: r(
      "Puede pagar este pedido ahora o, si ya no lo necesita, cancelarlo.",
      "Podés pagar este pedido ahora o, si ya no lo necesitás, cancelarlo.",
    ),
    pagar: "Pagar el pedido",
    cancelar: "Cancelar pedido",
    volver: "Volver",
    confirmarTitulo: r("¿Desea cancelar este pedido?", "¿Querés cancelar este pedido?"),
    confirmar: "Se cancelará el pedido y se liberarán los productos reservados. Esta acción no se puede deshacer.",
    canceladoTitulo: "Pedido cancelado",
    cancelado: r(
      "Este pedido fue cancelado. Puede armar uno nuevo desde el catálogo.",
      "Este pedido fue cancelado. Podés armar uno nuevo desde el catálogo.",
    ),
    errorCancelar: r(
      "No se pudo cancelar el pedido. Inténtelo de nuevo en un momento o comuníquese con el local.",
      "No se pudo cancelar el pedido. Probá de nuevo en un momento o escribile al local.",
    ),
    sinConexion: r(
      "No pudimos conectarnos. Revise su conexión e inténtelo de nuevo.",
      "No pudimos conectarnos. Revisá tu conexión y probá de nuevo.",
    ),
  } as const;
}

/** Cuenta del invitado al terminar la compra (CTA «Cree su cuenta»). */
export function textosCrearCuenta(r: ElegirTexto) {
  return {
    titulo: r("Cree su cuenta", "Creá tu cuenta"),
    descripcion: r(
      "Con el correo electrónico de este pedido (puede usar Google o una contraseña) sus pedidos quedarán asociados a su cuenta y podrá seguirlos en Mi cuenta.",
      "Con el correo electrónico de este pedido (podés usar Google o una contraseña) tus pedidos quedan asociados a tu cuenta y los seguís en Mi cuenta.",
    ),
    asociacion: r(
      "Los pedidos hechos con este correo en los últimos 30 días se asociarán a su cuenta.",
      "Los pedidos hechos con este correo en los últimos 30 días se asocian a tu cuenta.",
    ),
    boton: "Crear mi cuenta",
  } as const;
}

export const TEXTOS_PAGAR = textosPagar(textosDe("usted"));
export const TEXTOS_CREAR_CUENTA = textosCrearCuenta(textosDe("usted"));
