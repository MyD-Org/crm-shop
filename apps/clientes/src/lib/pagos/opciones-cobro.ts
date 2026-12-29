/**
 * Opciones de cobro de un medio con cobro en línea (migración 0073 del CRM, change
 * `cuotas-en-el-formulario`, rebanada 1): qué formas de pago ofrece el checkout. Módulo PURO: lo
 * comparten el checkout (qué pestañas o modalidades mostrar) y el cobro del servidor (qué aceptar).
 *
 * Mercado Pago cobra las tres; Payway, crédito y débito (una `cuenta_mp` guardada en Payway se
 * ignora). Un conjunto vacío explícito NO es "todas": deja al medio sin cobro en línea.
 */
import { esDebito } from "./payway-estados";

export const OPCIONES_COBRO = ["credito", "debito", "cuenta_mp"] as const;
export type OpcionCobro = (typeof OPCIONES_COBRO)[number];

/**
 * Forma de PRECIO (change `credito-un-pago`): la opción de cobro más `credito_1pago`, el crédito en 1 pago
 * con lista propia (Mercado Pago y Nave). `credito` pasa a ser "crédito en cuotas" y sigue siendo la base
 * del medio. Lo que resuelve listas y lo que se congela en `orders.forma_cobro` usa `FormaPrecio`; lo que
 * compara el TIPO de tarjeta (cobro, cupones, red post-cobro) usa `tipoDeForma`.
 */
export const FORMAS_PRECIO = ["credito", "credito_1pago", "debito", "cuenta_mp"] as const;
export type FormaPrecio = (typeof FORMAS_PRECIO)[number];

/** Tipo de tarjeta (opción de cobro) de una forma de precio: crédito en 1 pago es crédito. */
export function tipoDeForma(f: FormaPrecio): OpcionCobro {
  return f === "credito_1pago" ? "credito" : f;
}

/** Lectura tolerante de una forma de precio (columna `orders.forma_cobro`, body de las rutas). */
export function leerFormaPrecio(v: unknown): FormaPrecio | null {
  return typeof v === "string" && (FORMAS_PRECIO as readonly string[]).includes(v) ? (v as FormaPrecio) : null;
}

/** Opciones que cada procesador sabe cobrar (id del registro de `pagos/index.ts`). */
const OPCIONES_DEL_PROCESADOR: Readonly<Record<string, readonly OpcionCobro[]>> = {
  mercadopago: ["credito", "debito", "cuenta_mp"],
  payway: ["credito", "debito"],
  // Cards por forma como Mercado Pago (débito, crédito en 1 pago y en cuotas); cada una cobra en el punto
  // de venta de Nave que corresponde (`nave.ts`). QR y MODO se pagan desde cualquiera.
  nave: ["credito", "debito"],
};

/** Opciones que sabe cobrar el procesador; uno desconocido, las tres. */
export function opcionesDelProcesador(procesadorId: string): readonly OpcionCobro[] {
  return OPCIONES_DEL_PROCESADOR[procesadorId] ?? OPCIONES_COBRO;
}

/**
 * Lectura tolerante de la columna: un array se filtra a las opciones conocidas (orden canónico);
 * cualquier otra cosa da `null` (= sin dato: rigen las del procesador).
 */
export function leerOpcionesCobro(v: unknown): OpcionCobro[] | null {
  if (!Array.isArray(v)) return null;
  return OPCIONES_COBRO.filter((o) => v.includes(o));
}

/**
 * De las opciones del medio, las que su procesador puede cobrar. Sin dato (`undefined`, columna
 * ausente) = todas las del procesador; `[]` = ninguna.
 */
export function opcionesAplicables(
  procesadorId: string,
  opcionesCobro: readonly OpcionCobro[] | undefined,
): OpcionCobro[] {
  const delProcesador = opcionesDelProcesador(procesadorId);
  return opcionesCobro === undefined ? [...delProcesador] : delProcesador.filter((o) => opcionesCobro.includes(o));
}

/**
 * Qué opción usa un cobro, con lo que manda el navegador. Mercado Pago: `cuenta_mp` por el medio;
 * si viene el tipo que identificó el formulario (`tipoTarjeta`), manda ese: `debit_card` y
 * `prepaid_card` son débito (la tarjeta de Mercado Pago y las de billeteras son prepagas con id
 * `master`/`visa`), `credit_card` es crédito. Sin tipo, débito por el id del método (`deb*`,
 * `maestro`); lo demás, incluso un id desconocido o ausente,
 * cuenta como crédito (si crédito está deshabilitado se rechaza: falla cerrado). Payway: por la
 * tabla de ids de débito.
 */
export function opcionDelCobro(datos: {
  procesadorId: string;
  medio: "tarjeta" | "cuenta_mp";
  metodoPagoId?: string;
  tipoTarjeta?: string;
}): OpcionCobro {
  const id = (datos.metodoPagoId ?? "").trim().toLowerCase();
  if (datos.procesadorId === "payway") {
    const n = Number(id);
    return id !== "" && Number.isInteger(n) && esDebito(n) ? "debito" : "credito";
  }
  if (datos.medio === "cuenta_mp") return "cuenta_mp";
  const tipo = (datos.tipoTarjeta ?? "").trim().toLowerCase();
  if (tipo === "debit_card" || tipo === "prepaid_card") return "debito";
  if (tipo === "credit_card") return "credito";
  return id.startsWith("deb") || id === "maestro" ? "debito" : "credito";
}

/**
 * Lectura tolerante de la forma congelada que llega de una respuesta del servidor (`/medio`, el pedido
 * retomado): la forma de PRECIO conocida (incluye `credito_1pago`) o `null`.
 */
export function leerFormaCobro(v: unknown): FormaPrecio | null {
  return leerFormaPrecio(v);
}

/** ¿El medio acepta esa opción? */
export function opcionHabilitada(
  procesadorId: string,
  opcionesCobro: readonly OpcionCobro[] | undefined,
  opcion: OpcionCobro,
): boolean {
  return opcionesAplicables(procesadorId, opcionesCobro).includes(opcion);
}
