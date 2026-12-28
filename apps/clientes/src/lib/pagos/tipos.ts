/**
 * Vocabulario propio de pagos. Módulo PURO: sin DB, sin red, sin secretos.
 *
 * Lo importan tanto el servidor como el checkout (client component), así que no
 * puede arrastrar el cliente HTTP de ningún proveedor.
 *
 * La idea que ordena todo: **el resto del sistema no habla el idioma de
 * Mercado Pago**. Cada proveedor traduce sus códigos a estos tipos dentro de su
 * propio archivo. Cuando entre Mobbex o MODO, se agrega una tabla de traducción
 * y nada más — los mensajes al cliente se escriben una sola vez, acá.
 */

import type { PagoEstado } from "@/data/orders";
import { textosDe, type ElegirTexto } from "../registro";
import type { FormaPrecio } from "./opciones-cobro";

/** Medios que puede elegir el comprador dentro de un proveedor online. */
export type PagoMedio = "tarjeta" | "cuenta_mp";

/** Con qué pagó el comprador, según el proveedor. */
export type TipoMedioPago = "credito" | "debito" | "prepaga" | "dinero_en_cuenta";

/**
 * Datos del medio con el que se cobró, para que el local vea cómo pagó el cliente (detalle del pedido
 * en el CRM). Sólo lo que el proveedor informa en la respuesta del pago: nunca el titular ni el BIN.
 * Todos opcionales: cada proveedor trae lo suyo (Payway no informa los últimos 4 dígitos).
 */
export interface InfoPago {
  tipo?: TipoMedioPago;
  /** Marca legible: "Visa", "Mastercard". */
  marca?: string;
  /** Últimos 4 dígitos de la tarjeta. */
  ultimos4?: string;
  /** Cuándo se aprobó el pago (ISO 8601). */
  aprobadoEn?: string;
  /** Código de autorización del emisor. */
  autorizacion?: string;
  /** Número de cupón (ticket) de Payway. */
  cupon?: string;
  /** Lo que acredita el proveedor a la tienda, en pesos, ya descontados sus cargos. */
  netoRecibido?: number;
  /** Lo que descontó el proveedor (comisión, costo de las cuotas sin interés, retenciones), en pesos. */
  costoProcesador?: number;
  /** Banco emisor de la tarjeta, legible (Nave: `issuer`), hasta 40 caracteres. */
  emisor?: string;
  /** Promoción con la que se cobraron las cuotas (Nave: `promo_id`). */
  promo?: string;
  /** Las cuotas del pago llevan interés que paga el comprador (Nave: `has_interest`). */
  conInteres?: boolean;
}

/**
 * `orders.pago_info`: el medio del cobro (`InfoPago`) más la cuenta de cobro (slug de la sucursal) con la
 * que se cobró y, sólo si fue otra, la que le correspondía al pedido. Contrato aditivo con el CRM
 * (`parseInfoPago` descarta lo que no conoce). Ausentes en pagos anteriores a la migración 0035.
 */
export type PagoInfoOrden = InfoPago & { cuentaCobro?: string; cuentaCobroPrevista?: string };

/**
 * Por qué se cayó un pago, en términos nuestros.
 *
 * No son los códigos del proveedor: son las categorías que cambian **qué le
 * decimos al cliente que haga**. Dos códigos distintos que se resuelven igual
 * comparten motivo; un código que se resuelve distinto merece el suyo.
 */
