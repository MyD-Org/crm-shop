/**
 * Lista de precios que corresponde al medio de pago elegido. Lógica PURA, sin base ni flags.
 *
 * La lista se resuelve SIEMPRE en el servidor desde el `slug` del medio (nunca desde un id o un
 * precio que mande el navegador): sólo cuenta un medio activo que aplica a la modalidad de entrega.
 * Sin lista, slug inexistente/inactivo/no aplicable, o `a_coordinar` ⇒ `undefined` = lista por
 * defecto. Que el precio de esa lista rija o no lo decide `precioDeLista` (sólo si es > 0 y menor
 * que el general), no este módulo.
 */
import type { EntregaTipo } from "./envio";
import { idListaDeCuotas } from "./cuotas-sin-interes";
import { mediosParaModalidad, procesadorDeMedio, type MedioPago, type OpcionesMedios } from "./medios-pago";
import { FORMAS_PRECIO, opcionesAplicables, type FormaPrecio, type OpcionCobro } from "./pagos/opciones-cobro";

/** Procesadores cuyos medios admiten listas distintas por forma de pago (migración 0076 del CRM). */
const PROCESADORES_CON_FORMAS: readonly string[] = ["mercadopago", "payway", "nave"];

/**
 * Procesadores que separan SIEMPRE el crédito en 1 pago del crédito en cuotas, tengan o no listas
 * distintas: Nave no deja limitar cuotas en su formulario, así que cada uno se cobra en otro punto de
 * venta (débito y crédito en 1 pago en el de 1 pago; crédito en cuotas en el de cuotas, `nave.ts`).
 */
const PROCESADORES_SIEMPRE_SPLIT: readonly string[] = ["nave"];

type MedioDeFormas = Pick<
  MedioPago,
  "slug" | "idListaPrecios" | "listasPorForma" | "opcionesCobro" | "condicionesCuotas" | "sinCreditoEnCuotas"
>;

/**
 * Lista del pago único según la forma de pago. Precedencia: la de la forma > la del medio (forma
 * NULL) > ninguna (rige la lista general). Sin forma NUNCA se toma una lista por forma. Crédito en 1
 * pago (change `credito-un-pago`) sin fila propia hereda la de crédito (en cuotas) antes que la del medio.
 */
export function listaDelPagoUnico(
  medio: Pick<MedioPago, "idListaPrecios" | "listasPorForma">,
  forma?: FormaPrecio | null,
): string | undefined {
  const porForma = medio.listasPorForma;
  const deLaForma =
    forma === "credito_1pago" ? porForma?.credito_1pago || porForma?.credito : forma ? porForma?.[forma] : undefined;
  return deLaForma || medio.idListaPrecios || undefined;
}

/** Formas de pago que el medio ofrece, o [] si su procesador no admite precios por forma. */
export function formasDelMedio(medio: Pick<MedioPago, "slug" | "opcionesCobro">): OpcionCobro[] {
  const procesador = procesadorDeMedio(medio.slug);
  if (!procesador || !PROCESADORES_CON_FORMAS.includes(procesador)) return [];
  return opcionesAplicables(procesador, medio.opcionesCobro);
}

/**
 * ¿El medio separa el crédito en 1 pago del crédito en cuotas ("split", change `credito-un-pago`)? Mercado
 * Pago con crédito ofrecido y una lista efectiva de 1 pago distinta de la de crédito; Nave, siempre que
 * ofrezca crédito (`PROCESADORES_SIEMPRE_SPLIT`). Payway: siempre false (fuera de alcance).
 */
export function hayCreditoEnUnPago(medio: MedioDeFormas): boolean {
  const procesador = procesadorDeMedio(medio.slug);
  if (procesador !== "mercadopago" && !PROCESADORES_SIEMPRE_SPLIT.includes(procesador ?? "")) return false;
  if (!formasDelMedio(medio).includes("credito")) return false;
  if (procesador !== "mercadopago") return true;
  return (listaDelPagoUnico(medio, "credito_1pago") ?? "") !== (listaDelPagoUnico(medio, "credito") ?? "");
}

/**
 * ¿El medio puede cobrar crédito en CUOTAS (la forma `credito` con split)? Nave solo con el punto de
 * venta de cuotas en alguna cuenta (`sinCreditoEnCuotas` ausente) y con alguna condición de cuotas sin
 * interés (Nave no ofrece cuotas con interés al elegir). El resto, siempre.
 */
