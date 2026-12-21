// Formateo y etiquetas de los pedidos del Shop para la lista y el detalle del CRM.
//
// Módulo PURO (sin React, sin fetch): lo usan componentes cliente que se renderizan primero en
// el servidor, así que TODO lo que dependa de la zona horaria sale de `fmtFechaPedido`, que fija
// `timeZone: "America/Argentina/Buenos_Aires"`. Un `toLocale*` sin zona da una hora en el
// server (UTC) y otra en el navegador (-03) y React lo marca como hydration mismatch.

import type { BadgeTone } from "@myd-org/ui"
import type { EventoHistorialDto, PagoRevision } from "@/lib/pedidos-repo"
import { ESTADO_PEDIDO_LABEL, esEstadoPedido, type EstadoPedido } from "@/lib/pedidos-transiciones"
import { textoMedioCobrado, type FormaElegida, type PagoEnLineaDto } from "@/lib/pago-en-linea"
import type { IntentoPedidoDto } from "@/lib/pagos-intentos-repo"
import { fmtMonto } from "../comprobantes/format"

/** 123456.7 → "$ 123.456,70". Reusa el formateador de moneda del admin (comprobantes). */
export function fmtMoneda(valor: number): string {
  if (!Number.isFinite(valor)) return "—"
  return fmtMonto(String(valor))
}

// No se reusa `fmtFechaHora` de comprobantes: con `hour: "2-digit"` a secas, es-AR sale en 12 h
// ("11:30 p. m.") y el espacio de "p. m." es U+202F o U+0020 según la versión de ICU, o sea
// que Node y el navegador pueden no coincidir (el hydration mismatch que ya sufrió el inbox).
// Acá: reloj de 24 h y el texto se arma a mano desde las partes, sin separadores de Intl.
const FECHA_HORA = new Intl.DateTimeFormat("es-AR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "America/Argentina/Buenos_Aires",
})

/** ISO → "21/09/2026, 23:30" hora Argentina. `null`/inválido → "—". */
export function fmtFechaPedido(iso: string | null): string {
  if (!iso) return "—"
  const fecha = new Date(iso)
  if (Number.isNaN(fecha.getTime())) return "—"
  const parte: Partial<Record<Intl.DateTimeFormatPartTypes, string>> = {}
  for (const { type, value } of FECHA_HORA.formatToParts(fecha)) parte[type] = value
  return `${parte.day}/${parte.month}/${parte.year}, ${parte.hour}:${parte.minute}`
}

const MIN = 60_000
const HORA = 60 * MIN
const DIA = 24 * HORA

/**
 * "hace 5 min" / "hace 3 h" / "hace 2 d", para la lista y las tarjetas del tablero. `ahora` se
 * recibe como parámetro (default `Date.now()`) para que el resultado sea determinístico en los
 * tests; en pantalla nunca hace falta pasarlo. `iso` inválido o futuro → "—" (no se resta un
 * pedido "creado en el futuro" por relojes desincronizados).
 */
export function fmtFechaRelativa(iso: string | null, ahora: number = Date.now()): string {
  if (!iso) return "—"
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return "—"
  const diff = ahora - t
  if (diff < 0) return "—"
  if (diff < HORA) return `hace ${Math.max(0, Math.round(diff / MIN))} min`
  if (diff < DIA) return `hace ${Math.round(diff / HORA)} h`
  return `hace ${Math.round(diff / DIA)} d`
}

/** Fecha sin hora de Alegra ("2026-09-20") → "20/09/2026". Sin Date: no hay zona que corra el día. */
export function fmtFechaDia(ymd: string | null): string {
  const m = ymd?.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "—"
}

const CANTIDAD = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 3 })

/** Cantidad de un ítem (`numeric(14,3)`): 3 → "3", 1.5 → "1,5". */
export function fmtCantidad(qty: number): string {
  if (!Number.isFinite(qty)) return "—"
  return CANTIDAD.format(qty)
}

const TONO_ESTADO: Record<EstadoPedido, BadgeTone> = {
  pendiente: "warning",
  confirmado: "info",
  preparacion: "info",
  en_camino: "info",
  entregado: "success",
  cancelado: "danger",
}

