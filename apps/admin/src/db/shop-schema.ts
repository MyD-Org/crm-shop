import type { ReglaAplicada } from "@/lib/sucursales-zona"
import type { VentaSinStockLinea } from "@/lib/pedido-venta-sin-stock"
import { boolean, date, integer, jsonb, numeric, pgSchema, text, timestamp, uuid } from "drizzle-orm/pg-core"

// ─────────────────────────────────────────────────────────────────────────────────────────
// PROHIBIDO importar o re-exportar este archivo desde `src/db/schema.ts`.
//
// `drizzle.config.ts` del CRM apunta a ESE único archivo. Si estas tablas llegaran ahí,
// `drizzle-kit generate` emitiría `CREATE SCHEMA "shop"` / `CREATE TABLE "shop"."orders"` en
// una migración del CRM, y las dos apps pasarían a pelearse por el mismo DDL.
// El dueño del DDL del esquema `shop` es el Shop: `apps/clientes/drizzle`.
// Lo vigila `shop-schema-fuera-de-drizzle-kit.test.ts`.
// ─────────────────────────────────────────────────────────────────────────────────────────
//
// Qué es: un SUBCONJUNTO de `shop.orders` y `shop.order_items` (las columnas que el CRM lee o
// escribe), declarado a mano con nombres y tipos IDÉNTICOS a `apps/clientes/src/db/schema.ts`.
// No se importa el schema del Shop porque cada app tiene su propio `node_modules` (dos copias
// de drizzle-orm) y su propio Root Directory en Vercel.
//
// Cómo se evita la deriva: `test/integration/shop-schema-contrato.integration.test.ts` aplica
// las migraciones REALES del Shop a la base de test y compara cada columna declarada acá
// (existencia, tipo, nulabilidad) contra `information_schema`. También exige que acá estén
// todas las columnas NOT NULL sin default, para que los seeds de los tests puedan insertar.
//
// Se usa con el mismo `getDb()` de siempre y SÓLO con el core builder
// (`db.select().from(shopOrders)`): el nombre calificado `"shop"."orders"` sale de la propia
// tabla, así que no depende del `search_path` ni del objeto `schema` del cliente.

export const shop = pgSchema("shop")

/** Lo que el CRM lee de `shop.orders.cupon` (CuponPedido del Shop, src/lib/cupones/tipos.ts). */
export interface CuponPedidoShop {
  codigoId: string
  codigo: string
  promocionId: string
  nombre: string
  pct: number | null
  envioGratis: boolean
  descuento: number
}

