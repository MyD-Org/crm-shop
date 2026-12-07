import { textosDe, type ElegirTexto } from "@/lib/registro";

/**
 * Textos y topes del aviso de reingreso (change `aviso-reingreso`). El trato depende de la marca
 * (CLAUDE.md raíz, «Registro por marca»): lo neutro va una sola vez y lo que le habla al cliente
 * lleva sus dos versiones, `r(usted, vos)`, con la `r` que pasa quien lo muestra (`useRegistro()`
 * en el form, `textosDe(marca.registro)` en el servidor). Sin emojis; ejemplos y fixtures, siempre
 * `.example`.
 */

/** Campo trampa (honeypot): invisible para personas, los bots lo llenan. */
export const CAMPO_TRAMPA = "sitio_web";

/** Un envío más rápido que esto desde que se pintó el form no lo hizo una persona. */
export const MIN_LLENADO_MS = 3_000;
/** Un form pintado hace más de un día se recarga. */
export const MAX_LLENADO_MS = 24 * 60 * 60_000;

/** Rate limit por IP (`lib/rate-limit.ts`, `permitirAsync`): 5 por hora. La IP no se guarda. */
export const MAX_POR_IP = 5;
export const VENTANA_IP_MS = 60 * 60_000;

/** Tope de avisos PENDIENTES por email en el tenant. */
export const MAX_PENDIENTES_POR_EMAIL = 10;

/** Cantidad deseada: entero entre 1 y 999 (CHECK `avisos_cantidad`). */
export const CANTIDAD_MIN = 1;
export const CANTIDAD_MAX = 999;

/** Iguales al CHECK `avisos_largos` de la migración 0043. */
export const LARGOS = { email: 254, whatsapp: 40, alegraId: 64 } as const;

/** Tope de intentos de envío por aviso, vencimiento del claim del cron, lote y retención (rebanada S2). */
export const MAX_INTENTOS = 5;
export const CLAIM_VENCE_MIN = 30;
export const LOTE_MAX = 200;
export const TANDA_DISPONIBILIDAD = 100;
export const RETENCION_DIAS = 180;
export const RETENCION_PENDIENTES_DIAS = 365;

export const textosAviso = (r: ElegirTexto) =>
  ({
    // «cuando ingrese» es el producto (subjuntivo), no un imperativo: neutro.
    boton: "Avisarme cuando ingrese",
    titulo: "Avisarme cuando ingrese",
    descripcion: r(
      "Déjenos su correo y le avisaremos cuando este producto vuelva a estar disponible.",
      "Dejanos tu correo y te avisamos cuando este producto vuelva a estar disponible.",
    ),
    etiquetaEmail: "Correo electrónico",
    /** Con sesión iniciada no se pide el correo: se usa el de la cuenta. */
    descripcionConCuenta: (email: string) =>
      r(
        `Le avisaremos a ${email} cuando este producto vuelva a estar disponible.`,
        `Te avisamos a ${email} cuando este producto vuelva a estar disponible.`,
      ),
    etiquetaCantidad: r("Cantidad que necesita", "Cantidad que necesitás"),
    etiquetaEncargar: "Me interesa encargarlo",
    ayudaEncargar: r(
      "El local podrá contactarlo para coordinar el encargo. Esto no genera un pedido ni una reserva.",
      "El local te puede contactar para coordinar el encargo. Esto no genera un pedido ni una reserva.",
    ),
    etiquetaWhatsapp: "WhatsApp (opcional)",
    etiquetaConsentimiento: "Acepto que el local me contacte por WhatsApp para coordinar el encargo.",
    enviar: "Avisarme",
    enviando: "Enviando…",
    cerrar: "Cancelar",
    aclaracion: "Sujeto a disponibilidad al momento de la compra. No reserva unidades ni fija el precio.",
    ok: r(
      "Listo. Le avisaremos por correo cuando vuelva a estar disponible.",
      "Listo. Te avisamos por correo cuando vuelva a estar disponible.",
    ),
    okEncargar: r(
      "Listo. Le avisaremos por correo cuando vuelva a estar disponible y el local podrá contactarlo por el encargo.",
      "Listo. Te avisamos por correo cuando vuelva a estar disponible y el local te puede contactar por el encargo.",
    ),
  }) as const;