export type MotivoRechazo =
  /** Se arregla acá mismo, reescribiendo la tarjeta. */
  | "datos_invalidos"
  /** Se arregla con otra tarjeta o pagando por transferencia. */
  | "fondos"
  | "limite"
  | "cuotas_no_disponibles"
  /** La cantidad de cuotas del pago no es la congelada en el pedido (otra lista de precios). */
  | "cuotas_distintas"
  /** La forma de pago (crédito, débito, cuenta de Mercado Pago) está deshabilitada para el medio en el admin. */
  | "opcion_no_habilitada"
  /** La forma del cobro no es la congelada en el pedido (listas de precio por forma de pago). */
  | "forma_distinta"
  /** La cuota sin interés elegida no vale para la marca de la tarjeta (restricción del admin). */
  | "marca_no_permitida"
  /** Mercado Pago no respondió la consulta de cuotas con interés: no se cobra lo que no se pudo confirmar. */
  | "planes_no_disponibles"
  /** Se resuelve rehaciendo el intento, sin cambiar nada. */
  | "desafio_vencido"
  /** Requiere que el cliente hable con su banco. */
  | "banco_rechazo"
  | "tarjeta_inhabilitada"
  | "requiere_autorizacion"
  /** Situaciones donde reintentar YA es lo peor que puede hacer. */
  | "demasiados_intentos"
  /** Antifraude. Nunca se explica el motivo real. */
  | "riesgo"
  /** El control de seguridad del procesador (Cybersource) rechazó el pago: sirve otra tarjeta u otro medio. */
  | "control_seguridad"
  /** La tarjeta no aprobó el pago sin dar un motivo (o no se acepta para esta compra): otra tarjeta u otro medio. */
  | "no_aprobado"
  /** El banco pidió validar al titular (3DS) y la validación no se completó. */
  | "validacion_banco"
  /** 3DS obligatorio (compras grandes) y la tarjeta o el banco no lo admite: reintentar no sirve, otra tarjeta u otro medio. */
  | "sin_3ds"
  | "desconocido";

/**
 * Mensajes al comprador. Cada uno dice **qué pasó** y **qué hacer** — un
 * "error al procesar el pago" convierte en pérdida una venta que casi siempre
 * era recuperable: la mayoría de los rechazos se arreglan reintentando bien.
 *
 * `riesgo` no explica el motivo a propósito: detallar el antifraude es darle un
 * mapa a quien está probando tarjetas robadas.
 *
 * Con el trato de la marca (`lib/registro.ts`): la ruta pasa `textosDe(marca.registro)`.
 */