export const shopOrders = shop.table("orders", {
  id: uuid("id").primaryKey().defaultRandom(),
  // GENERATED ALWAYS en la base: el CRM nunca lo escribe. Se declara como identity (y no como
  // integer pelado) para que el tipo del insert NO lo pida y drizzle mande DEFAULT; con un
  // valor explícito Postgres rechaza el insert.
  numero: integer("numero").notNull().generatedAlwaysAsIdentity(),
  // Slug de `public.tenants.id`. TODA consulta del CRM filtra por esta columna.
  tenantId: text("tenant_id").notNull(),

  // --- Cliente (snapshot al momento de comprar) ---
  clerkUserId: text("clerk_user_id"),
  clienteCodigo: text("cliente_codigo"),
  // Cuenta de Alegra del despliegue donde se hizo el pedido (0048 del Shop): 'principal' o el
  // slug de la secundaria. `cliente_codigo` es un id de ESA cuenta (ver pedido-cliente-cuenta.ts).
  clienteCuenta: text("cliente_cuenta").notNull().default("principal"),
  clienteRazonSocial: text("cliente_razon_social"),
  clienteCuit: text("cliente_cuit"),
  clienteEmail: text("cliente_email"),

  // --- Contacto del pedido ---
  contactoNombre: text("contacto_nombre").notNull(),
  contactoTelefono: text("contacto_telefono").notNull(),

  // --- Entrega ---
  entregaTipo: text("entrega_tipo").notNull(), // 'retiro' | 'envio'
  // Origin del Shop donde se hizo el pedido (0044 del Shop); NULL = pedidos viejos. Define a qué
  // dominio apuntan los mails del pedido.
  sitioOrigen: text("sitio_origen"),
  // Pedido hecho como invitado, sin cuenta (0045 del Shop). Los mails de estado del pedido de un
  // invitado llevan «Pagar su pedido» en vez del link fijo a Mi cuenta (cuando clerk_user_id y
  // cliente_codigo siguen NULL). `aviso_pago_pendiente_en` la escribe sólo el cron del Shop: no se declara.
  compraInvitado: boolean("compra_invitado").notNull().default(false),
  entregaCiudad: text("entrega_ciudad"),
  entregaDireccion: text("entrega_direccion"),

  // --- Facturación (copia congelada) ---
  facturacionTipoDoc: text("facturacion_tipo_doc"),
  facturacionNroDoc: text("facturacion_nro_doc"),
  facturacionRazonSocial: text("facturacion_razon_social"),
  facturacionCondicionIva: text("facturacion_condicion_iva"),
  facturacionDomicilio: text("facturacion_domicilio"),
  requiereRevision: boolean("requiere_revision").notNull().default(false),
  // Por qué (migración 0010 del Shop): 'documento_incompatible' | 'condicion_iva_desconocida' |
  // 'facturacion_en_pedido' | 'otra_lista_precios'. NULL en pedidos anteriores. Sin CHECK: un
  // valor que el CRM no conoce se muestra con el texto genérico. Requiere la 0010 aplicada.
  motivoRevision: text("motivo_revision"),

  // --- Pago ---
  // El CRM sólo escribe `pago_estado` (+ `pago_actualizado_en`) de los pagos OFFLINE, desde
  // "Registrar pago". Los online los mueve únicamente el webhook del proveedor, en el Shop.
  pagoMetodo: text("pago_metodo").notNull(),
  pagoEstado: text("pago_estado").notNull().default("pendiente"),
  // 'mercadopago' | 'mobbex' | 'modo' | null. null = pago offline.
  pagoProveedor: text("pago_proveedor"),
  pagoActualizadoEn: timestamp("pago_actualizado_en", { withTimezone: true }),
  // Operador que registró/anuló el último pago offline (0017 del Shop). Sin FK, como estadoActualizado*.
  pagoRegistradoPor: uuid("pago_registrado_por"),
  pagoRegistradoPorNombre: text("pago_registrado_por_nombre"),
  // 'cobro_duplicado' | 'pagado_cancelado' | 'cuotas_distintas' | 'monto_distinto' | 'forma_distinta' | 'sin_stock' | null.
  // Lo escribe el Shop al registrar cada cobro. 'sin_stock' (0052 del Shop, change `pedidos-abandonados`): pago
  // aprobado de un pedido que ya no reservaba y sin stock; el CRM la limpia al confirmar el pedido (`cambiarEstado`).
  pagoRevision: text("pago_revision"),
  // Cuándo se inició el último cobro en línea (0052 del Shop): lo escribe el Shop al abrir un intento o una
  // preferencia de Checkout Pro. NULL = nunca. Solo lectura.
  pagoIniciadoEn: timestamp("pago_iniciado_en", { withTimezone: true }),
  // Cancelado por el sistema (pago en línea sin completar en 24 h; 0052 del Shop). Lo escribe el Shop. Solo lectura.
  cancelacionAutomatica: boolean("cancelacion_automatica").notNull().default(false),
  // Forma de pago con la que el Shop congeló el total (0036 del Shop, change `listas-por-forma-de-pago`):
  // 'credito' | 'debito' | 'cuenta_mp', y 'credito_1pago' (0051 del Shop, change `credito-un-pago`: crédito en
  // 1 pago de Mercado Pago). NULL = pedido anterior o medio sin precios por forma. Solo lectura.
  formaCobro: text("forma_cobro"),
  // Datos del cobro en línea, los escribe el Shop al registrar cada cobro (`registrarCobroTx`). El CRM
  // sólo los muestra. `pago_info` (0033 del Shop): marca, tipo, últimos 4, fecha, autorización, cupón.
  pagoReferencia: text("pago_referencia"),
  // 'tarjeta' | 'cuenta_mp'.
  pagoMedio: text("pago_medio"),
  pagoCuotas: integer("pago_cuotas"),
  pagoTotalPagado: numeric("pago_total_pagado", { precision: 14, scale: 2 }),
  pagoInfo: jsonb("pago_info").$type<Record<string, unknown>>(),
  // Foto del cupón de descuento (0042 del Shop; NULL = sin cupón). El descuento ya está dentro del
  // precio_unitario de las líneas; esto es para mostrar la línea del cupón.
  cupon: jsonb("cupon").$type<CuponPedidoShop | null>(),

  // --- Estado + auditoría del último cambio ---
  estado: text("estado").notNull().default("pendiente"),
  // Dato INTERNO: el Shop nunca lo muestra. Obligatorio si estado = 'cancelado' (CHECK).
  cancelacionMotivo: text("cancelacion_motivo"),
  estadoActualizadoEn: timestamp("estado_actualizado_en", { withTimezone: true }),
  // `admin_users.id`. Sin FK: es otro esquema y el dueño del DDL es el Shop.
  estadoActualizadoPor: uuid("estado_actualizado_por"),
  estadoActualizadoPorNombre: text("estado_actualizado_por_nombre"),

  // --- Facturado en Alegra (0011 del Shop) + factura vinculada (0013 del Shop) ---
  // Las escribe SÓLO el CRM, las siete juntas: "Vincular factura" completa todas y
  // "Desvincular" las vacía (CHECK `orders_factura_facturado_check`: factura ⇒ facturado).
  // `facturado_en` no nulo saca al pedido de `shop.stock_reservado` (libera la reserva).
  facturadoEn: timestamp("facturado_en", { withTimezone: true }),
  // `admin_users.id`. Sin FK, como `estado_actualizado_por`.
  facturadoPor: uuid("facturado_por"),
  facturadoPorNombre: text("facturado_por_nombre"),
  facturaAlegraId: text("factura_alegra_id"),
  // Copia de lo que Alegra devolvió al vincular (número legible, fecha de emisión, total).
  facturaNumero: text("factura_numero"),
  facturaFecha: date("factura_fecha", { mode: "string" }),
  facturaTotal: numeric("factura_total", { precision: 14, scale: 2 }),

  // --- Totales congelados ---
  subtotal: numeric("subtotal", { precision: 14, scale: 2 }).notNull(),
  iva: numeric("iva", { precision: 14, scale: 2 }).notNull(),
  costoEnvio: numeric("costo_envio", { precision: 14, scale: 2 }).notNull().default("0"),
  // Envío a domicilio gratis según la regla vigente al pedir (migración Shop 0027). NULL = retiro
  // o pedido anterior; false = costo a coordinar.
  envioGratis: boolean("envio_gratis"),
  // Cuenta bancaria congelada al pedir por transferencia (migración Shop 0029). NULL = sin cuenta
  // aplicable u otro medio de pago. Forma: CuentaPagoSnapshot v1 del Shop.
  pagoCuenta: jsonb("pago_cuenta").$type<Record<string, unknown>>(),
  // Regla de envío gratis que dio el gratis al pedir (migración Shop 0053, change
  // `envio-gratis-por-zona`): ReglaGratisSnapshot v1 del Shop {v:1, id, nombre, alcance, destino, minimo}.
  // NULL = retiro, sin gratis por regla (o gratis sólo por cupón) o pedido anterior.
  envioGratisRegla: jsonb("envio_gratis_regla").$type<Record<string, unknown>>(),
  total: numeric("total", { precision: 14, scale: 2 }).notNull(),

  // --- Envío por zona (0046 del Shop, change `envio-por-zona-con-tarifa`) ---
  // Snapshot del método "Envío en el día" que escribe el Shop al crear el pedido (todo NULL = retiro,
  // envío a coordinar o pedido anterior). `envio_confirmado_en` / `envio_entrega_confirmada` los escribe
  // el primero que confirma (Shop al aprobarse el pago, CRM con pago manual o paso a confirmado).
  // `envio_detalle` = EnvioDetalle v1 del Shop (apps/clientes/src/lib/envio-snapshot.ts).
  envioMetodo: text("envio_metodo"),
  envioZona: text("envio_zona"),
  envioPromesa: text("envio_promesa"),
  envioEntregaEstimada: date("envio_entrega_estimada", { mode: "string" }),
  envioConfirmadoEn: timestamp("envio_confirmado_en", { withTimezone: true }),
  envioEntregaConfirmada: date("envio_entrega_confirmada", { mode: "string" }),
  envioDetalle: jsonb("envio_detalle").$type<Record<string, unknown>>(),

  // Aclaración que escribió el CLIENTE en el checkout (no confundir con el motivo interno).
  notas: text("notas"),

  // --- Sucursal asignada (0023 del Shop, change `sucursales-igz-mdp`) ---
  // Las escribe el Shop al crear el pedido; el CRM sólo las lee. `sucursal` = `public.sucursales.slug`
  // (sin FK: otro esquema). NULL = pedido anterior a las sucursales o con el flag apagado.
  sucursal: text("sucursal"),
  // Snapshot de la regla (`ReglaAplicada`), congelado: cambiar las zonas después no lo altera.
  sucursalRegla: jsonb("sucursal_regla").$type<ReglaAplicada>(),
  sucursalAsignadaEn: timestamp("sucursal_asignada_en", { withTimezone: true }),

  // --- Reserva por sucursal, factura cruzada y contacto (0024 del Shop, `sucursales-igz-mdp` B) ---
  // Factura emitida por OTRA cuenta que la sucursal que despacha: la vista de reserva sigue
  // reservando en la sucursal que despacha hasta entregar/cancelar. Lo escribe el CRM con
  // `facturado_en` (y la vuelve a false al desvincular).
  facturaCruzada: boolean("factura_cruzada").notNull().default(false),
  // Snapshot de `crearPedido`: created_at + reglas.reserva_dias ('infinity' si 0; +24 h con cobro
  // online). NULL = pedido anterior (24 h de siempre). Lo escribe el Shop; el CRM solo lo lee.
  reservaVenceEn: timestamp("reserva_vence_en", { withTimezone: true }),
  // Seguimiento de contacto de los pendientes ("Marcar contactado"); lo escribe el CRM.
  contactadoEn: timestamp("contactado_en", { withTimezone: true }),
  contactadoPor: uuid("contactado_por"),
  contactadoPorNombre: text("contactado_por_nombre"),

  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
})

