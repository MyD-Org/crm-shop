import type { AlegraInvoiceLineInput, AlegraNumberTemplate, AlegraTax } from "./alegra"
import { envioDePedido, esDetalleTransporte, transporteDePedido } from "./envio-snapshot"
import { CUENTA_CLAVE_PRINCIPAL, claveCuenta, codigoClienteEnCuenta } from "./pedido-cliente-cuenta"
import type { PedidoItemRow, PedidoRow } from "./pedidos-repo"

// "Emitir factura" (detalle de pedido del admin, rebanada B): lógica pura para armar el preview
// de la emisión — contacto a usar, líneas, numeración sugerida, avisos y bloqueos — SIN tocar
// Alegra. Las lecturas de Alegra entran inyectadas (`ResolverPreviewEmisionDeps`), mismo patrón
// que `ResolverFacturaDeps` en factura-vincular.ts, para poder probar todo esto sin red.
//
// Esta rebanada NO crea nada en Alegra ni en la base: sólo arma el preview (GET, dry-run). La
// confirmación (POST que llama a `createInvoice`) es la rebanada C.

// ───────────────────────── Receptor / numeración por defecto ─────────────────────────

/**
 * ¿El receptor de la factura se identifica con CUIT? Cualquier otro caso (DNI, "otro", tipo o
 * número vacío, o un pedido sin datos de facturación) es `false` — igual que "consumidor final"
 * en el resto del dominio.
 */
export function tieneCuit(pedido: Pick<PedidoRow, "facturacionTipoDoc" | "facturacionNroDoc">): boolean {
  return pedido.facturacionTipoDoc === "CUIT" && Boolean(pedido.facturacionNroDoc?.trim())
}

/**
 * Numeración sugerida por defecto: primera `INVOICE_A` activa si el receptor tiene CUIT, si no
 * la primera `INVOICE_B` activa. `null` si no hay ninguna numeración activa del tipo buscado —
 * el operador la elige a mano, nunca se cae a C ni a "la primera disponible".
 *
 * PURA: no pega a Alegra, recibe la lista ya resuelta (puede traer numeraciones inactivas o de
 * otros tipos mezcladas; acá se filtra por tipo Y por `status === "active"`).
 */
export function elegirNumeracionPorDefecto(
  numeraciones: AlegraNumberTemplate[],
  receptor: { tieneCuit: boolean },
): string | null {
  const tipoDefault = receptor.tieneCuit ? "INVOICE_A" : "INVOICE_B"
  const encontrada = numeraciones.find((n) => n.subDocumentType === tipoDefault && n.status === "active")
  return encontrada?.alegraId ?? null
}

// ───────────────────────── Líneas de factura ─────────────────────────

export interface LineaFacturaPreview {
  alegraItemId: string
  nombre: string
  cantidad: number
  precioUnitario: number
  ivaPorcentaje: number
}

/** Aviso que impide confirmar la emisión (se muestra en el preview, atenuado o como alerta). */
export interface AvisoBloqueante {
  motivo: string
  detalle: string
}

export interface ResultadoLineasFactura {
  lineas: LineaFacturaPreview[]
  avisos: AvisoBloqueante[]
}

const num = (v: string | null | undefined): number => (v == null ? 0 : Number(v))

/** Envío por zona de un pedido, tal como se factura (línea «Envío»). */
export interface EnvioParaFactura {
  /** Lo que pagó el comprador por el envío, con IVA incluido (`orders.costo_envio`, congelado). */
  costo: number
  /** Zona de tarifa, o nombre del servicio del transportista: es lo que dice la línea «Envío — …». */
  zona: string
  /** Ítem de servicio «Envío» de Alegra congelado en el snapshot; null = el método no lo tenía. */
  itemId: string | null
  ivaPct: number
}

/**
 * El envío a facturar de un pedido, o null si no corresponde línea: sin método de envío por zona
 * (retiro, a coordinar, pedido anterior o flag apagado) o con costo 0 (envío gratis). Un pedido
 * anterior al cambio sigue SIN línea de envío aunque tenga `costo_envio`.
 */
