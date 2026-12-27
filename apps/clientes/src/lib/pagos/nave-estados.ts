/**
 * Traducción de Nave (Galicia / Naranja X) a nuestro vocabulario de pagos. Módulo PURO: sin red, sin
 * base, sin secretos leídos del entorno (la clave de `firmaIntento` la pasa quien llama).
 *
 * Nave cobra por INTENCIÓN (`payment_request`): el comprador va al checkout de Nave y puede intentar
 * varias veces dentro de la misma intención (un rechazo y después un aprobado). La referencia de
 * nuestro intento es el id de la intención; el estado sale de sus pagos (`payment_attempts.payments`),
 * no del aviso. Tablas en el design-2 de `cobro-nave`.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import type { PagoEstado } from "@/data/orders";
import type { EstadoPago, InfoPago, MotivoRechazo, TipoMedioPago } from "./tipos";
import { MARCAS_TARJETA, nombreDeMarca } from "./marcas";

/** Pago de Nave (`GET` del pago). Todo opcional: se lee con tolerancia. */
export interface PagoNave {
  id?: string;
  payment_code?: string;
  status?: { name?: string; date?: string } | null;
  amount?: { currency?: string; value?: string | number } | null;
  external_payment_id?: string;
  payment_method?: {
    card_brand?: string;
    card_type?: string;
    issuer?: string;
    installment_plan?: { installments?: number | string; promo_id?: string | null; has_interest?: boolean | null } | null;
  } | null;
  lifecycle?: { name?: string; data?: Record<string, unknown> | null }[] | null;
}

/** Intención de pago de Nave (`GET /payment_requests/{id}`). */
export interface IntencionNave {
  id?: string;
  external_payment_id?: string;
  status?: { name?: string } | null;
  /** Hasta cuándo se puede pagar (ISO). */
  expiration_date?: string | null;
  /** No está en la doc de la consulta; si viene, se valida contra la allowlist. */
  checkout_url?: string | null;
  payment_attempts?: { payments?: { payment_id?: string; status?: { name?: string } }[] | null } | null;
}

/**
 * Regla de las cuotas sin interés con Nave (decisión de la usuaria): sólo las tarjetas de crédito del
 * Banco Galicia. La usa el control post-cobro (rebanada R4): comparación por substring sin tildes.
 */
export const REGLA_SIN_INTERES_NAVE = { emisoresSinInteres: ["galicia"] } as const;

const ID_NAVE = /^[A-Za-z0-9_-]{1,64}$/;

/** Id de Nave apto para armar una URL (nunca `/`, `?`, `..`). */
export function idNaveValido(id: unknown): id is string {
  return typeof id === "string" && ID_NAVE.test(id);
}

/** Ids de los pagos de la intención, en orden, sólo los válidos. */
export function idsDePagosDeIntencion(intencion: IntencionNave): string[] {
  const pagos = intencion.payment_attempts?.payments;
  if (!Array.isArray(pagos)) return [];
  return pagos.map((p) => p?.payment_id).filter(idNaveValido);
}

/** Monto para Nave: string con 2 decimales y punto ("100000.00"). */
export function montoNave(total: number): string {
  if (!Number.isFinite(total) || total < 0) throw new Error("Monto inválido.");
  return (Math.round(total * 100) / 100).toFixed(2);
}

/** base64url(HMAC-SHA256(clave, "nave:" + intentoId)): firma la URL de aviso de cada intento. */
export function firmaIntento(clave: string, intentoId: string): string {
  return createHmac("sha256", clave).update(`nave:${intentoId}`).digest("base64url");
}

/** Comparación en tiempo constante de la firma recibida contra la esperada. */
export function firmaIntentoValida(clave: string, intentoId: string, firma: string | null | undefined): boolean {
  if (typeof firma !== "string" || !firma) return false;
  const esperada = Buffer.from(firmaIntento(clave, intentoId));
  const recibida = Buffer.from(firma);
  return esperada.length === recibida.length && timingSafeEqual(esperada, recibida);
}

const APROBADOS = new Set(["APPROVED", "CHARGEBACK_REVIEW", "PARTIALLY_REFUNDED"]);
const REVERSIONES = new Set(["CANCELLED", "REFUNDED", "PURCHASE_REVERSED", "CHARGED_BACK"]);

const nombreEstado = (p: { status?: { name?: string } | null } | null | undefined): string =>
  typeof p?.status?.name === "string" ? p.status.name.trim().toUpperCase() : "";

/** Rango para elegir el pago decisivo: aprobado > reversión > pendiente/desconocido > rechazado. */
function rango(estado: string): number {
  if (APROBADOS.has(estado)) return 4;
  if (REVERSIONES.has(estado)) return 3;
  if (estado === "REJECTED") return 1;
  return 2;
}

/**
 * El pago que decide el estado de la intención. Con rango igual: el primer aprobado (dos aprobados en
 * una intención no deberían existir: se avisa) y, entre los demás, el último.
 */