export const shopOrderItems = shop.table("order_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  // SIN `.references()`: la FK (on delete cascade) es del Shop y ya existe en la base.
  orderId: uuid("order_id").notNull(),
  alegraItemId: text("alegra_item_id").notNull(),
  code: text("code"),
  name: text("name").notNull(),
  brand: text("brand"),
  qty: numeric("qty", { precision: 14, scale: 3 }).notNull(),
  precioUnitario: numeric("precio_unitario", { precision: 14, scale: 2 }).notNull(),
  ivaPorcentaje: numeric("iva_porcentaje", { precision: 5, scale: 2 }).notNull(),
  subtotal: numeric("subtotal", { precision: 14, scale: 2 }).notNull(),
  iva: numeric("iva", { precision: 14, scale: 2 }).notNull(),
  total: numeric("total", { precision: 14, scale: 2 }).notNull(),
  // Slug de la sucursal desde la que sale ESTA línea cuando es "a traer" de otra (0024 del Shop;
  // NULL = la del pedido). Lo escribe el Shop; el CRM solo lo lee.
  aTraerDe: text("a_traer_de"),
  // Snapshot de la modalidad sin stock con la que se vendió la línea (0039 del Shop; NULL = línea
  // normal). Lo escribe el Shop; el CRM solo lo lee.
  ventaSinStock: jsonb("venta_sin_stock").$type<VentaSinStockLinea | null>(),
  // Campaña de precios con la que se vendió la línea (0040 del Shop; ids de `public.campanias` /
  // `campania_reglas`, sin FK) y el unitario normal sin IVA que se tachó. NULL = sin campaña.
  campaniaId: uuid("campania_id"),
  campaniaReglaId: uuid("campania_regla_id"),
  precioNormal: numeric("precio_normal", { precision: 14, scale: 2 }),
  // Unitario sin IVA ANTES del cupón (0042 del Shop) en las líneas que alcanzó; NULL = sin cupón.
  precioSinCupon: numeric("precio_sin_cupon", { precision: 14, scale: 2 }),
})