export function tonoEstado(estado: EstadoPedido): BadgeTone {
  return TONO_ESTADO[estado]
}

/** Etiqueta de un mapa conocido; un valor que el CRM no conoce se muestra crudo (no se esconde). */
function etiqueta(mapa: Record<string, string>, valor: string): string {
  return Object.hasOwn(mapa, valor) ? mapa[valor] : valor
}

const ENTREGA_LABEL: Record<string, string> = {
  retiro: "Retiro",
  envio: "Envío",
}

export function entregaLabel(tipo: string): string {
  return etiqueta(ENTREGA_LABEL, tipo)
}

// Mismas etiquetas que ve el cliente en el Shop (`PAGO_LABEL` de apps/clientes). Se duplican
// porque las dos apps no comparten código.
const PAGO_METODO_LABEL: Record<string, string> = {
  a_coordinar: "A coordinar con un asesor",
  transferencia: "Transferencia bancaria",
  efectivo: "Efectivo en el local",
  cuenta_corriente: "Cuenta corriente",
  mercadopago: "Tarjeta o Mercado Pago",
  payway: "Tarjeta (Payway)",
  nave: "Nave",
}

export function pagoMetodoLabel(metodo: string): string {
  return etiqueta(PAGO_METODO_LABEL, metodo)
}

const PAGO_ESTADO_LABEL: Record<string, string> = {
  pendiente: "Pago pendiente",
  pagado: "Pagado",
  fallido: "Pago rechazado",
}

export function pagoEstadoLabel(estado: string): string {
  return etiqueta(PAGO_ESTADO_LABEL, estado)
}

const CONDICION_IVA_LABEL: Record<string, string> = {
  consumidor_final: "Consumidor final",
  monotributo: "Monotributo",
  responsable_inscripto: "Responsable inscripto",
  exento: "Exento",
}

export function condicionIvaLabel(condicion: string | null): string {
  if (!condicion) return "—"
  return etiqueta(CONDICION_IVA_LABEL, condicion)
}

/**
 * "por Ana Pérez el 21/09/2026, 23:30". Sin nombre (p. ej. un cambio viejo sin actor) queda
 * "el …"; sin fecha el pedido nunca cambió de estado y no hay nada que mostrar.
 */
export function textoUltimoCambio(nombre: string | null, iso: string | null): string | null {
  if (!iso) return null
  const fecha = fmtFechaPedido(iso)
  const quien = nombre?.trim()
  return quien ? `por ${quien} el ${fecha}` : `el ${fecha}`
}

/** Etiqueta y explicación del pago a revisar. Mismo texto en el listado y en el detalle. */
export const PAGO_REVISION_INFO: Record<PagoRevision, { label: string; detalle: string }> = {
  cobro_duplicado: {
    label: "Cobro duplicado",
    detalle: "Este pedido se cobró más de una vez. Revise los pagos en el procesador de cobro y devuelva el excedente.",
  },
  pagado_cancelado: {
    label: "Pagado y cancelado",
    detalle: "Se aprobó un pago de este pedido cancelado. Devuelva el pago en el procesador de cobro o reactive el pedido.",
  },
  cuotas_distintas: {
    label: "Cuotas distintas",
    detalle:
      "El pago se hizo con una cantidad de cuotas, un plan o un banco distinto del que eligió el cliente. Revise el pago en el procesador de cobro antes de facturar.",
  },
  monto_distinto: {
    label: "Monto distinto",
    detalle:
      "El monto cobrado no coincide con el total del pedido. Revise el pago en el procesador de cobro antes de facturar.",
  },
  forma_distinta: {
    label: "Forma de pago distinta",
    detalle:
      "El cliente pagó con una forma distinta a la elegida, o con otra cantidad de cuotas que la elegida, y el precio no corresponde. El pedido quedó pendiente. Revise el pago en el procesador de cobro y devuélvalo o ajuste el pedido antes de facturar.",
  },
  sin_stock: {
    label: "Pagado sin stock",
    detalle:
      "Se aprobó el pago de un pedido que ya no tenía el stock reservado y no alcanza. Revise el stock: confirme el pedido si puede cumplirlo o devuelva el pago en el procesador de cobro.",
  },
}