export function creditoEnCuotasDisponible(
  medio: Pick<MedioPago, "slug" | "condicionesCuotas" | "sinCreditoEnCuotas">,
): boolean {
  if (!PROCESADORES_SIEMPRE_SPLIT.includes(procesadorDeMedio(medio.slug) ?? "")) return true;
  return !medio.sinCreditoEnCuotas && (medio.condicionesCuotas?.length ?? 0) > 0;
}

/**
 * Formas de PRECIO del medio: las de cobro y, con split, `credito_1pago` inmediatamente después de crédito.
 * El crédito en cuotas sale si el medio no puede cobrarlo (`creditoEnCuotasDisponible`).
 */
export function formasDePrecioDelMedio(medio: MedioDeFormas): FormaPrecio[] {
  const formas = formasDelMedio(medio);
  if (!hayCreditoEnUnPago(medio)) return formas;
  const conCuotas = creditoEnCuotasDisponible(medio);
  return formas.flatMap((f): FormaPrecio[] =>
    f === "credito" ? (conCuotas ? ["credito", "credito_1pago"] : ["credito_1pago"]) : [f],
  );
}

/**
 * ¿El medio tiene precios DISTINTOS según la forma de pago? Compara por id de lista (no por total:
 * es conservador). Su único uso es decidir si `orders.forma_cobro` se guarda no nulo al congelar el
 * pedido; el resto de las validaciones se apoyan en esa columna. Con split siempre es true.
 */
export function hayPreciosPorForma(medio: MedioDeFormas): boolean {
  const formas = formasDePrecioDelMedio(medio);
  if (formas.length < 2) return false;
  return new Set(formas.map((f) => listaDelPagoUnico(medio, f) ?? "")).size > 1;
}

/**
 * Forma por defecto del medio cuando no llega ninguna: la primera que ofrece (crédito, débito, cuenta MP).
 * Con split siempre (Nave), crédito en 1 pago en vez de crédito: es el que se cobra en el punto de venta
 * de siempre y no depende de que haya cuotas.
 */
function formaPorDefecto(medio: MedioDeFormas): FormaPrecio | null {
  const primera = formasDelMedio(medio)[0] ?? null;
  if (primera === "credito" && PROCESADORES_SIEMPRE_SPLIT.includes(procesadorDeMedio(medio.slug) ?? "")) {
    return "credito_1pago";
  }
  return primera;
}

/**
 * Forma con la que nace el pedido de un medio con precios distintos por forma: la primera que el medio
 * ofrece (crédito, débito, cuenta MP; `formaPorDefecto`). Es la misma que elige `resolverForma` cuando no
 * llega ninguna, así el total que ve el comprador al cotizar coincide con el del pedido. Sin precios por
 * forma, `null`.
 */
export function formaInicialDelMedio(medio: MedioDeFormas): FormaPrecio | null {
  return hayPreciosPorForma(medio) ? formaPorDefecto(medio) : null;
}

/** El medio se cobra con un procesador que distingue formas (Mercado Pago, Payway). */
export function medioConFormas(slug: string): boolean {
  const procesador = procesadorDeMedio(slug);
  return Boolean(procesador && PROCESADORES_CON_FORMAS.includes(procesador));
}

/**
 * Forma con la que se cotiza y congela el pedido. Una forma pedida inválida o no habilitada para el
 * procesador del medio (p. ej. `cuenta_mp` con Payway) se rechaza siempre. La pedida se congela siempre:
 * es la card que eligió el comprador en el paso Pago, y el formulario de pago abre directo en ella
 * (también al retomar el pedido). Sin forma pedida: con precios distintos por forma, la primera que el
 * medio ofrece (crédito, débito, cuenta MP); sin ellos, `null` (el pedido no valida la forma).
 * Un medio que no es de Mercado Pago ni de Payway ignora la forma. `pedida` es la forma pedida ya validada
 * (aunque no se congele), para rechazar cuotas con una forma que no es crédito.
 *
 * Crédito en 1 pago (change `credito-un-pago`): solo Mercado Pago y Nave con crédito ofrecido (si no, se
 * rechaza). Sin split se NORMALIZA a `credito` (misma lista): una UI vieja o cacheada no falla. Nave tiene
 * split siempre; su crédito en cuotas (`credito`) se rechaza si el medio no puede cobrarlo
 * (`creditoEnCuotasDisponible`: sin punto de venta de cuotas o sin condiciones de cuotas).
 */
