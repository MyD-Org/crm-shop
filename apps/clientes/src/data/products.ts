import type { AtributosEstructurados } from "@/lib/catalogo-caracteristicas";
import type { CuotasProducto } from "@/lib/cuotas-sin-interes";
import type { OpcionCobro } from "@/lib/pagos/opciones-cobro";
import type { VentaSinStock } from "@/lib/venta-sin-stock";
import type { ProductStock } from "@myd-org/ui";

/** Un video de la ficha: `embed` es el reproductor sin cookies y `poster` su miniatura. */
export interface VideoProducto {
  id: string;
  embed: string;
  /** Miniatura en la proporción original del video (vertical en un Short). */
  poster: string;
  /** Miniatura clásica (4:3), por si la original no existe. */
  posterRespaldo: string;
}

/**
 * Foto de un producto, cargada en el overlay del CRM, con la URL ya compuesta
 * (el CRM guarda la key de R2, ver `FotoCrm` en src/db/crm.ts). Propia: este
 * archivo lo importan componentes cliente y no debe arrastrar el esquema de la
 * base.
 */
export interface ProductImage {
  url: string;
  /** Ancho original en px. */
  w: number;
  alt?: string;
}

/**
 * Forma de producto que renderiza el shop. Se construye a partir de un item de
 * Alegra en src/lib/catalog.ts — no hay catalogo hardcodeado.
 *
 * Los campos opcionales de marketing (oldPrice, discount, badge*) NO existen en
 * Alegra: son concepto del shop y hoy nadie los completa. Se mantienen en el
 * tipo para cuando exista esa capa (ver docs/arquitectura-integraciones.md).
 */
/**
 * Precio del producto con un medio de pago que tiene lista propia ("$X con <Medio>"). Sólo existe si
 * es MENOR que el de la lista por defecto (ver src/lib/medios-precio.ts).
 */
export interface PrecioMedio {
  slug: string;
  nombre: string;
  /** Neto (sin IVA) de la lista del medio. */
  price: number;
  /** Con IVA, si se conoce. */
  precioFinal?: number;
  /**
   * Forma de pago a la que corresponde el precio (change `listas-por-forma-de-pago`). Ausente = el
   * precio del medio, igual para todas sus formas.
   */
  forma?: OpcionCobro;
}

/** Precio en 1 pago (con IVA) de un medio sin cobro en línea, para el modal "Ver medios de pago". */
export interface PrecioOffline {
  slug: string;
  nombre: string;
  precioFinal: number;
}

/** Una fila de la tabla de especificaciones de la ficha. */
export interface EspecificacionProducto {
  etiqueta: string;
  valor: string;
}

/**
 * Resumen de un modelo con variantes para su card (flag `variantes-selector`): cuántas opciones tiene
 * y, SÓLO si los precios de sus variantes activas con precio difieren, el menor ("Desde $X"). Ver
 * `conResumenDeVariantes` en src/lib/catalog.ts.
 */
export interface ResumenVariantes {
  /** Opciones activas con precio (>= 2 para que haya selector). */
  cantidad: number;
  /** Menor precio exhibido (con IVA si se conoce) cuando los precios difieren. Ausente = todos iguales. */
  desde?: number;
  /**
   * Las primeras etiquetas de las opciones (orden natural, agotadas incluidas), hasta `MAX_ETIQUETAS_CARD`:
   * la card las muestra para que se vea qué opciones hay sin abrir nada. `cantidad` dice cuántas son en total.
   */
  etiquetas?: string[];
}

/** Una opción del selector de la ficha: la variante con su producto ya resuelto (precio, stock, fotos). */
export interface OpcionFicha {
  id: string;
  etiqueta: string;
  producto: Product;
}

/** El modelo de la ficha: las opciones del selector (>= 2) y cuál es la representante (canonical SEO). */
export interface GrupoFicha {
  representanteId: string;
  opciones: OpcionFicha[];
}

/** La campaña de precios que rige un producto (ver `Product.campania`). */
export interface CampaniaProducto {
  id: string;
  nombre: string;
  /** Texto del badge. */
  etiqueta: string;
  /** ISO; fin exclusivo (cuenta regresiva). */
  fin: string;
  /** La ficha dice «Hasta agotar stock» en vez del fin y sin cuenta regresiva. Ausente = con fecha. */
  hastaAgotarStock?: true;
  /** % de descuento contra el normal que se tacha. */
  pct: number;
  /** Límite de unidades de la regla; null = sin límite. */
  unidades: number | null;
  /** Unidades que quedan a precio de campaña; null = sin límite o sin contar. */
  quedan: number | null;
  /**
   * Precio NORMAL con IVA del medio destacado de las cards (transferencia): lo que se tacha cuando el
   * precio grande es el del medio (sección Promociones de la home). Ausente = sin medio destacado.
   */
  habitualMedio?: number;
  /**
   * Precio NORMAL con IVA de cada medio de la ficha (transferencia…), por slug y forma: lo que se
   * tacha y contra lo que se calcula el ahorro en el recuadro de la ficha, de la misma lista que el
   * precio grande y que el carrito. Ausente = sin medios de ficha.
   */
  habitualesMedios?: { slug: string; forma?: OpcionCobro; precioFinal: number }[];
}

/**
 * Descuento por cantidad que se anuncia (campaña con mínimo de unidades, 0109 del CRM): «Llevando
 * `minimo`, `pct` % de descuento». El precio que se muestra sigue siendo el de 1 unidad; el carrito
 * aplica el descuento al llegar al mínimo (se suman variantes, marca o categoría de la regla).
 */