export function envioParaFactura(
  pedido: Pick<PedidoRow, "costoEnvio" | "envioMetodo" | "envioZona" | "envioDetalle">,
): EnvioParaFactura | null {
  const costo = num(pedido.costoEnvio)
  if (!(costo > 0)) return null
  const t = transporteDePedido(pedido)
  if (t) return { costo, zona: t.nombre, itemId: t.alegra.itemId, ivaPct: t.alegra.ivaPct }
  // Transportista con el detalle ilegible: se cobró un envío, así que nunca se factura sin él en
  // silencio. Sin ítem sale el aviso bloqueante de siempre.
  if (pedido.envioMetodo && esDetalleTransporte(pedido.envioDetalle)) return { costo, zona: pedido.envioMetodo, itemId: null, ivaPct: 21 }
  const e = envioDePedido(pedido)
  if (!e) return null
  return { costo, zona: e.zona, itemId: e.alegra.itemId, ivaPct: e.alegra.ivaPct }
}

/**
 * Arma las líneas de factura desde los `order_items` y, si se pasa `envio`, suma la línea «Envío»
 * (ítem de servicio de Alegra del método, precio final con IVA incluido: el neto se obtiene
 * dividiendo por `1 + iva/100`). Sin `envio` NO se agrega ninguna línea de envío (retiro, envío a
 * coordinar, pedidos anteriores, remito). Un ítem sin `alegra_item_id` (la columna es NOT NULL hoy,
 * pero se defiende igual ante datos corruptos o de un pedido muy viejo) no se puede facturar: en vez
 * de una línea rota, produce un aviso bloqueante nombrando el ítem, sin lanzar excepción. Un envío
 * sin ítem de Alegra produce `envio_sin_item_alegra`.
 *
 * Reversión (decisión anterior de excluir siempre el envío): llamar sin `envio`.
 */
export function armarLineasFactura(items: PedidoItemRow[], envio?: EnvioParaFactura | null): ResultadoLineasFactura {
  const lineas: LineaFacturaPreview[] = []
  const avisos: AvisoBloqueante[] = []
  for (const item of items) {
    const alegraItemId = item.alegraItemId?.trim()
    if (!alegraItemId) {
      avisos.push({
        motivo: "item_sin_alegra_id",
        detalle: `El ítem "${item.name}" no tiene un producto de Alegra asociado. Corríjalo antes de emitir la factura.`,
      })
      continue
    }
    lineas.push({
      alegraItemId,
      nombre: item.name,
      cantidad: num(item.qty),
      precioUnitario: num(item.precioUnitario),
      ivaPorcentaje: num(item.ivaPorcentaje),
    })
  }
  if (envio) {
    if (!envio.itemId) {
      avisos.push({
        motivo: "envio_sin_item_alegra",
        detalle:
          `El método de envío "${envio.zona}" no tiene un ítem de Alegra asociado. ` +
          'Configure el ítem de servicio "Envío" en Configuración > Envíos antes de emitir la factura.',
      })
    } else {
      lineas.push({
        alegraItemId: envio.itemId,
        nombre: `Envío — ${envio.zona}`,
        cantidad: 1,
        precioUnitario: round2(envio.costo / (1 + envio.ivaPct / 100)),
        ivaPorcentaje: envio.ivaPct,
      })
    }
  }
  return { lineas, avisos }
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100
}

// ───────────────────────── Impuestos por línea (mapeo a /taxes de Alegra) ─────────────────────────

/**
 * Tolerancia de comparación de porcentajes: `order_items.iva_porcentaje` es `numeric(5,2)` y
 * `AlegraTax.percentage` puede venir como número de punto flotante; comparar con `===` arriesga
 * un falso negativo por redondeo binario (21 vs 20.999999999999996).
 */
const TOLERANCIA_PORCENTAJE = 0.01

/**
 * El impuesto ACTIVO de la cuenta cuyo `percentage` coincide con el IVA de la línea (0% →
 * "Exento"). `null` si ninguno matchea (línea sin impuesto mapeable: aviso bloqueante, ver
 * `resolverItemsAlegra`) — nunca se inventa un id ni se cae a "el primero que haya".
 */
export function elegirImpuestoParaLinea(taxes: AlegraTax[], ivaPorcentaje: number): AlegraTax | null {
  return (
    taxes.find(
      (t) => t.status === "active" && t.percentage != null && Math.abs(t.percentage - ivaPorcentaje) < TOLERANCIA_PORCENTAJE,
    ) ?? null
  )
}

