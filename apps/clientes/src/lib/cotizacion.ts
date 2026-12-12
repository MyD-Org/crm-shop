/**
 * Cotización del carrito. El único lugar donde se calcula un total.
 *
 * REGLA CENTRAL: el precio, el IVA y el stock los resuelve el SERVIDOR. El
 * navegador manda `{ id, qty }` y nada más: si el precio viaja desde el
 * cliente, el precio se edita desde el cliente.
 *
 * Fuente: el catálogo del CRM (vista `catalog_products_shop_cuenta`, filtrada por el
 * tenant y la cuenta de precios del Shop), con el stock menos lo reservado por los pedidos vivos del
 * Shop (ver `stock-disponible.ts`). El IVA es el de la vista (la suma de los
 * impuestos del ítem en Alegra). Los precios que valen son los que publica la
 * tienda: el carrito, el checkout y el pedido usan el
 * mismo número, en una sola consulta y sin llamadas a Alegra (decisión
 * 2026-09-23). Antes era una llamada a Alegra por línea en cada cambio de
 * cantidad: lento, y un riesgo para el rate limit de la cuenta.
 *
 * SOLO servidor: usa la DB.
 */

import { quedanParaEntradas } from "./campanias/unidades";
import { totalizar } from "./cotizacion-totales";
import type { CuponAplicado, CuponError } from "./cupones/tipos";
import { frasePrecio } from "./promociones/promo";
import { mapCampanias, resolverPrecioVigente, type ContextoCampania, type EntradaCampania } from "./campanias/precio";
import type { CampaniaActiva } from "./campanias/vigentes";
import { and, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { stockReservado } from "@/db/schema";
import { crmCatalogo, crmCategoriasAlegra, crmOverlay } from "@/db/crm";
import {
  ivaDeItem,
  mapPrecios,
  marcaDeCustomFields,
  resolverPrecio,
  type AlegraItem,
} from "./alegra";
import { esIdProducto } from "./id-producto";
import { activoSql, estadoSql, joinReserva, preciosSql, stockSql } from "./stock-disponible";
import { stockSucursalSql, visibleEnSucursalSql } from "./stock-sucursal";
import type { ContextoDisponibilidad } from "./disponibilidad-contexto";
import { enTenantCatalogo, joinCategoriasAlegra } from "./catalogo-fuente";
import { shopCuentaPrecios } from "./cuenta-alegra";
import { joinOverlay, nombreExhibidoAgrupadoSql, nombreExhibidoSql } from "./nombre-exhibido";
import { nombreConOpcion } from "./nombre-linea";
import type { EntregaTipo } from "./envio";
import { preciosPrivados } from "./precios-privados-repo";
import { MAX_LINEAS, QTY_MAX } from "./carrito-cliente";
import {
  flujoDelPedido,
  lineaAPedido,
  modalidadPorId,
  type FlujoPedido,
  type VentaSinStock,
} from "./venta-sin-stock";
import { modalidadesActivas } from "./venta-sin-stock-repo";
import type { ElegirTexto } from "./registro";

/** Lo único que el cliente tiene derecho a elegir. */
export interface LineaPedida {
  id: string;
  qty: number;
}

export type ProblemaLinea =
  | "no_encontrado"
  | "inactivo"
  | "sin_stock"
  | "stock_insuficiente"
  | "sin_precio"
  /** Campaña de precios con límite: se pidieron más unidades de las que quedan a precio de campaña. */
  | "unidades_campania";

export interface LineaCotizada {
  id: string;
  code: string | null;
  name: string;
  brand: string;
  qty: number;
  /** Unitario SIN IVA. */
  precioUnitario: number;
  ivaPorcentaje: number;
  subtotal: number;
  iva: number;
  total: number;
  /** null = ítem no inventariable (servicio): siempre disponible. */
  stockDisponible: number | null;
  /**
   * true = el comprador tiene lista privada y este producto no tiene precio en ella ("Consulte"):
   * la línea no se puede agregar al carrito ni confirmar (siempre acompaña a `problema: "sin_precio"`).
   */
  sinPrecio?: boolean;
  problema?: ProblemaLinea;
  /** Texto listo para mostrar cuando hay `problema`. */
  detalle?: string;
  /**
   * Venta sin stock: la línea va "a pedido" con esta modalidad (activa). Nunca lleva `problema` y
   * suma en los totales. Sin el `nombre` interno.
   */
  ventaSinStock?: VentaSinStock;
  /**
   * El producto tiene una modalidad activa, aunque la línea tenga stock: la cantidad no se topea
   * con el stock (ver `topeCantidad`).
   */
  aceptaSinStock?: true;
  /**
   * Campaña de precios que rige la línea (spec 2026-10-28-campanias-precios-design.md): el unitario
   * NORMAL sin IVA que se tacha, la campaña, su regla (para contar unidades) y su etiqueta. Ausentes =
   * precio normal.
   */
  precioNormal?: number;
  campaniaId?: string;
  campaniaReglaId?: string;
  campaniaEtiqueta?: string;
  /**
   * Descuento por cantidad que la línea todavía no alcanza (0109 del CRM): «Llevando `minimo`, `pct` %
   * off; faltan `faltan`». Las unidades se suman entre las líneas de la misma regla.
   */
  porCantidad?: { minimo: number; pct: number; faltan: number };
  /** Unitario sin IVA ANTES del cupón (sólo en las líneas que el cupón alcanzó). */
  precioSinCupon?: number;
}

/** Detalles de línea con trato (versión de usted: la que arma `cotizar`, que no conoce la marca). */
export const DETALLE_SIN_PRECIO_CUENTA = "Este producto no tiene precio para su cuenta. Consúltenos.";
export const DETALLE_SIN_PRECIO = "Este producto no tiene precio publicado. Consúltenos.";

/** El `detalle` de una línea con el trato de la marca (`lib/registro.ts`); los neutros quedan igual. */
export function detalleConTrato(detalle: string, r: ElegirTexto): string {
  if (detalle === DETALLE_SIN_PRECIO_CUENTA) return r(detalle, "Este producto no tiene precio para tu cuenta. Consultanos.");
  if (detalle === DETALLE_SIN_PRECIO) return r(detalle, "Este producto no tiene precio publicado. Consultanos.");
  return detalle;
}

/**
 * La cotización con los `detalle` de sus líneas en el trato de la marca. La llaman las rutas que se
 * la devuelven al comprador (el carrito y el checkout la muestran tal cual).
 */
export function cotizacionConTrato<C extends { lineas: LineaCotizada[] }>(c: C, r: ElegirTexto): C {
  return { ...c, lineas: c.lineas.map((l) => (l.detalle ? { ...l, detalle: detalleConTrato(l.detalle, r) } : l)) };
}

export interface Cotizacion {
  lineas: LineaCotizada[];
  subtotal: number;
  iva: number;
  costoEnvio: number;
  total: number;
  /** true si alguna línea tiene `problema`: bloquea la confirmación. */
  hayProblemas: boolean;
  /** true si el comprador cotizó con una lista privada (cuenta corriente con lista enlazada). */
  listaPrivada: boolean;
  /** `a_confirmar` si alguna línea va a pedido con una modalidad a confirmar (`flujoDelPedido`). */
  flujo: FlujoPedido;
  /** Cupón aplicado (`aplicarCupon`, `cupones/reglas.ts`); ausente o null = sin cupón. */
  cupon?: CuponAplicado | null;
  /** Por qué no se aplicó el cupón ingresado. No bloquea: el pedido se confirma sin él. */
  cuponError?: CuponError | null;
}

// Máximo de unidades por línea y techo de líneas por pedido: los mismos del
// carrito, definidos en el módulo puro (este importa la base). MAX_LINEAS se
// re-exporta porque lo importan las rutas de pedidos y de cotizar.
export { MAX_LINEAS };

const redondear = (n: number) => Math.round(n * 100) / 100;


/**
 * Normaliza y deduplica lo que llegó del browser. Se hace ANTES de consultar
 * para no gastar consultas en basura, y porque dos líneas del mismo id
 * romperían la validación de stock (cada una pasaría por separado).
 */
export function normalizarLineas(raw: unknown): LineaPedida[] {
  if (!Array.isArray(raw)) return [];
  const porId = new Map<string, number>();

  for (const item of raw) {
    const id = String((item as LineaPedida)?.id ?? "").trim();
    const qty = Math.floor(Number((item as LineaPedida)?.qty));
    // Id numérico o de cuenta secundaria (`mdp:12`): ver esIdProducto.
    if (!esIdProducto(id) || !Number.isFinite(qty) || qty <= 0) continue;
    porId.set(id, Math.min((porId.get(id) ?? 0) + qty, QTY_MAX));
  }

  return [...porId.entries()]
    .slice(0, MAX_LINEAS)
    .map(([id, qty]) => ({ id, qty }));
}

/** Corre `fn` sobre `items` con paralelismo acotado, preservando el orden. */
function lineaRota(
  pedida: LineaPedida,
  problema: ProblemaLinea,
  detalle: string,
): LineaCotizada {
  return {
    id: pedida.id,
    code: null,
    name: "Producto no disponible",
    brand: "",
    qty: pedida.qty,
    precioUnitario: 0,
    ivaPorcentaje: 0,
    subtotal: 0,
    iva: 0,
    total: 0,
    stockDisponible: 0,
    problema,
    detalle,
  };
}

/**
 * Ítem a cotizar: el de Alegra más las campañas materializadas por el CRM (`campanias_online`) y, si
 * el producto sólo existe en el Alegra de otra tienda, `fueraDeCuenta` (E5: sin stock, no comprable).
 */
export type ItemCotizable = AlegraItem & { campanias?: EntradaCampania[]; fueraDeCuenta?: true };

/** Las campañas activas al cotizar, con su etiqueta (para la línea) y las unidades que quedan. */
export type ContextoCotizacionCampania = ContextoCampania & { etiquetas?: ReadonlyMap<string, string> };

/**
 * Línea de un producto fuera de la cuenta de precios (E5): sin precio, sin stock, sin campaña. Un
 * producto inactivo sigue diciendo que ya no está disponible.
 */
function cotizarFueraDeCuenta(pedida: LineaPedida, item: ItemCotizable): LineaCotizada {
  const categoria = item.itemCategory as { name?: string } | undefined;
  const inactivo = item.status === "inactive";
  return {
    id: item.id,
    code: item.reference || null,
    name: item.name,
    brand: marcaDeCustomFields(item.customFields) || categoria?.name || "",
    qty: pedida.qty,
    precioUnitario: 0,
    ivaPorcentaje: ivaDeItem(item),
    subtotal: 0,
    iva: 0,
    total: 0,
    stockDisponible: 0,
    problema: inactivo ? "inactivo" : "sin_stock",
    detalle: inactivo ? "Este producto ya no está disponible." : "Sin stock por el momento.",
  };
}

export function cotizarItem(
  pedida: LineaPedida,
  item: ItemCotizable,
  /**
   * Lista del medio de pago elegido (la resuelve el servidor desde el slug, ver `lista-medio.ts`).
   * Se ignora si el comprador tiene lista privada.
   */
  idListaMedio?: string,
  /**
   * Precio NETO del producto en la lista privada del comprador. `undefined` = el comprador no tiene
   * lista privada (rige el público o el del medio). `null` = la tiene pero este producto no tiene
   * precio en ella: queda `sin_precio` ("Consulte") y NUNCA cae al precio público. Un precio privado
   * se cobra tal cual aunque sea mayor que el público.
   */
  precioPrivado?: number | null,
  /**
   * Modalidad de venta sin stock ACTIVA del producto. `aPedido` = lo que decidió el motor de
   * disponibilidad por sucursal (flag `disponibilidad-sucursal`); ausente = se decide con el stock
   * de la línea (`lineaAPedido`).
   */
  venta?: { modalidad: VentaSinStock; aPedido?: boolean },
  /**
   * Campañas activas (la MISMA regla que la exhibición, `resolverPrecioVigente`). Ausente = precio
   * normal. Con lista privada rige el menor entre su privado y el de campaña de la lista general.
   */
  campanias?: ContextoCotizacionCampania,
): LineaCotizada {
  // Fuera de la cuenta de precios de esta tienda (E5): ni precio (tampoco el privado), ni campaña,
  // ni venta sin stock. La línea queda `sin_stock` (abajo) y el pedido no se crea.
  if (item.fueraDeCuenta === true) return cotizarFueraDeCuenta(pedida, item);
  const categoria = item.itemCategory as { name?: string } | undefined;
  const conListaPrivada = precioPrivado !== undefined;
  const vigente =
    campanias && Array.isArray(item.price)
      ? resolverPrecioVigente(item.price, item.campanias, campanias, {
          idListaMedio,
          ...(conListaPrivada ? { precioPrivado } : {}),
        })
      : null;
  const precioUnitario = redondear(
    vigente ? vigente.precio : conListaPrivada ? (precioPrivado ?? 0) : resolverPrecio(item, idListaMedio),
  );
  const ivaPorcentaje = ivaDeItem(item);
  const disponible = item.inventory?.availableQuantity;
  const stockDisponible = disponible == null ? null : Number(disponible);

  const subtotal = redondear(precioUnitario * pedida.qty);
  const iva = redondear(subtotal * (ivaPorcentaje / 100));

  const linea: LineaCotizada = {
    id: item.id,
    code: item.reference || null,
    name: item.name,
    brand: marcaDeCustomFields(item.customFields) || categoria?.name || "",
    qty: pedida.qty,
    precioUnitario,
    ivaPorcentaje,
    subtotal,
    iva,
    total: redondear(subtotal + iva),
    stockDisponible,
    ...(vigente?.campania
      ? {
          precioNormal: redondear(vigente.normal),
          campaniaId: vigente.campania.id,
          campaniaReglaId: vigente.campania.reglaId,
          ...(campanias?.etiquetas?.get(vigente.campania.id) ? { campaniaEtiqueta: campanias.etiquetas.get(vigente.campania.id) } : {}),
        }
      : {}),
    ...(vigente?.porCantidad
      ? { porCantidad: { minimo: vigente.porCantidad.minimo, pct: vigente.porCantidad.pct, faltan: vigente.porCantidad.faltan } }
      : {}),
  };

  if (item.status === "inactive") {
    linea.problema = "inactivo";
    linea.detalle = "Este producto ya no está disponible.";
  } else if (conListaPrivada && !(precioUnitario > 0)) {
    linea.problema = "sin_precio";
    linea.sinPrecio = true;
    linea.detalle = DETALLE_SIN_PRECIO_CUENTA;
  } else if (precioUnitario <= 0) {
    // Precio 0 no es "gratis": es un ítem sin precio cargado en la lista.
    linea.problema = "sin_precio";
    linea.detalle = DETALLE_SIN_PRECIO;
  } else {
    if (venta) linea.aceptaSinStock = true;
    const aPedido = venta
      ? (venta.aPedido ?? lineaAPedido({ stockDisponible, qty: pedida.qty, modalidad: venta.modalidad }))
      : false;
    if (venta && aPedido) {
      // La línea entera va a pedido (no se parte): sin problema, suma en los totales.
      linea.ventaSinStock = venta.modalidad;
    } else if (stockDisponible !== null && stockDisponible <= 0) {
      linea.problema = "sin_stock";
      linea.detalle = "Sin stock por el momento.";
    } else if (stockDisponible !== null && stockDisponible < pedida.qty) {
      linea.problema = "stock_insuficiente";
      linea.detalle = `Quedan ${stockDisponible} unidades disponibles.`;
    }
  }

  return linea;
}

/** Columnas del espejo del CRM (`catalog_products_shop_cuenta`) que hacen falta para cotizar una línea. */
export interface FilaEspejo {
  alegraId: string;
  name: string;
  code: string | null;
  brand: string | null;
  prices: unknown;
  stock: string | null;
  ivaPorcentaje: string | null;
  status: string;
  categoryName: string | null;
  /** false = el admin pidió no exhibir la marca. null/ausente = sin overlay ⇒ se muestra. */
  mostrarMarca?: boolean | null;
  /**
   * Flag `variantes-selector`: la opción de la variante y su grupo. Con ambos, el ítem se llama
   * "Modelo / Opción" (ver `nombreConOpcion`), que es el nombre que queda en el pedido.
   */
  etiqueta?: string | null;
  grupoId?: string | null;
  /**
   * `catalog_overlay.modalidad_sin_stock_id` (del ancla con `agrupar`). Sólo se lee con alguna
   * modalidad activa: sin la migración del CRM la columna no existe.
   */
  modalidadId?: string | null;
  /** Campañas de precios del CRM (0095), crudas: ver `mapCampanias`. Ausente = ninguna. */
  campanias?: unknown;
  /** 0112: false = el producto sólo existe en otra cuenta de Alegra (E5). Ausente = en cuenta. */
  enCuenta?: boolean | null;
}

/**
 * Fila del espejo con la forma de un ítem de Alegra, que es lo que calcula
 * `cotizarItem`.
 *
 * - IVA null en el espejo → sin `tax`, y `ivaDeItem` cae a `IVA_DEFAULT`.
 * - Stock null → ítem no inventariable (siempre disponible).
 * - Precios: pasan por `mapPrecios` porque vienen crudos del CRM (ids
 *   numéricos).
 */
export function itemDesdeEspejo(fila: FilaEspejo): ItemCotizable {
  // Con la marca apagada tampoco va la categoría: `cotizarItem` la usa de fallback de la marca.
  const conMarca = fila.mostrarMarca !== false;
  return {
    id: fila.alegraId,
    name: fila.grupoId ? nombreConOpcion(fila.name, fila.etiqueta) : fila.name,
    reference: fila.code ?? undefined,
    status: fila.status === "active" ? "active" : "inactive",
    price: mapPrecios(fila.prices),
    tax:
      fila.ivaPorcentaje != null
        ? [{ percentage: Number(fila.ivaPorcentaje) }]
        : undefined,
    inventory:
      fila.stock != null ? { availableQuantity: Number(fila.stock) } : undefined,
    customFields: conMarca && fila.brand ? [{ name: "Marca", value: fila.brand }] : undefined,
    itemCategory: conMarca && fila.categoryName ? { name: fila.categoryName } : undefined,
    ...(fila.campanias != null ? { campanias: mapCampanias(fila.campanias) } : {}),
    ...(fila.enCuenta === false ? { fueraDeCuenta: true as const } : {}),
  };
}

/**
 * Una consulta para todas las líneas. Si la base falla, tira: no hay total.
 *
 * Stock, precios y estado salen de la misma vista del CRM que usan el catálogo
 * y la ficha, con la reserva ya descontada: lo que el
 * visitante vio es lo que se cotiza, y `POST /api/pedidos` valida y calcula con
 * esta misma cotización (y revalida el disponible dentro de la transacción del
 * pedido, ver `crearPedido`).
 *
 * Cada ítem viene con su modalidad de venta sin stock ACTIVA, si tiene: la columna del overlay sólo
 * se nombra con alguna modalidad activa (lectura tolerante, como el catálogo).
 */
async function leerEspejo(
  ids: string[],
  disp?: ContextoDisponibilidad,
  soloVisibles = false,
  /**
   * Flag `variantes-selector`: el overlay (visibilidad, marca, nombre) es el del ancla del grupo. No
   * filtra por representante: la variante que está en el carrito se cotiza siempre.
   */
  agrupar = false,
): Promise<Map<string, { item: ItemCotizable; modalidad?: VentaSinStock }>> {
  if (ids.length === 0) return new Map();
  const modalidades = await modalidadesActivas();
  const filas: FilaEspejo[] = await getDb()
    .select({
      alegraId: crmCatalogo.alegraId,
      // El mismo nombre que el catálogo y el carrito (ver nombre-exhibido.ts).
      name: agrupar ? nombreExhibidoAgrupadoSql : nombreExhibidoSql,
      code: crmCatalogo.code,
      brand: crmCatalogo.brand,
      prices: preciosSql,
      // Con `disp` (flag `disponibilidad-sucursal`): el mejor disponible entre las sucursales que
      // cuentan; y un producto oculto en todas las sucursales que lo servirían queda "inactivo".
      // La decisión por modalidad (retiro en un local, respaldo) la toma `asignarSucursal`.
      stock: disp ? stockSucursalSql(disp) : stockSql,
      ivaPorcentaje: crmCatalogo.ivaPorcentaje,
      // Con `soloVisibles` (flag `catalogo-solo-visibles`) un producto despublicado en el overlay
      // del CRM también queda "inactivo": mismo criterio que el catálogo (`visible = true`, sin
      // fila de overlay = oculto), para que un carrito viejo no lo compre.
      status:
        disp || soloVisibles
          ? sql<string>`(case when ${activoSql}${
              disp ? sql` and ${visibleEnSucursalSql(disp)}` : sql``
            }${soloVisibles ? sql` and coalesce(${crmOverlay.visible}, false)` : sql``} then 'active' else 'inactive' end)`
          : estadoSql,
      categoryName: crmCategoriasAlegra.name,
      mostrarMarca: crmOverlay.mostrarMarca,
      // Con el flag: la opción de la variante, para nombrar la línea "Modelo / Opción".
      ...(agrupar ? { etiqueta: crmCatalogo.etiqueta, grupoId: crmCatalogo.grupoId } : {}),
      // Última: con `agrupar`, `joinOverlay` trae el overlay del ancla, y la modalidad es la suya.
      ...(modalidades.length ? { modalidadId: crmOverlay.modalidadSinStockId } : {}),
      // Campañas de precios (0095): al final, como en el catálogo.
      campanias: crmCatalogo.campaniasOnline,
      // E5: producto fuera de la cuenta de precios ⇒ línea sin stock.
      enCuenta: crmCatalogo.enCuenta,
    })
    .from(crmCatalogo)
    .leftJoin(crmCategoriasAlegra, joinCategoriasAlegra())
    .leftJoin(stockReservado, joinReserva())
    .leftJoin(crmOverlay, joinOverlay(agrupar))
    .where(and(enTenantCatalogo(shopCuentaPrecios()), inArray(crmCatalogo.alegraId, ids)));
  return new Map(
    filas.map((f) => [
      f.alegraId,
      {
        item: itemDesdeEspejo(f),
        modalidad: f.enCuenta === false ? undefined : modalidadPorId(modalidades, f.modalidadId),
      },
    ]),
  );
}

/**
 * Unidades pedidas por regla de campaña CON mínimo de unidades (de las campañas activas): la suma de
 * las líneas cuyo producto trae esa regla. Una misma regla alcanza a variantes, marca o categoría.
 */
export function cantidadesPorRegla(
  pedidas: readonly LineaPedida[],
  items: ReadonlyMap<string, { item: ItemCotizable }>,
  activas: ReadonlySet<string>,
): Map<string, number> {
  const out = new Map<string, number>();
  for (const p of pedidas) {
    const reglas = new Set(
      (items.get(p.id)?.item.campanias ?? []).filter((e) => activas.has(e.id) && e.minimo != null && e.minimo > 1).map((e) => e.reglaId),
    );
    for (const r of reglas) out.set(r, (out.get(r) ?? 0) + p.qty);
  }
  return out;
}

/**
 * Cotiza el carrito con los precios, el IVA y el stock del espejo.
 *
 * Nunca tira si un ítem falla: devuelve la línea marcada con `problema` para
 * que el checkout pueda decir QUÉ producto es el que traba el pedido. Si falla
 * la base sí tira: sin datos no hay total.
 */
export async function cotizar(
  pedidas: LineaPedida[],
  opts: {
    /**
     * Lista PRIVADA del comprador (`listaPrivadaDelComprador()`, siempre resuelta en el servidor).
     * Si viene, manda sobre la lista del medio y sobre cuotas: se cotiza a su precio neto.
     */
    idListaPrivada?: string | null;
    /** Lista del medio de pago elegido. Se ignora con `idListaPrivada`. */
    idListaMedio?: string;
    entregaTipo?: EntregaTipo;
    /**
     * Flag `disponibilidad-sucursal`: contexto para cotizar el stock por sucursal. Se pasa el de la
     * UNIÓN (`contarEn` = todas las activas): la cotización es permisiva y la decisión definitiva
     * (retiro en un local, respaldo) la toma `asignarSucursal` al crear el pedido.
     */
    disp?: ContextoDisponibilidad;
    /** Flag `catalogo-solo-visibles`: los productos despublicados en el overlay no se pueden comprar. */
    soloVisibles?: boolean;
    /** Flag `variantes-selector`: overlay del ancla del grupo (ver `leerEspejo`). Ausente = apagado. */
    agrupar?: boolean;
    /**
     * Flag `disponibilidad-sucursal`: ids que el motor dejó "por pedido" para la entrega elegida
     * (`idsAPedido`). Con él, una línea con modalidad activa va a pedido sii su id está acá (el stock
     * de la unión no decide). Ausente = decide `lineaAPedido` con el stock de la línea.
     */
    aPedido?: ReadonlySet<string>;
    /**
     * Campañas de precios activas en el instante que se cotiza: `campaniasActivasEn(new Date())` para
     * el carrito y el pedido nuevo, o con la fecha de creación al recotizar un pedido ya creado
     * (decisión C). Ausente o vacío = precio normal.
     */
    campanias?: readonly CampaniaActiva[];
    /** Recotizar un pedido existente: sus propias unidades no cuentan contra el límite de una campaña. */
    excluirPedidoId?: string;
    /**
     * Costo del envío por zona (change `envio-por-zona-con-tarifa`, flag `envio-por-zona`): recibe el
     * subtotal SIN IVA de esta cotización y devuelve lo que se suma al total (con IVA). UN solo punto de
     * entrada: carrito, totales por opción, cuotas y pedido lo heredan por `opcionesCotizar`. Ausente =
     * el envío no se cobra online (0), como siempre.
     */
    costoEnvioPara?: (subtotalSinIva: number) => number;
  } = {},
): Promise<Cotizacion> {
  const items = await leerEspejo(
    pedidas.map((p) => p.id),
    opts.disp,
    opts.soloVisibles,
    opts.agrupar,
  );
  // Una sola lectura de la vista privada para todas las líneas (nunca desde caché compartida).
  const privados = opts.idListaPrivada
    ? await preciosPrivados(opts.idListaPrivada, pedidas.map((p) => p.id))
    : undefined;
  const activas = new Set((opts.campanias ?? []).map((c) => c.id));
  // Límite de unidades: lo que queda de cada regla con límite (agotada = precio normal). Al recotizar un
  // pedido existente, sus propias unidades no cuentan.
  const quedan = activas.size
    ? await quedanParaEntradas(getDb(), [...items.values()].map((i) => i.item.campanias), activas, opts.excluirPedidoId)
    : undefined;
  // Descuento por cantidad: unidades del carrito por regla con mínimo (variantes, marca o categoría
  // se suman). Es lo único que `resolverPrecioVigente` no puede saber de una línea sola.
  const cantidades = activas.size ? cantidadesPorRegla(pedidas, items, activas) : undefined;
  const campanias: ContextoCotizacionCampania | undefined = opts.campanias?.length
    ? {
        activas,
        ...(quedan?.size ? { quedan } : {}),
        ...(cantidades?.size ? { cantidades } : {}),
        etiquetas: new Map(opts.campanias.map((c) => [c.id, c.etiqueta])),
      }
    : undefined;
  const lineas = pedidas.map((pedida) => {
    const leido = items.get(pedida.id);
    if (!leido) return lineaRota(pedida, "no_encontrado", "Este producto ya no existe.");
    const { item, modalidad } = leido;
    return cotizarItem(
      pedida,
      item,
      opts.idListaMedio,
      privados ? (privados.get(pedida.id) ?? null) : undefined,
      modalidad
        ? { modalidad, ...(opts.aPedido ? { aPedido: opts.aPedido.has(pedida.id) } : {}) }
        : undefined,
      campanias,
    );
  });
  if (quedan?.size) marcarExcesoDeUnidades(lineas, quedan);

  const sinEnvio = totalizar(lineas, 0);
  const costo = opts.costoEnvioPara ? opts.costoEnvioPara(sinEnvio.subtotal) : 0;
  return {
    lineas,
    ...(costo > 0 ? totalizar(lineas, costo) : sinEnvio),
    listaPrivada: Boolean(opts.idListaPrivada),
    flujo: flujoDelPedido(lineas),
  };
}

/**
 * Límite de unidades de una campaña: si las líneas de una regla (las variantes de un modelo la
 * comparten) piden más de lo que queda a precio de campaña, se marcan con `unidades_campania` y el
 * pedido no se puede confirmar hasta bajar la cantidad (no se parte la línea en dos precios).
 */
function marcarExcesoDeUnidades(lineas: LineaCotizada[], quedan: ReadonlyMap<string, number>): void {
  const porRegla = new Map<string, LineaCotizada[]>();
  for (const l of lineas) {
    if (l.problema || !l.campaniaReglaId || !quedan.has(l.campaniaReglaId)) continue;
    porRegla.set(l.campaniaReglaId, [...(porRegla.get(l.campaniaReglaId) ?? []), l]);
  }
  for (const [regla, del] of porRegla) {
    const q = quedan.get(regla)!;
    if (del.reduce((a, l) => a + l.qty, 0) <= q) continue;
    const etiqueta = del[0].campaniaEtiqueta ? frasePrecio(del[0].campaniaEtiqueta) : "precio de campaña";
    const texto = `${q === 1 ? "Queda 1 unidad" : `Quedan ${q} unidades`} a ${etiqueta}. Reduzca la cantidad para mantener el precio.`;
    for (const l of del) {
      l.problema = "unidades_campania";
      l.detalle = texto;
    }
  }
}

/**
 * La cotización de un pedido que YA reserva sus unidades (cambio de medio de pago): el disponible que
 * lee `cotizar` ya descuenta la reserva de ese mismo pedido, así que un "sin stock" o "stock
 * insuficiente" sería falso. Se descartan esos dos problemas (las cantidades no cambian) y los totales
 * se rehacen con todas las líneas; el resto de los problemas (inactivo, inexistente, sin precio) siguen
 * bloqueando.
 */
export function ignorarProblemasDeStock(c: Cotizacion): Cotizacion {
  const lineas = c.lineas.map((l): LineaCotizada => {
    if (l.problema !== "sin_stock" && l.problema !== "stock_insuficiente") return l;
    const resto = { ...l };
    delete resto.problema;
    delete resto.detalle;
    return resto;
  });
  return { ...c, lineas, ...totalizar(lineas, c.costoEnvio) };
}
