// Opciones de cobro de un medio con cobro en línea (migración 0073, change `cuotas-en-el-formulario`):
// qué formas de pago ofrece el checkout. Mercado Pago tiene tres; Payway, crédito y débito (una
// `cuenta_mp` guardada en Payway se ignora). Puro: lo comparten la API y la tarjeta del admin.

export const OPCIONES_COBRO = ["credito", "debito", "cuenta_mp"] as const
export type OpcionCobro = (typeof OPCIONES_COBRO)[number]

/**
 * Formas de PRECIO (listas por forma de pago, 0076/0118): las opciones de cobro más `credito_1pago`
 * (crédito en 1 pago, solo Mercado Pago). `credito` es el crédito en cuotas y la base del medio. No es
 * una opción de cobro: el tipo de tarjeta de `credito_1pago` es `credito` (ver `tipoDeForma`).
 */
export const FORMAS_PRECIO = ["credito", "credito_1pago", "debito", "cuenta_mp"] as const
export type FormaPrecio = (typeof FORMAS_PRECIO)[number]

/** Tipo de tarjeta (opción de cobro) de una forma de precio: `credito_1pago` cobra como `credito`. */
export function tipoDeForma(f: FormaPrecio): OpcionCobro {
  return f === "credito_1pago" ? "credito" : f
}

/** Opciones que cada procesador sabe cobrar, en el orden en que se muestran. */
export const OPCIONES_POR_MEDIO: Readonly<Record<string, readonly OpcionCobro[]>> = {
  mercadopago: ["credito", "debito", "cuenta_mp"],
  payway: ["credito", "debito"],
  // Nave (change `cobro-nave`): el comprador elige tarjeta, QR o MODO en la página de Nave.
  nave: ["credito", "debito"],
}

/**
 * Procesadores con redirección: el checkout muestra UNA card con el nombre del medio (no una por
 * forma) y el comprador elige cómo pagar en la página del procesador. Espeja `opcionesDePago` del Shop.
 */
const MEDIOS_CON_REDIRECCION: readonly string[] = ["nave"]

export const ROTULO_OPCION: Readonly<Record<OpcionCobro, string>> = {
  credito: "Tarjeta de crédito",
  debito: "Tarjeta de débito",
  cuenta_mp: "Cuenta de Mercado Pago",
}

/**
 * Rótulo de cada forma de PRECIO en el editor de listas de Mercado Pago, donde el crédito se abre en
 * "en 1 pago" y "en cuotas". Fuera de ese caso (Payway) cada forma usa `ROTULO_OPCION`.
 */
export const ROTULO_FORMA: Readonly<Record<FormaPrecio, string>> = {
  credito: "Tarjeta de crédito en cuotas",
  credito_1pago: "Tarjeta de crédito en 1 pago",
  debito: "Tarjeta de débito",
  cuenta_mp: "Cuenta de Mercado Pago",
}

/**
 * Filas del editor de listas por forma: una por opción de cobro (lo que se tilda), con la o las formas
 * de precio que eligen lista. En Mercado Pago el crédito elige dos: 1 pago (primero) y cuotas.
 */
export function filasDeFormas(slug: string): { opcion: OpcionCobro; formas: FormaPrecio[] }[] {
  return opcionesDelMedio(slug).map((opcion) => ({
    opcion,
    formas: slug === "mercadopago" && opcion === "credito" ? ["credito_1pago", "credito"] : [opcion],
  }))
}

export const MSG_OPCIONES_INVALIDAS = "Las formas de pago indicadas no son válidas."
export const MSG_SIN_OPCIONES = "Seleccione al menos una forma de pago, o desactive el medio."

const esOpcion = (v: unknown): v is OpcionCobro => typeof v === "string" && (OPCIONES_COBRO as readonly string[]).includes(v)

/** Valida lo que llega en el cuerpo: un array de opciones conocidas, sin repetir. Devuelve el orden canónico. */
export function validarOpciones(v: unknown): { ok: true; opciones: OpcionCobro[] } | { ok: false; error: string } {
  if (!Array.isArray(v) || !v.every(esOpcion) || new Set(v).size !== v.length) {
    return { ok: false, error: MSG_OPCIONES_INVALIDAS }
  }
  return { ok: true, opciones: OPCIONES_COBRO.filter((o) => v.includes(o)) }
}