export function resolverForma(
  medio: MedioDeFormas,
  pedida: unknown,
): { ok: true; forma: FormaPrecio | null; pedida: FormaPrecio | null } | { ok: false } {
  const procesador = procesadorDeMedio(medio.slug);
  if (!procesador || !PROCESADORES_CON_FORMAS.includes(procesador)) return { ok: true, forma: null, pedida: null };
  const formas = opcionesAplicables(procesador, medio.opcionesCobro);
  const hayPedida = pedida !== undefined && pedida !== null && pedida !== "";
  let forma: FormaPrecio | null = null;
  if (hayPedida) {
    if (typeof pedida !== "string" || !(FORMAS_PRECIO as readonly string[]).includes(pedida)) return { ok: false };
    if (pedida === "credito_1pago") {
      const conUnPago = procesador === "mercadopago" || PROCESADORES_SIEMPRE_SPLIT.includes(procesador);
      if (!conUnPago || !formas.includes("credito")) return { ok: false };
      forma = hayCreditoEnUnPago(medio) ? "credito_1pago" : "credito";
    } else {
      if (!formas.includes(pedida as OpcionCobro)) return { ok: false };
      if (pedida === "credito" && hayCreditoEnUnPago(medio) && !creditoEnCuotasDisponible(medio)) return { ok: false };
      forma = pedida as OpcionCobro;
    }
  }
  if (!hayPreciosPorForma(medio)) return { ok: true, forma, pedida: forma };
  return { ok: true, forma: forma ?? formaPorDefecto(medio), pedida: forma };
}

export function idListaDelMedio(
  medios: readonly MedioPago[],
  entrega: EntregaTipo,
  slug: string | null | undefined,
  opts?: OpcionesMedios,
  /**
   * Cuotas sin interés elegidas (rebanada D). N >= 2 toma la lista de la condición (medio, N); 1 o
   * ausente, la del pago único. Una cantidad sin condición no inventa lista (rige la referencia):
   * quien acepta la cantidad la valida antes con `cuotasElegidas`.
   */
  cuotas?: number | null,
  /**
   * Forma de pago (change `listas-por-forma-de-pago`): toma la lista de esa forma del pago único. Sin
   * forma rige solo la del medio. Las cuotas (N >= 2) son crédito y la ignoran.
   */
  forma?: FormaPrecio | null,
): string | undefined {
  if (!slug) return undefined;
  const medio = mediosParaModalidad(medios, entrega, opts).find((m) => m.slug === slug);
  if (!medio) return undefined;
  if (typeof cuotas === "number" && cuotas >= 2) return idListaDeCuotas(medio.condicionesCuotas, cuotas);
  return listaDelPagoUnico(medio, forma);
}

/**
 * Qué mandar a la cotización del checkout para el medio elegido. `listaKey` es lo que dispara (o no)
 * un refetch: la lista del medio ('' si no tiene), NO el slug, así medios sin lista o con la misma
 * lista comparten cotización y no se pega de más al límite de 20 por minuto. `pagoMetodo` es un slug
 * CANÓNICO de esa lista (el primer medio aplicable que la comparte), de modo que cambiar entre dos
 * medios con la misma lista no cambia el payload. Sin lista no se manda slug.
 */
export function pagoParaCotizar(
  medios: readonly MedioPago[],
  entrega: EntregaTipo,
  medioSel: Pick<MedioPago, "idListaPrecios" | "listasPorForma"> | null,
  opts?: OpcionesMedios,
  /** Forma de pago de la pestaña o modalidad activa (change `listas-por-forma-de-pago`). */
  forma?: FormaPrecio | null,
): { listaKey: string; pagoMetodo: string | undefined; formaKey?: FormaPrecio } {
  const listaKey = (medioSel ? listaDelPagoUnico(medioSel, forma) : undefined) ?? "";
  if (!listaKey) return { listaKey: "", pagoMetodo: undefined };
  // La forma solo viaja si su lista difiere de la del medio: así cambiar de pestaña sin precio propio
  // no dispara otra cotización.
  const formaKey = forma && listaKey !== (medioSel?.idListaPrecios || "") ? forma : undefined;
  const canonico = mediosParaModalidad(medios, entrega, opts).find(
    (m) => (listaDelPagoUnico(m, formaKey ?? null) ?? "") === listaKey,
  );
  return { listaKey, pagoMetodo: canonico?.slug, ...(formaKey ? { formaKey } : {}) };
}
