/**
 * Precios por forma de pago del modal "Ver medios de pago". Lógica PURA, sin base ni flags.
 *
 * Sale de `preciosFormaModal` (`armarPreciosMedios`, independiente de "Mostrar en ficha"), que solo trae una
 * línea por forma cuando los precios de las formas difieren. Una forma sin línea vale lo mismo que el
 * precio contado. Con más de un procesador con débito, se toma el menor precio de cada forma.
 */
import type { PrecioMedio } from "@/data/products";

export interface PreciosFormaModal {
  debito: number;
  /** Crédito: con `credito1Pago`, el precio en cuotas (base de las cuotas); sin él, crédito en 1 pago y cuotas. */
  credito: number;
  /** Crédito en 1 pago (change `credito-un-pago`), solo si difiere del de cuotas. */
  credito1Pago?: number;
}

const menor = (xs: number[]) => (xs.length > 0 ? Math.min(...xs) : null);

/**
 * `null` cuando el modal queda como siempre: sin listas por forma, o débito, crédito (y crédito en 1
 * pago) al mismo precio. Si no, el precio de débito, el de crédito y, si difiere de éste, el de crédito
 * en 1 pago (change `credito-un-pago`; su línea solo existe con split).
 */
export function preciosFormaDelModal(
  preciosMedios: readonly PrecioMedio[] | undefined,
  precioContado: number,
): PreciosFormaModal | null {
  if (!preciosMedios?.some((p) => p.forma === "debito" || p.forma === "credito_1pago")) return null;
  const deForma = (forma: string) =>
    preciosMedios.flatMap((p) => (p.forma === forma && p.precioFinal != null && p.precioFinal > 0 ? [p.precioFinal] : []));
  const debito = menor(deForma("debito")) ?? precioContado;
  const credito = menor(deForma("credito")) ?? precioContado;
  const unPago = menor(deForma("credito_1pago"));
  const credito1Pago = unPago !== null && unPago !== credito ? unPago : undefined;
  if (debito === credito && credito1Pago === undefined) return null;
  return { debito, credito, ...(credito1Pago !== undefined ? { credito1Pago } : {}) };
}