export type ShopOrderRow = typeof shopOrders.$inferSelect
export type ShopOrderItemRow = typeof shopOrderItems.$inferSelect

// Historial de eventos del pedido (0020 del Shop). El CRM es el ÚNICO que la escribe (dentro de
// la misma transacción que el UPDATE de `orders`); no la lee ningún otro proceso. `detalle` es
// jsonb suelto a propósito (forma distinta por tipo, ver el comentario de la migración 0020 del
// Shop); acá se tipa como `Record<string, unknown>` y el DTO del detalle arma cada evento según
// su `tipo`.
export const shopOrderEventos = shop.table("order_eventos", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: text("tenant_id").notNull(),
  // SIN `.references()`: la FK (on delete cascade) es del Shop y ya existe en la base.
  orderId: uuid("order_id").notNull(),
  // 'estado' | 'pago' | 'factura_vinculada' | 'factura_desvinculada' | 'factura_emitida' |
  // 'cancelado' | 'remito_emitido' | 'remito_vinculado' | 'remito_desvinculado' (0021 del Shop).
  tipo: text("tipo").notNull(),
  detalle: jsonb("detalle").$type<Record<string, unknown>>().notNull().default({}),
  actorId: text("actor_id"),
  actorNombre: text("actor_nombre"),
  creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
})