export function mensajesRechazo(r: ElegirTexto): Record<MotivoRechazo, string> {
  return {
    datos_invalidos: r(
      "Revise el número, la fecha de vencimiento y el código de seguridad.",
      "Revisá el número, la fecha de vencimiento y el código de seguridad.",
    ),
    fondos: r(
      "La tarjeta no tiene fondos suficientes para este monto. Pruebe con otra o pague por transferencia.",
      "La tarjeta no tiene fondos suficientes para este monto. Probá con otra o pagá por transferencia.",
    ),
    limite: r(
      "El monto supera el límite de su tarjeta. Pruebe con otra, en cuotas, o por transferencia.",
      "El monto supera el límite de tu tarjeta. Probá con otra, en cuotas, o por transferencia.",
    ),
    cuotas_no_disponibles: r(
      "Esa cantidad de cuotas no está disponible para su tarjeta. Elija otra opción de cuotas.",
      "Esa cantidad de cuotas no está disponible para tu tarjeta. Elegí otra opción de cuotas.",
    ),
    cuotas_distintas: r(
      "La cantidad de cuotas no coincide con la seleccionada. Vuelva a elegir su medio de pago.",
      "La cantidad de cuotas no coincide con la seleccionada. Volvé a elegir tu medio de pago.",
    ),
    opcion_no_habilitada: r(
      "Esa forma de pago no está disponible para este medio. Elija otra forma de pago u otro medio de pago.",
      "Esa forma de pago no está disponible para este medio. Elegí otra forma de pago u otro medio de pago.",
    ),
    forma_distinta: r(
      "La forma de pago elegida no coincide con la de su pedido. Vuelva a seleccionarla e inténtelo nuevamente.",
      "La forma de pago elegida no coincide con la de tu pedido. Volvé a elegirla y probá de nuevo.",
    ),
    marca_no_permitida: r(
      "Esa cantidad de cuotas sin interés no está disponible con esta tarjeta. Elija otra cantidad de cuotas u otra tarjeta.",
      "Esa cantidad de cuotas sin interés no está disponible con esta tarjeta. Elegí otra cantidad de cuotas u otra tarjeta.",
    ),
    planes_no_disponibles: r(
      "No pudimos confirmar las cuotas con interés. Elija 1 pago u otra cantidad de cuotas, o inténtelo de nuevo en unos minutos.",
      "No pudimos confirmar las cuotas con interés. Elegí 1 pago u otra cantidad de cuotas, o probá de nuevo en unos minutos.",
    ),
    desafio_vencido: r(
      "Se venció el tiempo para validar el pago con su banco. Vuelva a intentarlo y complete la validación apenas se la pida.",
      "Se venció el tiempo para validar el pago con tu banco. Volvé a intentarlo y completá la validación apenas te la pida.",
    ),
    banco_rechazo: r(
      "Su banco rechazó la operación. Llame al número del dorso de la tarjeta y pida que la habiliten para compras online.",
      "Tu banco rechazó la operación. Llamá al número del dorso de la tarjeta y pedí que la habiliten para compras online.",
    ),
    tarjeta_inhabilitada: r(
      "Esta tarjeta está inhabilitada. Llame a su banco para activarla o use otra.",
      "Esta tarjeta está inhabilitada. Llamá a tu banco para activarla o usá otra.",
    ),
    requiere_autorizacion: r(
      "Su banco necesita autorizar este pago. Llame al número del dorso de la tarjeta y vuelva a intentarlo.",
      "Tu banco necesita autorizar este pago. Llamá al número del dorso de la tarjeta y volvé a intentarlo.",
    ),
    demasiados_intentos: r(
      "Demasiados intentos con esta tarjeta. Espere unos minutos o use otra.",
      "Demasiados intentos con esta tarjeta. Esperá unos minutos o usá otra.",
    ),
    riesgo: r(
      "No pudimos procesar el pago. Pruebe con otro medio o escríbanos y lo resolvemos.",
      "No pudimos procesar el pago. Probá con otro medio o escribinos y lo resolvemos.",
    ),
    control_seguridad: r(
      "El pago no pasó el control de seguridad del procesador. Inténtelo con otra tarjeta o elija otro medio de pago.",
      "El pago no pasó el control de seguridad del procesador. Probá con otra tarjeta o elegí otro medio de pago.",
    ),
    no_aprobado: r(
      "Su tarjeta no aprobó el pago y no se le cobró nada. Pruebe con otra tarjeta o elija otro medio de pago.",
      "Tu tarjeta no aprobó el pago y no se te cobró nada. Probá con otra tarjeta o elegí otro medio de pago.",
    ),
    validacion_banco: r(
      "Su banco no pudo validar la compra y no se le cobró nada. Inténtelo de nuevo y complete la validación que le pida el banco, o use otra tarjeta.",
      "Tu banco no pudo validar la compra y no se te cobró nada. Probá de nuevo y completá la validación que te pida el banco, o usá otra tarjeta.",
    ),
    sin_3ds: r(
      "Para compras de este monto su banco tiene que validar la compra, y esta tarjeta no lo permite. No se le cobró nada. Use otra tarjeta o pague por transferencia.",
      "Para compras de este monto tu banco tiene que validar la compra, y esta tarjeta no lo permite. No se te cobró nada. Usá otra tarjeta o pagá por transferencia.",
    ),
    desconocido: r(
      "El pago no se aprobó y no se le cobró nada. Inténtelo de nuevo o elija otro medio de pago.",
      "El pago no se aprobó y no se te cobró nada. Probá de nuevo o elegí otro medio de pago.",
    ),
  };
}

/** La versión de usted, para quien todavía no recibe el registro. */
export const MENSAJE_RECHAZO: Record<MotivoRechazo, string> = mensajesRechazo(textosDe("usted"));

/**
 * ¿Tiene sentido que el cliente reintente con la MISMA tarjeta?
 *
 * Lo usa el checkout para decidir si deja el formulario listo para reintentar o
 * si empuja a cambiar de medio. Reintentar igual cuando el banco pide una
 * llamada solo suma rechazos y baja la tasa de aprobación.
 */
export function convieneReintentar(motivo: MotivoRechazo): boolean {
  return (
    motivo === "datos_invalidos" ||
    motivo === "cuotas_no_disponibles" ||
    motivo === "marca_no_permitida" ||
    motivo === "planes_no_disponibles" ||
    motivo === "desafio_vencido" ||
    motivo === "validacion_banco"
  );
}

/** Desafío 3D Secure pendiente: el banco quiere validar al titular. */
export interface Desafio3DS {
  externalResourceUrl: string;
  creq: string;
}

/**
 * Estado de un pago traducido a lo nuestro. Mapea 1 a 1 con las columnas
 * `pago_*` de `orders`.
 */