const FORMA_ELEGIDA_LABEL: Record<FormaElegida, string> = {
  credito: "Tarjeta de crédito",
  credito_1pago: "Tarjeta de crédito en 1 pago",
  debito: "Tarjeta de débito",
  cuenta_mp: "Cuenta de Mercado Pago",
}

/** Rótulo de la forma elegida: `credito` cobrado en 2 o más cuotas es el crédito en cuotas (0118). */
function rotuloFormaElegida(forma: FormaElegida, cuotas: number | null): string {
  if (forma === "credito" && cuotas != null && cuotas >= 2) return "Tarjeta de crédito en cuotas"
  return FORMA_ELEGIDA_LABEL[forma]
}

/** Título por motivo de revisión (`motivo_revision` del Shop, 0010). */
const TITULO_REVISION: Record<string, string> = {
  documento_incompatible: "Documento incompatible con la condición de IVA",
  condicion_iva_desconocida: "Condición de IVA no reconocida",
  facturacion_en_pedido: "Datos de facturación sólo en el pedido",
  otra_lista_precios: "Cliente con otra lista de precios",
}
const TITULO_REVISION_GENERICO = "Revise el cliente antes de facturar"

/** Título del aviso (y tooltip del badge "Revisar"). NULL o desconocido ⇒ el genérico. */
export function tituloRevision(motivo: string | null): string {
  return motivo && Object.hasOwn(TITULO_REVISION, motivo) ? TITULO_REVISION[motivo] : TITULO_REVISION_GENERICO
}

/** Lo que el aviso de revisión necesita del pedido. */
export interface DatosRevision {
  motivo: string | null
  condicionIva: string | null
  tipoDoc: string | null
  nroDoc: string | null
  /** Lista de precios del contacto de Alegra (sólo `otra_lista_precios`). */
  listaPrecios: string | null
  /** Sucursal donde está registrado ese contacto (sólo con más de una cuenta de Alegra). */
  sucursalContacto?: string | null
}

/**
 * Título y texto del aviso de un pedido que requiere revisión, según el motivo que guardó el
 * Shop (`motivo_revision`, 0010). Un motivo NULL (pedido anterior a la 0010) o desconocido
 * muestra el texto genérico de siempre.
 */
export function revisionInfo(d: DatosRevision): { titulo: string; detalle: string } {
  const documento = [d.tipoDoc, d.nroDoc].filter(Boolean).join(" ")
  const titulo = tituloRevision(d.motivo)
  switch (d.motivo) {
    case "documento_incompatible":
      return {
        titulo,
        detalle:
          `La condición de IVA ${d.condicionIva ? condicionIvaLabel(d.condicionIva) : "del contacto"} requiere CUIT ` +
          `y el contacto tiene ${documento || "un documento que no es CUIT"} en Alegra. ` +
          "Corrija el documento en Alegra antes de facturar.",
      }
    case "condicion_iva_desconocida":
      return {
        titulo,
        detalle:
          "La condición de IVA del contacto en Alegra no es una de las que maneja la tienda. " +
          "Revísela antes de facturar.",
      }
    case "facturacion_en_pedido":
      return {
        titulo,
        detalle:
          "Los datos de facturación que cargó el comprador no llegaron a Alegra (se guardaron sólo " +
          "en el pedido). Cárguelos en el contacto antes de facturar.",
      }
    case "otra_lista_precios":
      return {
        titulo,
        detalle:
          `El documento ${documento || "de facturación"} ya está registrado en Alegra ` +
          `${d.sucursalContacto ? `(sucursal ${d.sucursalContacto}) ` : ""}` +
          `${d.listaPrecios ? `con la lista de precios ${d.listaPrecios}` : "con otra lista de precios"}, ` +
          "pero el comprador compró a la lista general. Facture a ese contacto existente en lugar " +
          "de crear uno nuevo, y verifique si corresponde aplicarle su lista.",
      }
    default:
      return {
        titulo,
        detalle:
          `El documento ${documento || "de facturación"} ya está registrado en Alegra, pero el ` +
          "comprador no vinculó su cuenta y compró a precio de lista. Facture a ese contacto " +
          "existente en lugar de crear uno nuevo, y verifique si corresponde aplicarle su lista " +
          "de precios.",
      }
  }
}