export type ShopOrderEventoRow = typeof shopOrderEventos.$inferSelect

// Remito único por pedido (0021 del Shop, change `admin-emitir-factura-pedido` rebanada D). Sin
// `.references()`: la FK es del Shop y ya existe en la base. La unicidad de `order_id` vive en
// el índice único del Shop (`order_remitos_order_id`); acá sólo se declara la forma de la fila.
export const shopOrderRemitos = shop.table("order_remitos", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: text("tenant_id").notNull(),
  orderId: uuid("order_id").notNull(),
  remitoAlegraId: text("remito_alegra_id").notNull(),
  remitoNumero: text("remito_numero"),
  remitoFecha: date("remito_fecha", { mode: "string" }),
  remitidoEn: timestamp("remitido_en", { withTimezone: true }).notNull().defaultNow(),
  remitidoPor: text("remitido_por"),
  remitidoPorNombre: text("remitido_por_nombre"),
})

export type ShopOrderRemitoRow = typeof shopOrderRemitos.$inferSelect

// Pagos registrados a mano en un pedido offline (0030 del Shop, change `pago-transferencia-
// comprobante` rebanada D). Sin `.references()`: la FK (on delete cascade) es del Shop y ya existe
// en la base. `receipt_id` apunta a `public.payment_receipts.id` sin FK. Anular = baja lógica
// (`anulado_en`). Sólo el CRM la escribe y la lee (rol dueño): el Shop no la usa.
export const shopOrderPayments = shop.table("order_payments", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: text("tenant_id").notNull(),
  orderId: uuid("order_id").notNull(),
  amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
  paidOn: date("paid_on", { mode: "string" }).notNull(),
  referencia: text("referencia"),
  receiptId: uuid("receipt_id"),
  registradoPor: uuid("registrado_por"),
  registradoPorNombre: text("registrado_por_nombre"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  anuladoEn: timestamp("anulado_en", { withTimezone: true }),
  anuladoPor: uuid("anulado_por"),
  anuladoPorNombre: text("anulado_por_nombre"),
})

export type ShopOrderPaymentRow = typeof shopOrderPayments.$inferSelect

