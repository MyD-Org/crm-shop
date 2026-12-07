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