export interface EstadoPago {
  estado: PagoEstado;
  /** Id del pago en el proveedor. Lo que hace idempotente al webhook. */
  referencia: string;
  /**
   * Pedido al que pertenece el pago, según el propio proveedor (lo mandamos
   * nosotros al crearlo). Es el respaldo del webhook para un pago cuya
   * referencia no está en la base: sin esto, un intento viejo que se aprueba
   * tarde se descartaba como "referencia desconocida".
   */
  pedidoId?: string;
  /** Código crudo del proveedor, sin traducir. Para poder diagnosticar. */
  detalle: string;
  /**
   * El POST de cobro falló (5xx, timeout, respuesta ilegible) y se recuperó como pendiente por consulta.
   * Diagnóstico YA SANEADO para `pago_intentos.error_proveedor`; no cambia el estado del intento.
   */
  errorProveedor?: { detalle: string; status: number | null };
  /** Solo cuando `estado === "fallido"`. */
  motivo?: MotivoRechazo;
  /**
   * El proveedor informó un contracargo o una devolución.
   *
   * Lo calcula el proveedor, que es el único que ve su status crudo. Antes esto
   * se intentaba deducir afuera comparando contra `estado` y `detalle`, y no
   * podía funcionar: `estado` ya está traducido a nuestro vocabulario y
   * `detalle` es el status_detail, así que la comparación nunca daba true y un
   * contracargo no llegaba a desmarcar el pedido.
   */
  reversion?: boolean;
  /** Presente cuando el banco pide 3DS: hay que renderizar el desafío. */
  desafio?: Desafio3DS;
  /** Cuotas reales informadas por el proveedor. */
  cuotasPagadas?: number;
  /** Total que paga el comprador, con interés. Nunca reemplaza el total del pedido. */
  totalPagado?: number;
  /**
   * Moneda del pago (ISO 4217), si el proveedor la informa. Un pago aprobado en otra moneda que la
   * del pedido no lo acredita (ver `motivoNoAcreditable`).
   */
  moneda?: string;
  /** Medio con el que se cobró (marca, últimos 4, etc.), si el proveedor lo informó. */
  info?: InfoPago;
  /**
   * El proveedor no conoce ese pago (consulta sin resultado). No significa "fallido": el request pudo
   * no haber llegado o seguir en vuelo. Quien reconcilia decide, según la antigüedad del intento,
   * cuándo darlo por perdido (ver `RESERVA_NO_LLEGO_MS`).
   */
  noEncontrado?: boolean;
  /**
   * URL a la que se lleva al comprador para pagar (procesadores con redirección, como Nave). La devuelven
   * `crearPago` y, con `rechazoReintentable`, `consultarPago`; el adaptador valida que el host sea del
   * procesador.
   */
  redireccion?: string;
  /**
   * Datos para montar el checkout embebido del procesador en el navegador (Nave con llave pública). Sólo
   * lo devuelve `crearPago`, junto con `redireccion`, que queda como alternativa si el embebido falla.
   */
  embebido?: { paymentRequestId: string; publicKey: string; entorno: "sandbox" | "produccion" };
  /**
   * La intención de pago existe pero el comprador no llegó a intentar pagar (sin intentos de pago en
   * el procesador). Con `fallido` (intención vencida o deshabilitada) no se avisa un rechazo; con
   * `pendiente` el checkout vuelve a ofrecer el pago.
   */
  sinIntentoDelComprador?: boolean;
  /**
   * El último intento del comprador se rechazó pero la MISMA intención se puede seguir pagando en el sitio
   * del procesador (Nave: «Probar otro medio de pago»). Va con `pendiente`: darla por fallida haría que
   * nadie vuelva a consultarla y que un pago aprobado después quede sin registrar y se cobre de nuevo. El
   * checkout avisa el rechazo y vuelve a ofrecer el pago sobre esa misma intención.
   */
  rechazoReintentable?: boolean;
}

/**
 * Datos del pedido y del comprador para el control de fraude del procesador. Salen SIEMPRE del pedido
 * congelado y de la sesión del servidor, nunca del navegador. Sólo los pide un proveedor con
 * `requiereAntifraude`.
 */
export interface DatosAntifraude {
  /** Identificador estable del comprador en el sitio (no un email). */
  clienteId: string;
  email: string;
  /** Nombre de contacto del pedido, completo. */
  nombre: string;
  telefono: string;
  /** Días desde que el comprador se registró, si se conoce. */
  diasEnSitio?: number;
  facturacionDomicilio?: string | null;
  entrega: { tipo: "retiro" | "envio"; ciudad?: string | null; direccion?: string | null };
  /** `total` = total de la línea en pesos, con IVA. */
  items: { sku: string; nombre: string; cantidad: number; total: number }[];
}