// Espejo de los usuarios de Clerk de cada tienda (0018 del Shop). Lo escribe SÓLO el Shop
// (webhook + backfill, por las funciones `shop.clientes_*`); el CRM lo lee para el listado
// "Clientes de la tienda". Es el ancla del tenant de ese listado: `client_links` no tiene
// tenant_id. Una baja de Clerk deja la fila con `eliminado_en` y sin email/nombre (CHECK).
export const shopClientes = shop.table("clientes", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: text("tenant_id").notNull(),
  clerkUserId: text("clerk_user_id").notNull(),
  email: text("email"),
  emailNorm: text("email_norm"),
  nombre: text("nombre"),
  // Tienda donde se registró (0050 del Shop): origen del sitio (`https://host`). Cada dominio
  // tiene su instancia de Clerk. null = fila anterior sin backfill.
  sitioOrigen: text("sitio_origen"),
  creadoEnClerk: timestamp("creado_en_clerk", { withTimezone: true }),
  actualizadoEnClerk: timestamp("actualizado_en_clerk", { withTimezone: true }).notNull(),
  eliminadoEn: timestamp("eliminado_en", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
})

// Vínculo usuario de la tienda ↔ contacto de Alegra (0000/0014 del Shop). SIN tenant_id: el
// tenant sale de `shopClientes` (mismo clerk_user_id). Nunca se borra: 'activa' | 'revocada' |
// 'sin_coincidencia' ('sin_coincidencia' guarda alegra_contact_id '' o 'ambiguo').
export const shopClientLinks = shop.table("client_links", {
  id: uuid("id").primaryKey().defaultRandom(),
  clerkUserId: text("clerk_user_id").notNull(),
  alegraContactId: text("alegra_contact_id").notNull(),
  // Cuenta de Alegra del contacto (0047 del Shop): 'principal' o el slug de la secundaria. El
  // Shop sólo usa los vínculos de la cuenta de su despliegue; los de otra cuenta quedan inertes.
  alegraAccount: text("alegra_account").notNull().default("principal"),
  razonSocial: text("razon_social"),
  cuit: text("cuit"),
  idPriceList: text("id_price_list"),
  tipoCuenta: text("tipo_cuenta"), // 'corriente' | 'contado'
  estado: text("estado").notNull().default("activa"),
  // 'email_verificado' | 'otp_email' | 'cookie_crm' | 'operador'
  metodo: text("metodo").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  // 0019 del Shop: quién vinculó/desvinculó desde este admin (metodo 'operador'). Id y nombre
  // congelado del usuario del CRM, sin FK. Los caminos del Shop las dejan en null.
  vinculadoPor: uuid("vinculado_por"),
  vinculadoPorNombre: text("vinculado_por_nombre"),
  revocadoPor: uuid("revocado_por"),
  revocadoPorNombre: text("revocado_por_nombre"),
})

// Intentos de cobro en línea (`shop.pago_intentos`, 0034/0035/0041 del Shop). Lo escribe SÓLO el
// Shop; el CRM lo lee para "Intentos de pago" y el detalle del pedido. `error_proveedor` es el
// detalle SANEADO del fallo del procesador (<= 500, sin PII) y `error_status` su HTTP; ambos son
// NULL en intentos históricos o sin error. `order_id` no declara la FK (es del Shop).
export const shopPagoIntentos = shop.table("pago_intentos", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: text("tenant_id").notNull(),
  orderId: uuid("order_id").notNull(),
  proveedor: text("proveedor").notNull(),
  referencia: text("referencia"),
  estado: text("estado").notNull().default("pendiente"),
  detalle: text("detalle"),
  medio: text("medio"),
  cuotas: integer("cuotas"),
  totalPagado: numeric("total_pagado", { precision: 14, scale: 2 }),
  info: jsonb("info"),
  cuotasSolicitadas: integer("cuotas_solicitadas"),
  totalEsperado: numeric("total_esperado", { precision: 14, scale: 2 }),
  conInteres: boolean("con_interes"),
  cuenta: text("cuenta"),
  cuentaPrevista: text("cuenta_prevista"),
  errorProveedor: text("error_proveedor"),
  errorStatus: integer("error_status"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
})

// Carrito del comprador con sesión (`shop.carts`, 0041 del Shop). Una fila por (tenant, usuario).
// `items` guarda sólo `{ id, qty }` (id de Alegra y cantidad). `con_items_desde` = cuándo pasó de
// vacío a con ítems (NULL = vacío); `updated_at` = última actividad.
export const shopCarts = shop.table("carts", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: text("tenant_id").notNull(),
  clerkUserId: text("clerk_user_id").notNull(),
  items: jsonb("items").$type<{ id: string; qty: number }[]>().notNull().default([]),
  version: integer("version").notNull().default(0),
  conItemsDesde: timestamp("con_items_desde", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
})

