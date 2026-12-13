/**
 * Textos de la compra como invitado (change `compra-como-invitado`), con el trato de la marca
 * (`lib/registro.ts`) o neutros. Viven juntos para poder auditarlos con un test. El cliente pasa
 * `useRegistro()`; `TEXTOS_INVITADO` / `ERRORES_INVITADO` son las versiones de usted.
 */
import { textosDe, type ElegirTexto } from "./registro";

export function textosInvitado(r: ElegirTexto) {
  return {
    tituloDatos: r("Sus datos", "Tus datos"),
    introDatos: r(
      "Compre sin crear una cuenta. Le enviaremos el detalle del pedido por correo electrónico.",
      "Comprá sin crear una cuenta. Te mandamos el detalle del pedido por correo electrónico.",
    ),
    email: "Correo electrónico",
    emailConfirmacion: r("Repita su correo electrónico", "Repetí tu correo electrónico"),
    nombre: "Nombre y apellido",
    telefono: "Teléfono",
    telefonoAyuda: "Con código de área. Lo usamos para coordinar la entrega.",
    tituloFacturacion: "Facturación",
    consumidorFinal: "Consumidor final",
    facturaA: "Factura A",
    dni: "DNI",
    cuit: "CUIT",
    razonSocial: "Razón social",
    condicionIva: "Condición frente al IVA",
    condicionIvaPlaceholder: "Seleccionar condición",
    tituloDomicilio: "Domicilio de facturación",
    domicilioIntro: "Va en la factura. Para el retiro en el local lo necesitamos igual.",
    tituloDomicilioOpcional: "Domicilio de facturación (opcional)",
    domicilioIntroOpcional: r(
      "Como consumidor final que retira en el local no es obligatorio. Si lo indica, va en la factura.",
      "Como consumidor final que retira en el local no es obligatorio. Si lo indicás, va en la factura.",
    ),
    codigoPostal: "Código postal",
    codigoPostalEntrega: "Código postal de la entrega",
    calle: "Calle y número",
    ciudad: "Ciudad",
    provincia: "Provincia",
    provinciaPlaceholder: "Seleccionar provincia",
    continuar: "Continuar",
    verificando: "Verificando…",
    verificacionPendiente: r(
      "Estamos verificando que usted es una persona. Aguarde un instante.",
      "Estamos verificando que sos una persona. Esperá un instante.",
    ),
    verificacionFallida: r(
      "No pudimos verificar la solicitud. Recargue la página e inténtelo nuevamente.",
      "No pudimos verificar la solicitud. Recargá la página y probá de nuevo.",
    ),
    ingresar: "Ya tengo cuenta, ingresar",
    /** Justo después de ingresar, mientras se carga el checkout con la cuenta. */
    cargandoCuenta: r("Cargando los datos de su cuenta…", "Cargando los datos de tu cuenta…"),
    avisoCarrito: r("Puede completar su compra sin crear una cuenta.", "Podés completar tu compra sin crear una cuenta."),
    carritoTitulo: r("Está comprando como invitado", "Estás comprando como invitado"),
    botonIngresar: "Ingresar",
    botonRegistrarse: "Crear cuenta",
    /**
     * El invitado recarga o vuelve sin el token: no se muestra nada del pedido. «Pagar su pedido» es el
     * rótulo literal del botón del mail (`lib/pedido-mail.ts`): se cita igual en las dos versiones.
     */
    sinToken: r(
      "Para continuar, use el enlace «Pagar su pedido» que le enviamos por correo.",
      "Para continuar, usá el enlace «Pagar su pedido» que te mandamos por correo.",
    ),
    sinTokenTitulo: "No podemos mostrar este pedido",
    /** Confirmación por transferencia. */
    transferenciaComprobante: r(
      "Cuando realice la transferencia, envíenos el comprobante por WhatsApp o por correo electrónico indicando el número de su pedido.",
      "Cuando hagas la transferencia, mandanos el comprobante por WhatsApp o por correo electrónico con el número de tu pedido.",
    ),
    correoDetalle: r("Le enviamos el detalle a", "Te mandamos el detalle a"),
    tokenVencido: r(
      "Su sesión de compra venció. Para continuar, use el enlace «Pagar su pedido» que le enviamos por correo.",
      "Tu sesión de compra venció. Para continuar, usá el enlace «Pagar su pedido» que te mandamos por correo.",
    ),
  } as const;
}

export function erroresInvitado(r: ElegirTexto) {
  return {
    emailInvalido: r("Ingrese un correo electrónico válido.", "Ingresá un correo electrónico válido."),
    emailsDistintos: "Los correos electrónicos no coinciden.",
    nombre: r("Ingrese su nombre y apellido.", "Ingresá tu nombre y apellido."),
    telefono: r("Ingrese un teléfono válido, con código de área.", "Ingresá un teléfono válido, con código de área."),
    modo: r("Indique si necesita factura A o es consumidor final.", "Indicá si necesitás factura A o sos consumidor final."),
    verificacion: r("No pudimos verificar la solicitud. Inténtelo nuevamente.", "No pudimos verificar la solicitud. Probá de nuevo."),
    sinConexion: r(
      "No pudimos conectarnos. Revise su conexión e inténtelo de nuevo.",
      "No pudimos conectarnos. Revisá tu conexión y probá de nuevo.",
    ),
  } as const;
}

export type TextosInvitado = ReturnType<typeof textosInvitado>;
export type ErroresInvitado = ReturnType<typeof erroresInvitado>;

export const TEXTOS_INVITADO: TextosInvitado = textosInvitado(textosDe("usted"));
export const ERRORES_INVITADO: ErroresInvitado = erroresInvitado(textosDe("usted"));