/**
 * Datos del pedido que un procesador usa para aprobar más pagos (no para decidir qué se cobra): líneas,
 * nombre del comprador y domicilio de entrega. Salen SIEMPRE del pedido congelado, nunca del navegador.
 * Sólo los recibe un proveedor con `aceptaInfoAdicional`; faltar no impide cobrar.
 */
export interface InfoAdicionalPago {
  /** `precioUnitario` en pesos, con IVA. La suma no tiene por qué dar el total del pedido. */
  items: { id: string; titulo: string; cantidad: number; precioUnitario: number }[];
  nombre?: string;
  apellido?: string;
  /** Sólo si el pedido se envía. */
  envio?: { direccion: string; ciudad?: string };
}

/** Lo que hace falta para crear un pago. El monto NUNCA sale del browser. */
export interface DatosPago {
  pedidoId: string;
  /** Total en pesos, leído del pedido ya persistido. */
  monto: number;
  descripcion: string;
  medio: PagoMedio;
  emailComprador?: string;
  /** Token de tarjeta que devolvió el brick. Ausente para `cuenta_mp`. */
  token?: string;
  cuotas?: number;
  metodoPagoId?: string;
  tipoDocumento?: string;
  numeroDocumento?: string;
  /**
   * Id del intento de cobro (`pago_intentos`). Un proveedor que arma su propio id de operación a
   * partir de él (ver `referenciaDeIntento`) lo necesita; los demás lo ignoran.
   */
  intentoId?: string;
  /** Primeros 6 dígitos de la tarjeta (los informa la tokenización). Sólo para proveedores que lo exigen. */
  bin?: string;
  /** Datos para el control de fraude. Sólo para proveedores con `requiereAntifraude`. */
  antifraude?: DatosAntifraude;
  /**
   * Emisor de la tarjeta que informó el formulario del navegador (sólo dígitos). Es una pista para el
   * procesador: no decide monto, cuenta ni cuotas. Sólo para proveedores con `aceptaInfoAdicional`.
   */
  issuerId?: string;
  /** Id de dispositivo que generó el script de seguridad del procesador en el navegador (saneado). */
  deviceId?: string;
  /** Líneas, comprador y entrega del pedido. Sólo para proveedores con `aceptaInfoAdicional`. */
  infoAdicional?: InfoAdicionalPago;
  /**
   * URL del webhook del entorno que crea el pago. Ver `urlNotificacion()` en
   * mercadopago.ts: sin esto MP usa la URL del panel, que depende del modo de
   * las credenciales y no del entorno.
   */
  urlNotificacion?: string;
  /** Procesadores con redirección: adónde vuelve el comprador al terminar (checkout del pedido). */
  urlRetorno?: string;
  /** Procesadores con redirección: segundos que vive la intención de pago. */
  venceEnSeg?: number;
  /**
   * Procesadores con redirección: forma de PRECIO congelada en el pedido (`orders.forma_cobro`; null =
   * pedido sin forma). Nave elige con ella el punto de venta: crédito en cuotas en el de cuotas.
   */
  forma?: FormaPrecio | null;
  /** Procesadores con redirección: comprador del pedido (sale del pedido congelado, nunca del navegador). */
  comprador?: {
    id: string;
    nombre?: string;
    email?: string;
    telefono?: string;
    tipoDoc?: "DNI" | "CUIT";
    nroDoc?: string;
  };
}

/**
 * Contrato que cumple cada proveedor. Sumar Mobbex o MODO es implementar esto
 * en un archivo nuevo — no tocar el checkout ni la ruta de pedidos.
 */