/**
 * Falla genérica, neutra: la acción la devuelve también cuando no pudo ni leer la marca (y por lo
 * tanto el trato), así que no puede depender de `r`.
 */
export const ERROR_GENERICO_AVISO = "No se pudo registrar el aviso. Se puede volver a intentar en unos minutos.";

export const erroresAviso = (r: ElegirTexto) =>
  ({
    email: r("Ingrese un correo válido.", "Ingresá un correo válido."),
    emailLargo: `El correo supera los ${LARGOS.email} caracteres.`,
    cantidad: r(
      `Ingrese una cantidad entre ${CANTIDAD_MIN} y ${CANTIDAD_MAX}.`,
      `Ingresá una cantidad entre ${CANTIDAD_MIN} y ${CANTIDAD_MAX}.`,
    ),
    whatsappLargo: `El WhatsApp supera los ${LARGOS.whatsapp} caracteres.`,
    consentimiento: r(
      "Para dejar su WhatsApp, acepte que el local lo contacte.",
      "Para dejar tu WhatsApp, aceptá que el local te contacte.",
    ),
    demasiados: r("Demasiados intentos. Inténtelo más tarde.", "Demasiados intentos. Probá más tarde."),
    topeEmail: r(
      "Ya tiene varios avisos pendientes con este correo. Cuando se resuelvan, podrá pedir otros.",
      "Ya tenés varios avisos pendientes con este correo. Cuando se resuelvan, vas a poder pedir otros.",
    ),
    noDisponible: "No es posible pedir el aviso para este producto.",
    generico: ERROR_GENERICO_AVISO,
  }) as const;

/**
 * Mail «Volvió a estar disponible», con el trato de la marca: lo arma `aviso-reingreso-mail.ts`
 * con `textosDe(registro)`.
 */
export const textosMail = (r: ElegirTexto) =>
  ({
    asunto: (producto: string) => `Ya hay disponible: ${producto}`,
    titulo: "Volvió a estar disponible",
    bajada: (producto: string) =>
      r(
        `El producto que nos consultó volvió a estar disponible: ${producto}.`,
        `El producto que nos consultaste volvió a estar disponible: ${producto}.`,
      ),
    aclaracion: "Las unidades son limitadas y la disponibilidad está sujeta a stock al momento de la compra.",
    boton: "Ver producto",
    preheader: (producto: string) => `${producto} volvió a estar disponible.`,
    pieMotivo: r(
      "Recibe este mensaje porque pidió que le avisáramos cuando este producto volviera a estar disponible.",
      "Recibís este mensaje porque pediste que te avisáramos cuando este producto volviera a estar disponible.",
    ),
    pieUnaVez: r("Se lo enviamos una sola vez.", "Te lo mandamos una sola vez."),
    pieBaja: r(
      "Si ya no desea recibir este aviso, puede darse de baja:",
      "Si ya no querés recibir este aviso, podés darte de baja:",
    ),
  }) as const;

/** La versión de usted, la de siempre. */
export const MAIL = textosMail(textosDe("usted"));

/** Página de baja (rebanada S2): lo neutro, también para el `metadata` estático. */
export const BAJA = {
  titulo: "Baja del aviso de reingreso",
  boton: "Confirmar baja",
  invalido: "Este enlace no es válido o el aviso ya no existe.",
  volver: "Volver a la tienda",
} as const;

/** Página de baja completa, con lo que le habla al cliente según el trato de la marca. */
export const textosBaja = (r: ElegirTexto) =>
  ({
    ...BAJA,
    descripcion: r(
      "Confirme si desea dejar de recibir el aviso de reingreso de este producto.",
      "Confirmá si querés dejar de recibir el aviso de reingreso de este producto.",
    ),
    hecho: r(
      "Se dio de baja del aviso. No recibirá más correos sobre este producto.",
      "Te diste de baja del aviso. No vas a recibir más correos sobre este producto.",
    ),
    error: r(
      "No se pudo procesar la baja. Inténtelo de nuevo en unos minutos.",
      "No se pudo procesar la baja. Probá de nuevo en unos minutos.",
    ),
  }) as const;