export interface ResultadoItemsAlegra {
  items: AlegraInvoiceLineInput[]
  avisos: AvisoBloqueante[]
}

/**
 * Arma los `items` de `AlegraInvoiceCreateInput` a partir de las líneas del preview, resolviendo
 * el impuesto de cada una contra `/taxes` (ver `elegirImpuestoParaLinea`). `price` es el
 * `precioUnitario` NETO de la línea, tal cual (el Shop ya lo congeló sin IVA — ver
 * `resolverPreviewEmision`, conclusión de IVA/precios de la rebanada B): NUNCA se divide por
 * `(1 + iva/100)`. Una línea sin impuesto que coincida produce un aviso bloqueante nombrando el
 * ítem y el porcentaje, en vez de mandar la línea sin IVA en silencio.
 */
export function resolverItemsAlegra(lineas: LineaFacturaPreview[], taxes: AlegraTax[]): ResultadoItemsAlegra {
  const items: AlegraInvoiceLineInput[] = []
  const avisos: AvisoBloqueante[] = []
  for (const l of lineas) {
    const impuesto = elegirImpuestoParaLinea(taxes, l.ivaPorcentaje)
    if (!impuesto) {
      avisos.push({
        motivo: "impuesto_sin_mapear",
        detalle:
          `El ítem "${l.nombre}" tiene IVA ${l.ivaPorcentaje}% y no hay un impuesto activo con ese porcentaje ` +
          "en la cuenta de Alegra. Revise los impuestos de la cuenta antes de emitir.",
      })
      continue
    }
    items.push({ alegraId: l.alegraItemId, quantity: l.cantidad, price: l.precioUnitario, tax: [{ id: impuesto.alegraId }] })
  }
  return { items, avisos }
}

/**
 * Total de una línea con IVA (lo que facturaría Alegra: `precioUnitario` es NETO — así lo
 * congela el checkout del Shop, ver `apps/clientes/src/db/schema.ts` — más el impuesto de la
 * propia línea). Mismo redondeo por línea que usa el Shop al calcular el pedido
 * (`cotizarItem`): subtotal → iva → total, cada paso redondeado a 2 decimales.
 */
function totalConIvaDeLinea(l: LineaFacturaPreview): number {
  const subtotal = round2(l.precioUnitario * l.cantidad)
  const iva = round2(subtotal * (l.ivaPorcentaje / 100))
  return round2(subtotal + iva)
}

/**
 * Diferencia, en valor absoluto, a partir de la cual el preview NO deja confirmar la emisión
 * por descuadre entre lo que facturaría Alegra y el total del pedido (con el envío, si se factura). En la
 * práctica `precioUnitario`/`ivaPorcentaje` de `order_items` ya son un espejo congelado de lo
 * que el Shop usó para calcular `orders.subtotal`/`orders.iva` (misma fórmula, mismo
 * redondeo), así que esto sólo dispara ante datos inconsistentes (ítem excluido por
 * `armarLineasFactura`, edición manual de la base, etc.), nunca en el camino feliz.
 */
const DIFERENCIA_TOTAL_MAXIMA = 1

// ───────────────────────── Bloqueo por condición de IVA ─────────────────────────

/** Salida que ofrecen todos los bloqueos: "Presupuesto X" no es fiscal y no exime el problema. */
const O_PRESUPUESTO_X = 'o elija la numeración "Presupuesto X" (no fiscal) si corresponde.'

/** Texto del bloqueo según el motivo de revisión que guardó el Shop (`motivo_revision`, 0010). */
const BLOQUEO_POR_MOTIVO: Record<string, string> = {
  documento_incompatible:
    'El pedido tiene el aviso "Documento incompatible con la condición de IVA". Corrija el documento del ' +
    `contacto en Alegra antes de emitir, ${O_PRESUPUESTO_X}`,
  condicion_iva_desconocida:
    'El pedido tiene el aviso "Condición de IVA no reconocida". Revise la condición de IVA del contacto ' +
    `en Alegra antes de emitir, ${O_PRESUPUESTO_X}`,
  facturacion_en_pedido:
    "Los datos de facturación que cargó el comprador no llegaron a Alegra. Cárguelos en el contacto " +
    `antes de emitir, ${O_PRESUPUESTO_X}`,
}

