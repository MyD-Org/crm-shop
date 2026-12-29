/**
 * Cards del paso Pago del checkout: una por forma de pagar, no una por medio. Lógica PURA.
 *
 * Mercado Pago se abre en hasta tres cards ("Tarjeta de débito", "Tarjeta de crédito", "Mercado Pago" =
 * dinero en cuenta), cada una con su total; así el comprador elige la forma antes de confirmar y el
 * formulario de pago abre directo en ella. Con el crédito en 1 pago a otra lista (split, change
 * `credito-un-pago`) son cuatro: "Tarjeta de débito", "Crédito en 1 pago", "Crédito en cuotas" y
 * "Dinero en Mercado Pago". Nave se abre siempre así, sin cuenta: "Tarjeta de débito", "Crédito en 1 pago"
 * y "Crédito en cuotas" (este último por el total a la lista de crédito: las cuotas se eligen en Nave).
 *
 * Convivencia (`formasCubiertas`): Payway sólo aporta los TIPOS de tarjeta que Mercado Pago no ofrece. Con
 * Nave y Mercado Pago a la vez, Mercado Pago se queda con débito, crédito en 1 pago y cuenta, y Nave con
 * el crédito en cuotas (es más barato en cuotas): la card de cuotas de Mercado Pago sale si Nave ofrece
 * cuotas. Sin split en Mercado Pago (una sola card de crédito, que también es su 1 pago) Mercado Pago
 * conserva el crédito y Nave no aporta crédito. El servidor rechaza una card oculta (`formaOfrecida`).
 * El resto de los medios
 * (transferencia, efectivo…) es una card cada uno, sin forma.
 *
 * Los textos con trato reciben la `r` de la marca (`lib/registro.ts`): nunca se adivina acá.
 */
import { SLUG_TRANSFERENCIA } from "./cuentas-bancarias";
import { formasDePrecioDelMedio, hayCreditoEnUnPago, listaDelPagoUnico } from "./lista-medio";
import {
  PIE_EN_LINEA_GENERICO,
  PIE_GENERICO,
  PIE_MERCADOPAGO,
  esMedioCuentaCorriente,
  pieDelMedio,
  procesadorDeMedio,
  textoPagaConMedio,
  type MedioPago,
} from "./medios-pago";
import { PIE_TRANSFERENCIA } from "./pie-pago-transferencia";
import type { ElegirTexto } from "./registro";
import { opcionesAplicables, tipoDeForma, type FormaPrecio, type OpcionCobro } from "./pagos/opciones-cobro";

export interface OpcionPago {
  /** Identifica la card: `slug` o `slug:forma`. */
  clave: string;
  slug: string;
  /** Forma de PRECIO de la card; `null` = medio sin formas (transferencia, efectivo…). */
  forma: FormaPrecio | null;
  /**
   * La card es de un medio con el crédito en 1 pago separado del crédito en cuotas (split, change
   * `credito-un-pago`): cambian los títulos. Ausente = sin split.
   */
  split?: true;
}

/** Orden de las cards de un medio de cobro en línea (con o sin split). */
const ORDEN_FORMAS: readonly FormaPrecio[] = ["debito", "credito_1pago", "credito", "cuenta_mp"];

export function claveOpcion(slug: string, forma: FormaPrecio | null): string {
  return forma ? `${slug}:${forma}` : slug;
}

type MedioDeOpciones = Pick<MedioPago, "slug" | "opcionesCobro" | "idListaPrecios" | "listasPorForma">;

/**
 * ¿La forma `f` del medio `m` se oculta por convivir con Mercado Pago? Payway: por tipo de tarjeta que
 * Mercado Pago cobra. Nave: por forma de precio de las cards que Mercado Pago conserva (crédito en 1 pago
 * de Mercado Pago tapa el de Nave, no sus cuotas; una card de crédito sin split tapa los dos). Mercado
 * Pago: sólo su crédito en cuotas, y sólo con split y Nave ofreciendo cuotas.
 */