// ───────────────────────────────── Historial (shop.order_eventos) ─────────────────────────────

function actorTexto(actorNombre: string | null): string {
  return actorNombre?.trim() ? actorNombre.trim() : "el cliente"
}

function detalleString(detalle: Record<string, unknown>, clave: string): string | null {
  const v = detalle[clave]
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null
}

/**
 * Texto legible de un evento del historial, por `tipo` (`EventoHistorialDto`, contrato de
 * `admin-pedidos-rediseno/datos`). Un `detalle` con datos faltantes o de forma inesperada no
 * revienta: cae a un texto genérico para ese tipo, nunca deja la fila en blanco.
 */
export function textoEvento(evento: EventoHistorialDto): string {
  const { tipo, detalle, actorNombre } = evento
  switch (tipo) {
    case "creado":
      return "Pedido realizado en la tienda"
    case "estado": {
      const hacia = detalleString(detalle, "hacia")
      const etiqueta = hacia && esEstadoPedido(hacia) ? ESTADO_PEDIDO_LABEL[hacia] : hacia
      return `Estado: ${etiqueta ?? "cambió"}, por ${actorTexto(actorNombre)}`
    }
    case "cancelado": {
      const motivo = detalleString(detalle, "motivo")
      return motivo ? `Pedido cancelado: ${motivo}` : `Pedido cancelado por ${actorTexto(actorNombre)}`
    }
    case "pago": {
      const estado = detalleString(detalle, "estado")
      const etiqueta = estado ? pagoEstadoLabel(estado) : null
      const monto = detalleString(detalle, "monto")
      const referencia = detalleString(detalle, "referencia")
      const montoNum = monto === null ? NaN : Number(monto)
      const datos = Number.isFinite(montoNum)
        ? ` (${[fmtMoneda(montoNum), referencia ? `ref. ${referencia}` : null].filter(Boolean).join(", ")})`
        : ""
      return `Pago: ${etiqueta ?? "actualizado"}${datos}, por ${actorTexto(actorNombre)}`
    }
    case "factura_vinculada": {
      const numero = detalleString(detalle, "numero")
      return `Factura ${numero ?? ""} vinculada por ${actorTexto(actorNombre)}`.replace("  ", " ")
    }
    case "factura_desvinculada": {
      const numero = detalleString(detalle, "numero")
      return `Factura ${numero ?? ""} desvinculada por ${actorTexto(actorNombre)}`.replace("  ", " ")
    }
    case "factura_emitida": {
      const numero = detalleString(detalle, "numero")
      return `Factura ${numero ?? ""} emitida por ${actorTexto(actorNombre)}`.replace("  ", " ")
    }
    case "remito_emitido": {
      const numero = detalleString(detalle, "numero")
      return `Remito ${numero ?? ""} emitido por ${actorTexto(actorNombre)}`.replace("  ", " ")
    }
    case "remito_vinculado": {
      const numero = detalleString(detalle, "numero")
      return `Remito ${numero ?? ""} vinculado por ${actorTexto(actorNombre)}`.replace("  ", " ")
    }
    case "remito_desvinculado": {
      const numero = detalleString(detalle, "numero")
      return `Remito ${numero ?? ""} desvinculado por ${actorTexto(actorNombre)}`.replace("  ", " ")
    }
    default:
      return "Movimiento del pedido"
  }
}

export const PROCESADOR: Readonly<Record<string, string>> = { mercadopago: "Mercado Pago", payway: "Payway", nave: "Nave" }

/**
 * "1 pago", "3 cuotas", "3 cuotas sin interés" o "6 cuotas con interés": el interés sólo se dice si
 * el procesador lo informa (Nave, en `pago_info.conInteres`, o la intención congelada del intento).
 */
export function textoPlanCuotas(cuotas: number, conInteres: boolean | null): string {
  if (cuotas === 1) return "1 pago"
  const interes = conInteres === true ? " con interés" : conInteres === false ? " sin interés" : ""
  return `${cuotas} cuotas${interes}`
}