/** Motivos que son sólo un aviso para el operador: no impiden emitir. */
const MOTIVOS_QUE_NO_BLOQUEAN = new Set(["otra_lista_precios"])

/**
 * ¿Se puede emitir la factura? Bloquea si el pedido requiere revisión por un problema de los datos
 * fiscales del contacto (`requiereRevision` + `motivoRevision`), con el texto de ESE motivo.
 * "Cliente con otra lista de precios" es sólo un aviso: no bloquea. Un pedido con revisión pero
 * sin motivo (anterior a la 0010) bloquea con un texto genérico.
 *
 * Excepción (decisión de la usuaria, 2026-09-26, ver `sdd/admin-emitir-factura-pedido/decision-x-iva`
 * en engram): con la numeración "Presupuesto X" (`subDocumentType === "INVOICE_X"`, no fiscal)
 * SÍ se puede emitir aunque el pedido tenga el aviso. Para A/B/C el bloqueo sigue siempre. El
 * día que se decida ampliar la excepción a otro tipo no fiscal, esta es la ÚNICA condición a
 * tocar — el resto del flujo no cambia.
 */
export function puedeEmitir(
  pedido: Pick<PedidoRow, "requiereRevision" | "motivoRevision">,
  numeracion: Pick<AlegraNumberTemplate, "subDocumentType"> | null,
): { bloqueo: AvisoBloqueante | null } {
  if (!pedido.requiereRevision) return { bloqueo: null }
  const motivo = pedido.motivoRevision
  if (motivo && MOTIVOS_QUE_NO_BLOQUEAN.has(motivo)) return { bloqueo: null }
  if (numeracion?.subDocumentType === "INVOICE_X") return { bloqueo: null }
  if (motivo && Object.hasOwn(BLOQUEO_POR_MOTIVO, motivo)) {
    return { bloqueo: { motivo, detalle: BLOQUEO_POR_MOTIVO[motivo] } }
  }
  return {
    bloqueo: {
      motivo: "requiere_revision",
      detalle: `El pedido requiere revisión. Revise el contacto en Alegra antes de emitir, ${O_PRESUPUESTO_X}`,
    },
  }
}

// ───────────────────────── Preview completo ─────────────────────────

export interface PreviewEmisionFactura {
  lineas: LineaFacturaPreview[]
  /** Suma de las líneas con IVA (lo que facturaría Alegra), con la línea de envío si corresponde. */
  total: number
  /** `pedido.subtotal + pedido.iva` (+ `costo_envio` si se factura el envío), para comparar contra `total`. */
  totalPedido: number
  /** Numeraciones de factura activas de la cuenta (ya filtradas a `INVOICE_*` activas). */
  numeraciones: AlegraNumberTemplate[]
  numeracionSugeridaId: string | null
  contacto: { alegraId: string | null; esNuevo: boolean; nombre: string }
  /** Bloqueo por revisión del contacto (`puedeEmitir`, con la numeración sugerida). `null` = no bloquea. */
  bloqueo: AvisoBloqueante | null
  /** Otros avisos bloqueantes: ítems sin `alegra_item_id`, descuadre de total > $1. */
  avisos: AvisoBloqueante[]
}

export interface ResolverPreviewEmisionDeps {
  listNumberTemplates: () => Promise<AlegraNumberTemplate[]>
  findContactByIdentifier: (documento: string) => Promise<{ alegraId: string } | null>
  /** Para el aviso de línea sin impuesto mapeable (ver `resolverItemsAlegra`). */
  listTaxes: () => Promise<AlegraTax[]>
  /**
   * ¿El ítem de envío existe en la cuenta de Alegra que factura? Opcional: sin esta dependencia
   * no se chequea (franquicia con dos cuentas: el id del ítem es de una sola).
   */
  existeItemEnCuenta?: (alegraItemId: string) => Promise<boolean>
}

/**
 * Arma el preview completo de la emisión. Las llamadas a Alegra entran inyectadas (`deps`),
 * mismo patrón que `resolverFactura` en factura-vincular.ts, para poder testear sin red.
 *
 * NO escribe nada: ni en Alegra ni en la base. Sólo lee (`listNumberTemplates`,
 * `findContactByIdentifier`, ambas ya existentes en `alegra.ts`).
 */