export function pagoDecisivo(pagos: readonly PagoNave[]): PagoNave | null {
  let elegido: PagoNave | null = null;
  let mejor = 0;
  let aprobados = 0;
  for (const p of pagos) {
    const estado = nombreEstado(p);
    if (estado === "APPROVED") aprobados++;
    const r = rango(estado);
    if (r > mejor || (r === mejor && r < 4)) {
      elegido = p;
      mejor = r;
    }
  }
  if (aprobados > 1) console.error(`[nave] ${aprobados} pagos aprobados en la misma intención: se toma el primero`);
  return elegido;
}

const texto = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);

function numero(v: unknown): number | undefined {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : Number.NaN;
  return Number.isFinite(n) ? n : undefined;
}

const redondear = (n: number) => Math.round(n * 100) / 100;

const TIPOS: Readonly<Record<string, TipoMedioPago>> = { CREDIT: "credito", DEBIT: "debito" };

const ALIAS_MARCA: Readonly<Record<string, string>> = {
  master: "mastercard",
  "american express": "amex",
  americanexpress: "amex",
};

/** Nombre canónico de la marca si se reconoce ("VISA" ⇒ "Visa"); si no, el texto legible de Nave. */
function marcaLegible(crudo: string): string {
  const k = crudo.toLowerCase();
  const id = ALIAS_MARCA[k] ?? k;
  return MARCAS_TARJETA.some((m) => m.id === id) ? nombreDeMarca(id) : crudo;
}

/** Datos del ciclo CLEARING (liquidación): comisión y neto. */
function cargos(pago: PagoNave): Pick<InfoPago, "costoProcesador" | "netoRecibido"> {
  const ciclo = Array.isArray(pago.lifecycle) ? pago.lifecycle.find((c) => c?.name === "CLEARING") : undefined;
  const data = ciclo?.data;
  if (!data || typeof data !== "object") return {};
  const comision = (data.commission ?? null) as Record<string, unknown> | null;
  const costo = numero(comision?.adjusted_commission_amount);
  const neto = numero(data.net_amount);
  return {
    ...(costo != null && costo >= 0 ? { costoProcesador: redondear(costo) } : {}),
    ...(neto != null && neto > 0 ? { netoRecibido: redondear(neto) } : {}),
  };
}

/**
 * Con qué pagó el comprador: tipo (crédito/débito; otro o ausente, sin tipo), marca, emisor, promo,
 * interés, fecha de aprobación y, sólo si Nave ya liquidó (CLEARING), comisión y neto. Nunca el titular
 * ni datos de la tarjeta. `undefined` si no informó nada.
 */
export function infoDePagoNave(pago: PagoNave): InfoPago | undefined {
  const info: InfoPago = {};
  const metodo = pago.payment_method ?? undefined;
  const tipo = texto(metodo?.card_type)?.toUpperCase();
  if (tipo && Object.hasOwn(TIPOS, tipo)) info.tipo = TIPOS[tipo];
  const marca = texto(metodo?.card_brand);
  if (marca) info.marca = marcaLegible(marca);
  const emisor = texto(metodo?.issuer);
  if (emisor) info.emisor = emisor.slice(0, 40);
  const plan = metodo?.installment_plan ?? undefined;
  const promo = texto(plan?.promo_id);
  if (promo) info.promo = promo.slice(0, 40);
  if (typeof plan?.has_interest === "boolean") info.conInteres = plan.has_interest;
  if (nombreEstado(pago) === "APPROVED") {
    const fecha = texto(pago.status?.date);
    if (fecha && !Number.isNaN(Date.parse(fecha))) info.aprobadoEn = new Date(fecha).toISOString();
  }
  Object.assign(info, cargos(pago));
  return Object.keys(info).length > 0 ? info : undefined;
}

/** Cuotas reales: las del plan; sin plan, 1 si hubo tarjeta; sin tarjeta (QR/MODO por cuenta), sin dato. */
function cuotasDe(pago: PagoNave): number | undefined {
  const metodo = pago.payment_method ?? undefined;
  const n = numero(metodo?.installment_plan?.installments);
  if (n != null && Number.isInteger(n) && n >= 1) return n;
  return texto(metodo?.card_type) ? 1 : undefined;
}

function monedaDe(pago: PagoNave): string | undefined {
  const m = texto(pago.amount?.currency)?.toUpperCase();
  if (!m) return undefined;
  return m === "032" ? "ARS" : m;
}