function formasCubiertas(medios: readonly MedioDeOpciones[]): (m: MedioDeOpciones, f: FormaPrecio) => boolean {
  const mp = medios.filter((m) => procesadorDeMedio(m.slug) === "mercadopago");
  const naveConCuotas = medios.some(
    (m) => procesadorDeMedio(m.slug) === "nave" && formasDePrecioDelMedio(m).includes("credito"),
  );
  // Tipos de tarjeta que cobra Mercado Pago (Payway no los repite).
  const tiposMp = new Set<OpcionCobro>(mp.flatMap((m) => opcionesAplicables("mercadopago", m.opcionesCobro)));
  // Mercado Pago deja su crédito en cuotas a Nave solo si tiene el 1 pago aparte (split).
  const mpSinCuotas = (m: MedioDeOpciones) => naveConCuotas && hayCreditoEnUnPago(m);
  const formasMp = new Set<FormaPrecio>(
    mp.flatMap((m) => formasDePrecioDelMedio(m).filter((f) => !(f === "credito" && mpSinCuotas(m)))),
  );
  return (m, f) => {
    const procesador = procesadorDeMedio(m.slug);
    if (procesador === "mercadopago") return f === "credito" && mpSinCuotas(m);
    if (procesador === "nave") return formasMp.has(f) || (tipoDeForma(f) === "credito" && formasMp.has("credito"));
    return tiposMp.has(tipoDeForma(f));
  };
}

/** Cards a mostrar, en el orden de los medios (que ya vienen filtrados por modalidad y ordenados). */
export function opcionesDePago(medios: readonly MedioDeOpciones[]): OpcionPago[] {
  const cubierta = formasCubiertas(medios);
  return medios.flatMap((m): OpcionPago[] => {
    const procesador = procesadorDeMedio(m.slug);
    if (!procesador) return [{ clave: claveOpcion(m.slug, null), slug: m.slug, forma: null }];
    // Formas de precio: con split (Mercado Pago con lista propia, Nave siempre) suma el crédito en 1 pago.
    const formas = formasDePrecioDelMedio(m);
    const split = hayCreditoEnUnPago(m);
    return ORDEN_FORMAS.filter((f) => formas.includes(f) && !cubierta(m, f)).map(
      (f) => ({
        clave: claveOpcion(m.slug, f),
        slug: m.slug,
        forma: f,
        ...(split ? { split: true as const } : {}),
      }),
    );
  });
}

/**
 * ¿El checkout ofrece la card (medio, forma) con estos medios? La usa el servidor para rechazar una forma
 * que la convivencia de procesadores oculta (`formasCubiertas`). `medios` = los que el comprador puede
 * elegir para la entrega (mismo filtro que el checkout).
 */
export function formaOfrecida(medios: readonly MedioDeOpciones[], slug: string, forma: FormaPrecio): boolean {
  return opcionesDePago(medios).some((o) => o.slug === slug && o.forma === forma);
}

/** La card elegida si sigue disponible; si no, la primera (o null). */
export function opcionElegida(opciones: readonly OpcionPago[], clave: string): OpcionPago | null {
  return opciones.find((o) => o.clave === clave) ?? opciones[0] ?? null;
}

/**
 * Lista de precios con la que se cotiza cada card ('' = la general). Las cards con la misma lista
 * comparten una sola cotización.
 */
export function listaDeOpcion(
  medios: readonly Pick<MedioPago, "slug" | "idListaPrecios" | "listasPorForma">[],
  opcion: OpcionPago,
): string {
  const medio = medios.find((m) => m.slug === opcion.slug);
  return (medio ? listaDelPagoUnico(medio, opcion.forma) : undefined) ?? "";
}

/** Título de la card (registro neutro). Con split, las cuatro formas de Mercado Pago se nombran distinto. */
export function tituloOpcion(opcion: OpcionPago, nombreMedio: string): string {
  if (opcion.forma === "cuenta_mp") return opcion.split ? "Dinero en Mercado Pago" : "Mercado Pago";
  if (opcion.forma === "credito_1pago") return "Crédito en 1 pago";
  if (opcion.forma === "credito") return opcion.split ? "Crédito en cuotas" : "Tarjeta de crédito";
  if (opcion.forma === "debito") return "Tarjeta de débito";
  return nombreMedio;
}

/** Título dentro de una frase ("Total con transferencia", "frente a tarjeta de crédito"): Mercado Pago queda igual. */
export function tituloEnFrase(opcion: OpcionPago, nombreMedio: string): string {
  const t = tituloOpcion(opcion, nombreMedio);
  return opcion.forma === "cuenta_mp" && !opcion.split ? t : t.charAt(0).toLowerCase() + t.slice(1);
}