/** Opciones que el procesador del medio puede cobrar (con un slug sin procesador conocido, las válidas). */
export function opcionesDelMedio(slug: string): readonly OpcionCobro[] {
  return OPCIONES_POR_MEDIO[slug] ?? OPCIONES_COBRO
}

/** De las guardadas, las que el procesador del medio puede cobrar (Payway ignora `cuenta_mp`). */
export function opcionesAplicables(slug: string, opciones: readonly string[]): OpcionCobro[] {
  return opcionesDelMedio(slug).filter((o) => opciones.includes(o))
}

/**
 * Regla sobre el estado RESULTANTE del medio: activo y con cobro en línea necesita al menos una
 * opción aplicable. Inactivo o sin cobro en línea, las opciones no se exigen. null = válido.
 */
export function errorDeOpcionesResultantes(m: {
  slug: string
  activo: boolean
  cobroOnline: boolean
  opcionesCobro: readonly string[]
}): string | null {
  if (!m.activo || !m.cobroOnline) return null
  return opcionesAplicables(m.slug, m.opcionesCobro).length === 0 ? MSG_SIN_OPCIONES : null
}

/** Cards del checkout en el orden en que el Shop las muestra (débito, crédito en 1 pago, crédito, Mercado Pago). */
const ORDEN_CARDS: readonly FormaPrecio[] = ["debito", "credito_1pago", "credito", "cuenta_mp"]

/** Título de la card; `split` = Mercado Pago con lista propia de crédito en 1 pago (espeja `tituloOpcion` del Shop). */
function tituloCard(forma: FormaPrecio, split: boolean): string {
  if (forma === "cuenta_mp") return split ? "Dinero en Mercado Pago" : "Mercado Pago"
  if (forma === "credito_1pago") return "Crédito en 1 pago"
  if (forma === "credito") return split ? "Crédito en cuotas" : "Tarjeta de crédito"
  return "Tarjeta de débito"
}

type MedioDeLinea = {
  slug: string
  activo: boolean
  opcionesCobro?: readonly OpcionCobro[]
  listaOnlineId?: string | null
  listasPorForma?: readonly { forma: FormaPrecio; listaId: string }[]
}

/**
 * Mercado Pago con crédito ofrecido y una lista de crédito en 1 pago distinta de la de crédito en cuotas
 * (espeja `hayCreditoEnUnPago` del Shop).
 */
function hayCreditoEnUnPago(medio: MedioDeLinea, formas: readonly OpcionCobro[]): boolean {
  if (medio.slug !== "mercadopago" || !formas.includes("credito")) return false
  const lista = (f: FormaPrecio) => medio.listasPorForma?.find((x) => x.forma === f)?.listaId
  const unPago = lista("credito_1pago")
  return unPago !== undefined && unPago !== (lista("credito") ?? medio.listaOnlineId ?? null)
}

/**
 * Qué ve el comprador en el paso Pago por este medio. Espeja `opcionesDePago` del Shop
 * (`apps/clientes/src/lib/opciones-pago.ts`): Mercado Pago se abre en una card por forma (el crédito en
 * dos si tiene lista propia en 1 pago) y Payway solo aporta las tarjetas que un Mercado Pago activo no
 * ofrece. Un medio inactivo no se ve: null.
 */
export function lineaEnLaTienda(
  medio: MedioDeLinea & { nombre: string },
  medios: readonly MedioDeLinea[],
): string | null {
  if (!medio.activo) return null
  if (!OPCIONES_POR_MEDIO[medio.slug] || MEDIOS_CON_REDIRECCION.includes(medio.slug)) return `En la tienda: ${medio.nombre}`
  const formas = opcionesAplicables(medio.slug, medio.opcionesCobro ?? OPCIONES_COBRO)
  const mp = medio.slug === "payway" ? medios.find((m) => m.slug === "mercadopago" && m.activo) : undefined
  const cubiertas = mp ? opcionesAplicables("mercadopago", mp.opcionesCobro ?? OPCIONES_COBRO) : []
  const split = hayCreditoEnUnPago(medio, formas)
  const cards = ORDEN_CARDS.filter((f) =>
    f === "credito_1pago" ? split : formas.includes(f as OpcionCobro) && !cubiertas.includes(f as OpcionCobro),
  ).map((f) => tituloCard(f, split))
  if (cards.length === 0) return "No se muestra en la tienda: las tarjetas las cobra Mercado Pago."
  return `En la tienda: ${cards.join(" · ")}`
}