export interface PorCantidadProducto {
  minimo: number;
  pct: number;
  /** Etiqueta de la campaña (la del badge). */
  etiqueta: string;
}

export interface Product {
  id: string;
  name: string;
  brand: string;
  /** Precio NETO (sin IVA) de la lista del visitante. Lo usan carrito y cotización. */
  price: number;
  /** Alícuota de IVA conocida del ítem. undefined = sin IVA persistido todavía. */
  ivaPorcentaje?: number;
  /**
   * Precio final con IVA para exhibir (ver src/lib/precio-final.ts). undefined
   * si no hay IVA conocido: se muestra `price` como siempre, sin neto.
   */
  precioFinal?: number;
  stock: ProductStock;
  /** Modalidad de venta sin stock; presente sólo con modalidad ACTIVA. `stock` sigue siendo el real. */
  ventaSinStock?: VentaSinStock;
  /** Unidades disponibles segun Alegra. undefined = item sin inventario. */
  stockQty?: number;
  /** `reference` en Alegra. */
  sku?: string;
  description?: string;
  /** Categoria del item en Alegra (itemCategory.name). */
  category?: string;
  /** Categoría asignada en el admin del CRM (la exacta, sin subárbol). undefined = sin clasificar. */
  categoriaPropiaId?: string;
  /**
   * Fotos del overlay del CRM (portada = [0]), ya filtradas a los hosts de
   * medios permitidos (ver src/lib/catalogo-medios.ts). undefined = sin fotos.
   */
  images?: ProductImage[];
  /**
   * Videos de YouTube del overlay del CRM, ya compuestos (embed sin cookies + poster). Se muestran
   * después de las fotos en la ficha; la card del catálogo los ignora. undefined = sin videos.
   */
  videos?: VideoProducto[];
  /** Ficha técnica (PDF) del overlay del CRM, ya compuesta. undefined = sin ficha. */
  fichaTecnicaUrl?: string;
  /**
   * Datos técnicos en tabla (potencia, base, temperatura de color…), desde los
   * atributos estructurados del CRM (`catalogo-caracteristicas.ts`). La ficha
   * los muestra sólo si llegan con contenido (y con el flag `busqueda-ia`).
   */
  especificaciones?: EspecificacionProducto[];
  /**
   * Atributos estructurados del CRM (`public.catalog_atributos`), sólo cuando la
   * consulta los pidió. Los usan los filtros del chat y la card `spec`.
   */
  atributosEstructurados?: AtributosEstructurados;
  /** Medio destacado en el catálogo ("$X con <Medio>" en cards). undefined = no corresponde. */
  precioMedio?: PrecioMedio;
  /** Medios de la ficha, en orden. Vacío/undefined = ninguno califica. */
  preciosMedios?: PrecioMedio[];
  /** Líneas por forma (débito/crédito) para el modal de medios de pago; independiente de la ficha. */
  preciosFormaModal?: PrecioMedio[];
  /** Medios sin cobro en línea (transferencia, efectivo…) con su precio, para el modal; independiente de la ficha. */
  preciosOfflineModal?: PrecioOffline[];
  /**
   * Cuotas sin interés del medio de cobro en línea (opciones ascendentes), con el total de la lista de
   * cada cantidad. Sólo con el flag `cuotas-cobro` y si hay condiciones (src/lib/cuotas-sin-interes.ts).
   */
  cuotasSinInteres?: CuotasProducto;
  oldPrice?: number;
  /**
   * Opción de una variante dentro de su modelo ("Blanco frío"), flag `variantes-selector`. Con ella la
   * línea del carrito/pedido se llama "Modelo / Opción" (`nombreDeLinea`). Ausente = producto suelto
   * o flag apagado.
   */
  opcion?: string;
  /**
   * Destacados (flag `variantes-selector`): los códigos elegidos a mano que cayeron en el grupo de
   * esta card (el de una variante que no es la representante). Sólo para ubicarla donde se la eligió.
   */
  codigosElegidos?: string[];
  /** Card de un modelo con variantes (flag `variantes-selector`). Ausente = producto suelto o flag apagado. */
  variantes?: ResumenVariantes;
  /** Ficha de un modelo con variantes (flag `variantes-selector`): las opciones del selector. */
  grupo?: GrupoFicha;
  /**
   * Estado del precio de la cuenta superpuesto en el navegador (ver `aplicarEstadoPrecio`):
   * "privado" = precio de su lista privada; "consulte" = sin precio en su lista; "pendiente" = el
   * overlay todavía no llegó (se muestra un marcador). Ausente = precio público.
   */
  precioCuenta?: "privado" | "consulte" | "pendiente";
  /**
   * El producto existe sólo en el Alegra de OTRA tienda (`en_cuenta = false`, change
   * `precios-desde-listas-alegra` E5): agotado y sin precio, no se puede comprar ni pedir aviso de
   * reingreso. `price` es 0 y no trae medios, cuotas, campaña ni modalidad sin stock. Ausente = en cuenta.
   */
  fueraDeCuenta?: true;
  /**
   * Campaña de precios que rige este producto (spec 2026-10-28-campanias-precios-design.md): `price`
   * y `precioFinal` ya son los de campaña y `oldPrice` es el normal de la misma lista (con IVA).
   * Ausente = precio normal. El % se muestra en el badge, en verde (nunca en `discount`).
   */
  campania?: CampaniaProducto;
  /** Descuento por cantidad que todavía no rige (se cobra en el carrito al llegar al mínimo). */
  porCantidad?: PorCantidadProducto;
  discount?: string;
  badgeTone?: "danger" | "info" | "warning" | "neutral";
  badgeText?: string;
}
