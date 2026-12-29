import { leerFormaPrecio, tipoDeForma, type FormaPrecio, type OpcionCobro } from "./opciones-cobro";
import type { TipoMedioPago } from "./tipos";

/**
 * Forma de pago (crédito, débito, cuenta de Mercado Pago) que corresponde al tipo REAL con que el
 * procesador dice que se cobró (`InfoPago.tipo`). Una prepaga se trata como débito. Un tipo ausente o
 * que no se puede mapear (ticket, transferencia, id desconocido) devuelve null: no se acusa.
 */
export function formaDelTipoInfo(tipo: TipoMedioPago | string | null | undefined): OpcionCobro | null {
  switch (tipo) {
    case "credito":
      return "credito";
    case "debito":
    case "prepaga":
      return "debito";
    case "dinero_en_cuenta":
      return "cuenta_mp";
    default:
      return null;
  }
}

/**
 * Red post-cobro: ¿el tipo real del pago difiere de la forma congelada en el pedido? Se compara el TIPO de
 * tarjeta (`tipoDeForma`: crédito en 1 pago es crédito). Pedido sin forma congelada (null) o tipo no
 * mapeable no acusan.
 *
 * Cuotas reales (change `credito-un-pago`, opcional): `credito_1pago` cobrado en 2 o más cuotas, o
 * `credito` (en cuotas) cobrado en 1 cuando el medio separa el crédito en 1 pago (`creditoEnCuotas`),
 * también es otra forma: el precio cobrado no corresponde. Cuotas no informadas no acusan.
 */
export function motivoFormaDistinta(
  formaCobro: FormaPrecio | string | null | undefined,
  infoTipo: TipoMedioPago | string | null | undefined,
  cobro: { cuotas?: number | null; creditoEnCuotas?: boolean } = {},
): "forma_distinta" | null {
  if (!formaCobro) return null;
  const forma = leerFormaPrecio(formaCobro);
  const esperado = forma ? tipoDeForma(forma) : formaCobro;
  const real = formaDelTipoInfo(infoTipo);
  if (real !== null && real !== esperado) return "forma_distinta";
  const cuotas = typeof cobro.cuotas === "number" && Number.isInteger(cobro.cuotas) ? cobro.cuotas : null;
  if (cuotas === null) return null;
  if (forma === "credito_1pago" && cuotas >= 2) return "forma_distinta";
  if (forma === "credito" && cobro.creditoEnCuotas === true && cuotas === 1) return "forma_distinta";
  return null;
}

/**
 * Pre-cobro (change `credito-un-pago`): las cuotas a cobrar tienen que corresponder a la forma congelada.
 * `credito_1pago` se cobra en 1 cuota; `credito` con el medio separado (`split`) es crédito en cuotas y
 * se cobra en 2 o más. Si no, `cuotas_distintas` (409, sin reservar ni llamar al procesador).
 */
export function motivoCuotasDeForma(
  formaCobro: FormaPrecio | null | undefined,
  split: boolean,
  cuotas: number,
): "cuotas_distintas" | null {
  if (formaCobro === "credito_1pago" && cuotas !== 1) return "cuotas_distintas";
  if (formaCobro === "credito" && split && cuotas < 2) return "cuotas_distintas";
  return null;
}

/**
 * Crédito en cuotas de Nave: el cobro va por el TOTAL, sin plan de cuotas de la tienda (el pedido queda en
 * 1 pago o sin cuotas, `cuotas` = 1). Nave no acepta cuotas al crear el cobro: su punto de venta las define
 * y el comprador las elige en el formulario de Nave. Lo usan el pre-cobro (no es `cuotas_distintas`) y la
 * reconciliación (las cuotas reales no se comparan; sólo que no se haya pagado menos que el total).
 */
export function creditoSinPlan(
  procesadorId: string | null | undefined,
  forma: FormaPrecio | string | null | undefined,
  cuotas: number | null | undefined,
): boolean {
  return procesadorId === "nave" && forma === "credito" && (cuotas ?? 1) === 1;
}