/** Bajada de la card (los medios manuales que no son transferencia no llevan). */
export function bajadaOpcion(opcion: OpcionPago, r: ElegirTexto): string | undefined {
  // Nave: un solo total; las cuotas se eligen en su formulario (no hay plan de la tienda que mostrar).
  if (opcion.forma === "credito" && procesadorDeMedio(opcion.slug) === "nave") return "En cuotas sin interés";
  if (opcion.forma === "cuenta_mp") return r("Con dinero disponible en su cuenta", "Con dinero disponible en tu cuenta");
  if (opcion.slug === SLUG_TRANSFERENCIA) {
    return r("Le enviamos los datos de la cuenta al confirmar", "Te mandamos los datos de la cuenta al confirmar");
  }
  return undefined;
}

/** Detalle de la transferencia elegida cuando el admin no cargó instrucciones. */
export function detalleTransferencia(r: ElegirTexto): string {
  return r(
    "Al confirmar le mostramos el CBU y el alias. Tiene 24 h para transferir y adjuntar el comprobante.",
    "Al confirmar te mostramos el CBU y el alias. Tenés 24 h para transferir y adjuntar el comprobante.",
  );
}

/** Pie bajo el botón con la card de la cuenta de Mercado Pago elegida. */
export function pieCuentaMp(r: ElegirTexto): string {
  return r(
    "Al confirmar, lo llevamos a Mercado Pago para completar el pago.",
    "Al confirmar, te llevamos a Mercado Pago para completar el pago.",
  );
}

/** Pie con Transferencia elegida: la versión de usted es `PIE_TRANSFERENCIA`. */
export function pieTransferencia(r: ElegirTexto): string {
  return r(PIE_TRANSFERENCIA, "No se te cobra nada ahora. Al confirmar el pedido vas a ver los datos para transferir.");
}

/** «Pagará con X.» (`textoPagaConMedio`, usted) con el trato de la marca. */
export function textoPagaConMedioCon(nombre: string, r: ElegirTexto): string {
  return r(textoPagaConMedio(nombre), `Vas a pagar con ${nombre}.`);
}

/**
 * Pie del medio elegido (`pieDelMedio` de `lib/medios-pago.ts`, que es la versión de usted) con el
 * trato de la marca. Las ramas son las mismas: sin medio, cuenta corriente, manual y en línea.
 */
export function pieDelMedioCon(medio: MedioPago | null, r: ElegirTexto): string {
  const pie = pieDelMedio(medio);
  if (!medio) return r(pie, "No se te va a cobrar nada ahora. Un asesor coordina el pago con vos.");
  if (esMedioCuentaCorriente(medio)) return r(pie, `${textoPagaConMedioCon(medio.nombre, r)} No se te cobra nada ahora.`);
  switch (pie) {
    case PIE_GENERICO:
      return r(pie, "No se te cobra nada ahora. Coordinamos el pago al confirmar el pedido.");
    case PIE_MERCADOPAGO:
      return r(pie, "Al confirmar el pedido, pasás a pagar con Mercado Pago.");
    case PIE_EN_LINEA_GENERICO:
      return r(pie, "Al confirmar el pedido, pasás a pagar en línea.");
    default:
      return pie;
  }
}

/** Texto del botón de confirmar según la card elegida. */
export function textoConfirmar(opcion: OpcionPago | null): string {
  if (opcion?.forma === "cuenta_mp") return "Ir a Mercado Pago";
  if (opcion?.forma === "credito" || opcion?.forma === "credito_1pago") return "Continuar con crédito";
  if (opcion?.forma === "debito") return "Continuar con débito";
  return "Confirmar pedido";
}

/**
 * Ahorro de una card frente a la más cara de las otras: lo que deja de pagar eligiéndola. `null` si
 * no ahorra o falta algún total.
 */
export function ahorroFrente(
  totales: Readonly<Record<string, number | null | undefined>>,
  opciones: readonly OpcionPago[],
  clave: string,
): { monto: number; frente: OpcionPago } | null {
  const propio = totales[clave];
  if (typeof propio !== "number") return null;
  let frente: OpcionPago | null = null;
  let max = -Infinity;
  for (const o of opciones) {
    const t = totales[o.clave];
    if (o.clave === clave || typeof t !== "number") continue;
    if (t > max) {
      max = t;
      frente = o;
    }
  }
  // Menos de un peso no es ahorro: diferencias de redondeo entre listas.
  return frente && max - propio >= 1 ? { monto: Math.round((max - propio) * 100) / 100, frente } : null;
}