export type ShopClienteRow = typeof shopClientes.$inferSelect
export type ShopPagoIntentoRow = typeof shopPagoIntentos.$inferSelect
export type ShopCartRow = typeof shopCarts.$inferSelect
export type ShopClientLinkRow = typeof shopClientLinks.$inferSelect

// Canjes de cupones (0042 del Shop): una fila por pedido con cupón. Los escribe el Shop; el CRM los
// lee para el detalle de la promoción. Sin estado: se calcula desde el pedido (cupones-canjes.ts).
export const shopCuponCanjes = shop.table("cupon_canjes", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: text("tenant_id").notNull(),
  codigoId: uuid("codigo_id").notNull(),
  promocionId: uuid("promocion_id").notNull(),
  orderId: uuid("order_id").notNull(),
  clerkUserId: text("clerk_user_id"),
  email: text("email"),
  descuentoTotal: numeric("descuento_total", { precision: 14, scale: 2 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
})

// Avisos de reingreso (0043 del Shop): alguien deja su email en un producto agotado para que le avisen
// cuando vuelva. Los escribe el Shop; el CRM solo lee la demanda. Pendiente = avisado_at y
// unsubscribed_at NULL. Subset: se omiten las columnas del cron (avisando_en, intentos,
// email_error); token_baja se declara porque es NOT NULL sin default (los seeds lo necesitan).
export const shopAvisosReingreso = shop.table("avisos_reingreso", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: text("tenant_id").notNull(),
  alegraId: text("alegra_id").notNull(),
  email: text("email").notNull(),
  whatsapp: text("whatsapp"),
  cantidad: integer("cantidad").notNull().default(1),
  quiereEncargar: boolean("quiere_encargar").notNull().default(false),
  consentimientoContacto: boolean("consentimiento_contacto").notNull().default(false),
  tokenBaja: text("token_baja").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  avisadoAt: timestamp("avisado_at", { withTimezone: true }),
  unsubscribedAt: timestamp("unsubscribed_at", { withTimezone: true }),
})

export type ShopAvisoReingresoRow = typeof shopAvisosReingreso.$inferSelect

/**
 * Datos de entrega que sólo usa el despacho por transportista (0054 del Shop): columnas de `shop.orders` declaradas
 * APARTE a propósito. Los pedidos se leen con `select()` de todo lo declarado en `shopOrders`: sumarlas ahí dejaría sin
 * abrir TODOS los pedidos donde la 0054 no esté aplicada. NULL = pedido anterior o dato no cargado. Solo lectura.
 */
export const shopOrdersEntrega = shop.table("orders", {
  id: uuid("id").primaryKey(),
  tenantId: text("tenant_id").notNull(),
  entregaCp: text("entrega_cp"),
  entregaProvincia: text("entrega_provincia"),
  entregaPiso: text("entrega_piso"),
  entregaDepto: text("entrega_depto"),
})

/**
 * Envíos cargados en un transportista (0054 del Shop). El CRM SÓLO los lee: los escribe el Shop, al que se le pide
 * por `/api/internal/envios` (ver `lib/envio-despacho.ts`). A lo sumo una fila por pedido no está `reemplazado`.
 */
export const shopEnvios = shop.table("envios", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: text("tenant_id").notNull(),
  orderId: uuid("order_id").notNull(),
  intento: integer("intento").notNull(),
  proveedor: text("proveedor").notNull(),
  cuenta: text("cuenta").notNull(),
  referencia: text("referencia").notNull(),
  // 'cargando' | 'cargado' | 'sin_confirmar' | 'error' | 'reemplazado'
  estado: text("estado").notNull().default("cargando"),
  datos: jsonb("datos").$type<Record<string, unknown>>().notNull(),
  tracking: text("tracking"),
  error: text("error"),
  cargadoPor: text("cargado_por"),
  cargadoEn: timestamp("cargado_en", { withTimezone: true }),
})