/** Estado de UN pago de Nave (tabla «Pago Nave»). `referencia` = la de nuestro intento (id de la intención). */
export function estadoDePagoNave(pago: PagoNave, referencia: string): EstadoPago {
  const status = nombreEstado(pago);
  let estado: PagoEstado = "pendiente";
  let motivo: MotivoRechazo | undefined;
  let reversion: boolean | undefined;
  if (APROBADOS.has(status)) {
    estado = "pagado";
  } else if (REVERSIONES.has(status)) {
    estado = "fallido";
    reversion = true;
  } else if (status === "REJECTED") {
    estado = "fallido";
    motivo = "no_aprobado";
  } else if (status !== "PENDING") {
    console.warn(`[nave] estado de pago desconocido: ${status || "(vacío)"}; queda pendiente`);
  }
  const total = numero(pago.amount?.value);
  const cuotas = cuotasDe(pago);
  const moneda = monedaDe(pago);
  const info = infoDePagoNave(pago);
  return {
    estado,
    referencia,
    detalle: `nave:${status || "SIN_ESTADO"}`,
    ...(motivo ? { motivo } : {}),
    ...(reversion ? { reversion } : {}),
    ...(cuotas != null ? { cuotasPagadas: cuotas } : {}),
    ...(total != null && total >= 0 ? { totalPagado: redondear(total) } : {}),
    ...(moneda ? { moneda } : {}),
    ...(info ? { info } : {}),
  };
}

/** Vencimiento de la intención en ms, o null si Nave no lo informa o es ilegible. */
export function venceIntencion(intencion: IntencionNave): number | null {
  const ms = Date.parse(texto(intencion.expiration_date) ?? "");
  return Number.isNaN(ms) ? null : ms;
}

/**
 * Estado de la intención con sus pagos ya leídos (tabla «Intención»). Un pago aprobado o una reversión
 * deciden siempre; si no, manda el estado de la intención: abierta ⇒ pendiente aunque haya rechazos (el
 * comprador puede reintentar en Nave); vencida o deshabilitada sin intentos ⇒ fallido sin intento del
 * comprador; bloqueada ⇒ riesgo.
 *
 * `FAILURE_PROCESSED` («pago rechazado») NO es final hasta que vence: Nave deja probar otro medio en la
 * misma intención (visto en el sandbox el 2026-12-27: rechazo y, minutos después, aprobado).
 *
 * Intención vencida: motivo `desconocido` (no hay un motivo propio a propósito; su texto ya dice que no
 * se cobró nada y que se puede reintentar).
 */
export function estadoDeIntencionNave(
  intencion: IntencionNave,
  pagos: readonly PagoNave[],
  referencia: string,
  ahora = Date.now(),
): EstadoPago {
  const status = nombreEstado(intencion);
  const detalle = `nave:${status || "SIN_ESTADO"}`;
  const decisivo = pagoDecisivo(pagos);
  const estadoPago = decisivo ? estadoDePagoNave(decisivo, referencia) : null;
  if (decisivo && rango(nombreEstado(decisivo)) >= 3) return estadoPago!;

  // Pendiente con los datos del pago (sin su motivo de rechazo).
  const pendienteCon = (e: EstadoPago, d = e.detalle): EstadoPago => {
    const { motivo: _m, ...resto } = e;
    void _m;
    return { ...resto, estado: "pendiente", detalle: d };
  };

  const fallido = (motivo: MotivoRechazo, extra: Partial<EstadoPago> = {}): EstadoPago => ({
    estado: "fallido",
    referencia,
    detalle,
    motivo,
    ...extra,
  });

  // El último intento se rechazó y no hay otro en curso: el comprador puede volver a pagar esta intención.
  const rechazado = estadoPago?.estado === "fallido" ? { rechazoReintentable: true } : {};

  switch (status) {
    case "PENDING":
    case "PROCESSED":
      if (!estadoPago) {
        return { estado: "pendiente", referencia, detalle, ...(status === "PENDING" ? { sinIntentoDelComprador: true } : {}) };
      }
      return { ...pendienteCon(estadoPago, `${detalle}/${estadoPago.detalle}`), ...rechazado };
    case "SUCCESS_PROCESSED":
      // Sin un pago aprobado legible no se inventa un pagado: lo resuelve la próxima consulta.
      return estadoPago ? pendienteCon(estadoPago) : { estado: "pendiente", referencia, detalle };
    case "FAILURE_PROCESSED":
      if ((venceIntencion(intencion) ?? Infinity) <= ahora) return fallido(estadoPago?.motivo ?? "no_aprobado");
      if (!estadoPago) return { estado: "pendiente", referencia, detalle, rechazoReintentable: true };
      return { ...pendienteCon(estadoPago, `${detalle}/${estadoPago.detalle}`), ...rechazado };
    case "EXPIRED":
    case "DISABLED":
      if (!estadoPago) return fallido("desconocido", { sinIntentoDelComprador: true });
      // Un pago pendiente todavía puede aprobarse: no se da por perdido.
      return estadoPago;
    case "BLOCKED":
      return fallido("riesgo");
    default:
      console.warn(`[nave] estado de intención desconocido: ${status || "(vacío)"}; queda pendiente`);
      return estadoPago ? pendienteCon(estadoPago) : { estado: "pendiente", referencia, detalle };
  }
}
