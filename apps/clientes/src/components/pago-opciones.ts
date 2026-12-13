/**
 * Qué formas de pago muestran los formularios de cobro en línea según el admin (migración 0073 del
 * CRM). Puro, para poder probarlo sin montar el SDK de cada procesador. El servidor igual rechaza una
 * forma deshabilitada (`rechazoPorOpcionDeCobro`).
 */
import { tipoDeForma, type FormaPrecio, type OpcionCobro } from "@/lib/pagos/opciones-cobro";

/**
 * Opciones de Mercado Pago, en el orden en que se muestran. `credito_1pago` (change `credito-un-pago`)
 * solo existe con el crédito en 1 pago separado del crédito en cuotas (split); entonces `credito` es el
 * crédito en cuotas.
 */
export type OpcionMercadoPago = "credito" | "credito_1pago" | "debito" | "cuenta";

const FORMA_DE_OPCION_MP: Readonly<Record<OpcionMercadoPago, FormaPrecio>> = {
  credito: "credito",
  credito_1pago: "credito_1pago",
  debito: "debito",
  cuenta: "cuenta_mp",
};

/** La forma de pago (la de las listas de precios) que corresponde a una opción de Mercado Pago. */
export function formaDeOpcionMercadoPago(opcion: OpcionMercadoPago): FormaPrecio {
  return FORMA_DE_OPCION_MP[opcion];
}

/** La opción de Mercado Pago de una forma de pago, si está entre las habilitadas; si no, `null`. */
export function opcionDeFormaMercadoPago(
  forma: FormaPrecio | null | undefined,
  habilitadas: readonly OpcionMercadoPago[],
): OpcionMercadoPago | null {
  return habilitadas.find((o) => FORMA_DE_OPCION_MP[o] === forma) ?? null;
}

/**
 * Las opciones de Mercado Pago habilitadas, en su orden. Sin dato, todas las de tarjeta y cuenta. El
 * crédito en 1 pago, solo con `split` (y con crédito habilitado).
 */
export function opcionesMercadoPagoHabilitadas(
  opcionesCobro: readonly OpcionCobro[] | undefined,
  split = false,
): OpcionMercadoPago[] {
  return (Object.keys(FORMA_DE_OPCION_MP) as OpcionMercadoPago[]).filter(
    (o) =>
      (o !== "credito_1pago" || split) &&
      (opcionesCobro === undefined || opcionesCobro.includes(tipoDeForma(FORMA_DE_OPCION_MP[o]))),
  );
}

/** Tipo de tarjeta con el que se arma el formulario (Brick) de una opción de tarjeta. */
export function tipoTarjetaDeOpcion(opcion: OpcionMercadoPago): "credito" | "debito" {
  return opcion === "debito" ? "debito" : "credito";
}

/** Modalidades de tarjeta de Payway habilitadas (Payway ignora la cuenta de Mercado Pago). Sin dato, las dos. */
export function modalidadesPaywayHabilitadas(opcionesCobro: readonly OpcionCobro[] | undefined): ("credito" | "debito")[] {
  return (["credito", "debito"] as const).filter((m) => opcionesCobro === undefined || opcionesCobro.includes(m));
}