export interface ProveedorPago {
  readonly id: string;
  /**
   * Cuenta (slug de la sucursal) a la que está LIGADO el proveedor: todas sus llamadas usan las
   * credenciales de esa cuenta y de ninguna otra. Ver `proveedorPago(id, cuenta)`.
   */
  readonly cuenta: string;
  /**
   * ¿Esta cuenta tiene credenciales para cobrar? Sin ellas el proveedor falla con un error explícito
   * antes de llamar al procesador (nunca cobra con otra cuenta por su cuenta).
   */
  configurado(): boolean;
  /**
   * El proveedor exige el BIN de la tarjeta (6 dígitos) en el cobro. La ruta lo valida ANTES de
   * reservar el intento.
   */
  readonly requiereBin?: boolean;
  /**
   * El proveedor manda los datos del pedido a un control de fraude. La ruta de cobro los arma (pedido +
   * sesión) y los pasa en `DatosPago.antifraude`, ANTES de reservar el intento.
   */
  readonly requiereAntifraude?: boolean;
  /**
   * El proveedor aprovecha datos opcionales del cobro con tarjeta (emisor, id de dispositivo y
   * `DatosPago.infoAdicional`) para aprobar más pagos. La ruta los arma sin bloquear: si no se pueden
   * leer, se cobra igual sin ellos.
   */
  readonly aceptaInfoAdicional?: boolean;
  /**
   * Referencia que va a tener el pago, conocida ANTES de crearlo. Si el proveedor la implementa, la
   * ruta la graba en el intento antes de llamarlo: así un timeout (el pago pudo crearse igual) deja un
   * intento que se puede consultar y reconciliar, en vez de una reserva sin referencia que a los
   * 2 minutos se da por abandonada y habilita un segundo cobro.
   */
  referenciaDeIntento?(intentoId: string): string;
  /**
   * URL a la que el proveedor avisa los cambios de estado, armada con el dominio por el que entró el
   * comprador (lleva la cuenta como pista para los logs, nunca como autoridad). Opcional: un proveedor
   * que no notifica por webhook no la implementa.
   */
  urlNotificacion?(origen: string | null | undefined): string | undefined;
  /**
   * ¿La cuenta del proveedor puede cobrar esa forma de precio en esas cuotas? Lo pregunta la ruta de
   * cobro con redirección ANTES de reservar el intento (false = 409, sin llamar al procesador). Nave:
   * el crédito en cuotas solo con el punto de venta de cuotas de la cuenta. Sin el método, todas.
   */
  admiteForma?(forma: FormaPrecio | null | undefined, cuotas: number): boolean;
  crearPago(datos: DatosPago): Promise<EstadoPago>;
  consultarPago(referencia: string): Promise<EstadoPago>;
  /**
   * Cancela un pago que todavía no se resolvió. Lo usa la ruta de cobro antes
   * de permitir un intento nuevo: con dos pagos abiertos a la vez, los dos se
   * pueden aprobar y el comprador paga dos veces. Devuelve el estado final.
   */
  cancelarPago(referencia: string): Promise<EstadoPago>;
  /**
   * Valida la firma del webhook con el secreto de ESTA cuenta y devuelve la referencia a consultar.
   * Nunca devuelve el estado: el payload no es fuente de verdad, solo dice qué ID mirar. No loguea el
   * rechazo (se prueban todas las cuentas: lo loguea una vez `procesarWebhook`). OPCIONAL: un proveedor
   * que no avisa por webhook (se concilia por cron) no la implementa y su ruta de webhook responde 404.
   */
  verificarWebhook?(
    req: Request,
    cuerpo: string,
  ): Promise<{ valido: boolean; referencia?: string; intentoId?: string }>;
}

/**
 * El proveedor respondió con un error HTTP. Lleva el status para que quien
 * llama distinga "ese pago no existe" (404: no tiene sentido reintentar) de
 * "no pude ahora" (5xx, red: sí).
 */
export class ErrorProveedor extends Error {
  constructor(
    message: string,
    readonly status: number,
    /**
     * Diagnóstico del procesador YA SANEADO (`sanearDetalleProveedor`: lista blanca, sin PII, <= 500), para
     * guardarlo en `pago_intentos.error_proveedor`. null = el cuerpo no traía nada útil. Nunca va al comprador.
     */
    readonly detalle: string | null = null,
  ) {
    super(message);
    this.name = "ErrorProveedor";
  }
}

/**
 * El procesador rechazó las credenciales de la cuenta (HTTP 401/403 al crear el pago): el request no se
 * procesó, no hay pago. Es lo ÚNICO que habilita cobrar con otra cuenta: nunca un pago rechazado, un
 * 402, un 400/422, un 5xx, un timeout ni un error de red (ahí el pago pudo crearse o el problema no es de
 * la cuenta).
 */
export function esCredencialRechazada(err: unknown): err is ErrorProveedor {
  return err instanceof ErrorProveedor && (err.status === 401 || err.status === 403);
}