export async function resolverPreviewEmision(
  pedido: PedidoRow,
  items: PedidoItemRow[],
  deps: ResolverPreviewEmisionDeps,
  opts: { cuenta?: { principal: boolean; slug: string } } = {},
): Promise<PreviewEmisionFactura> {
  const numeracionesCrudas = await deps.listNumberTemplates()
  const numeraciones = numeracionesCrudas.filter(
    (n) => n.status === "active" && n.subDocumentType.startsWith("INVOICE_"),
  )
  const numeracionSugeridaId = elegirNumeracionPorDefecto(numeraciones, { tieneCuit: tieneCuit(pedido) })
  const numeracionSugerida = numeraciones.find((n) => n.alegraId === numeracionSugeridaId) ?? null

  // `cliente_codigo` es el id del contacto en la cuenta del pedido (`cliente_cuenta`): en otra
  // cuenta no existe (o es otro cliente), así que se busca por documento (o se crea), nunca se
  // reutiliza ese id (design D6 de sucursales-igz-mdp, D8 de shop-contactos-alegra-mdp). Sin
  // cuenta explícita se factura con la principal.
  const clave = opts.cuenta ? claveCuenta(opts.cuenta) : CUENTA_CLAVE_PRINCIPAL
  let contactoAlegraId: string | null = codigoClienteEnCuenta(pedido, clave)
  let esNuevo = false
  if (!contactoAlegraId) {
    const documento = pedido.facturacionNroDoc?.trim()
    const encontrado = documento ? await deps.findContactByIdentifier(documento) : null
    if (encontrado) {
      contactoAlegraId = encontrado.alegraId
    } else {
      esNuevo = true
    }
  }
  const nombreContacto = pedido.facturacionRazonSocial?.trim() || pedido.contactoNombre

  const envio = envioParaFactura(pedido)
  const { lineas, avisos: avisosLineas } = armarLineasFactura(items, envio)
  const total = round2(lineas.reduce((acc, l) => acc + totalConIvaDeLinea(l), 0))
  const totalPedido = round2(num(pedido.subtotal) + num(pedido.iva) + (envio?.costo ?? 0))

  const taxes = await deps.listTaxes()
  const { avisos: avisosImpuestos } = resolverItemsAlegra(lineas, taxes)

  const avisos = [...avisosLineas, ...avisosImpuestos]
  if (envio?.itemId && deps.existeItemEnCuenta && !(await deps.existeItemEnCuenta(envio.itemId))) {
    avisos.push({
      motivo: "envio_item_invalido",
      detalle:
        `El ítem de envío configurado para la zona "${envio.zona}" no existe en la cuenta de Alegra con la que se factura. ` +
        "Revise el ítem de envío del método o elija la cuenta que lo tiene.",
    })
  }
  if (Math.abs(total - totalPedido) > DIFERENCIA_TOTAL_MAXIMA) {
    avisos.push({
      motivo: "diferencia_total",
      detalle:
        `El total a facturar ($${total.toFixed(2)}) difiere del total del pedido ` +
        `($${totalPedido.toFixed(2)}) en más de $${DIFERENCIA_TOTAL_MAXIMA}. Revise los ítems antes de emitir.`,
    })
  }

  const { bloqueo } = puedeEmitir(pedido, numeracionSugerida)

  return {
    lineas,
    total,
    totalPedido,
    numeraciones,
    numeracionSugeridaId,
    contacto: { alegraId: contactoAlegraId, esNuevo, nombre: nombreContacto },
    bloqueo,
    avisos,
  }
}

// ───────────────────────── Validación server-side de la numeración (rebanada C) ─────────────────────────

/**
 * ¿El `numberTemplateId` que mandó el navegador sigue siendo una numeración de factura activa?
 * El servidor NUNCA confía en el id que vino del preview: entre que se abrió y que se confirma
 * puede haberse dado de baja en Alegra, o directamente ser un id inventado. `numeraciones` tiene
 * que ser una lectura FRESCA de `listNumberTemplates` (con su caché de 60s, no un valor viejo
 * guardado en memoria del request anterior).
 */
export function validarNumeracionElegida(numberTemplateId: string, numeraciones: AlegraNumberTemplate[]): boolean {
  const encontrada = numeraciones.find((n) => n.alegraId === numberTemplateId)
  return !!encontrada && encontrada.status === "active" && encontrada.subDocumentType.startsWith("INVOICE_")
}