/**
 * Pedido marcado `cuotas_distintas`: lo que eligió el cliente (la intención congelada del intento
 * aprobado más nuevo) frente al plan con el que se cobró, para que el operador decida. null si no
 * hay cobro en línea o el intento no guardó la elección (pedidos anteriores).
 */
export function eleccionFrenteAlCobro(
  pago: PagoEnLineaDto | null,
  intentos: readonly Pick<IntentoPedidoDto, "clase" | "cuotasSolicitadas" | "conInteresSolicitado">[],
): { eligio: string; cobrado: string } | null {
  if (!pago) return null
  // `intentos` viene del más nuevo al más viejo (`intentosDelPedido`).
  const intento = intentos.find((i) => i.clase === "aprobado" && i.cuotasSolicitadas != null && i.cuotasSolicitadas >= 1)
  if (!intento || intento.cuotasSolicitadas == null) return null
  const plan = pago.cuotas != null && pago.cuotas >= 1 ? textoPlanCuotas(pago.cuotas, pago.info.conInteres) : "sin dato de cuotas"
  return {
    eligio: textoPlanCuotas(intento.cuotasSolicitadas, intento.conInteresSolicitado),
    cobrado: pago.info.emisor ? `${plan} · ${pago.info.emisor}` : plan,
  }
}

/**
 * Datos del cobro en línea para la tarjeta "Pago" del detalle: con qué pagó, cuotas, total con
 * interés (sólo si difiere del total del pedido), neto que recibe la tienda y lo que descontó el
 * procesador (sólo Mercado Pago lo informa), fecha y los números para buscarlo en el proveedor.
 * Sólo los que hay: un pago anterior a `pago_info` muestra medio, cuotas y número de operación.
 */
export function datosCobroEnLinea(
  p: PagoEnLineaDto,
  totalPedido: number,
  /** `slug -> nombre` de las sucursales, para mostrar la cuenta de cobro; sin nombre se ve el slug. */
  nombresSucursal: Record<string, string> = {},
): { label: string; valor: string }[] {
  const datos: { label: string; valor: string }[] = []
  const medio = textoMedioCobrado(p)
  if (medio) datos.push({ label: "Pagó con", valor: medio })
  if (p.formaElegida) datos.push({ label: "Forma de pago elegida", valor: rotuloFormaElegida(p.formaElegida, p.cuotas) })
  if (p.cuenta) datos.push({ label: "Cuenta de cobro", valor: nombresSucursal[p.cuenta.slug] ?? p.cuenta.slug })
  if (p.cuotas != null && p.cuotas >= 1) {
    const plan = textoPlanCuotas(p.cuotas, p.info.conInteres)
    datos.push({ label: "Cuotas", valor: p.info.promo ? `${plan} (promo ${p.info.promo})` : plan })
  }
  if (p.totalPagado != null && Math.abs(p.totalPagado - totalPedido) > 0.01) {
    datos.push({ label: "Total pagado por el cliente", valor: fmtMoneda(p.totalPagado) })
  }
  if (p.info.netoRecibido != null) {
    datos.push({ label: "Recibe neto", valor: fmtMoneda(p.info.netoRecibido) })
    if (p.info.costoProcesador != null) {
      const procesador = Object.hasOwn(PROCESADOR, p.proveedor) ? PROCESADOR[p.proveedor] : "el procesador"
      datos.push({ label: `Comisión y costos de ${procesador}`, valor: fmtMoneda(p.info.costoProcesador) })
    }
  }
  if (p.info.aprobadoEn) datos.push({ label: "Fecha del pago", valor: fmtFechaPedido(p.info.aprobadoEn) })
  if (p.proveedor === "mercadopago" && p.referencia) {
    datos.push({ label: "N° de operación de Mercado Pago", valor: p.referencia })
  }
  if (p.info.cupon) datos.push({ label: "Cupón", valor: p.info.cupon })
  if (p.info.autorizacion) datos.push({ label: "Código de autorización", valor: p.info.autorizacion })
  return datos
}
