/**
 * Tablas del CRM que el Shop LEE directo: comparten base (el Shop vive en el
 * esquema `shop`, el CRM en `public`), así que el catálogo comercial se consulta
 * en su lugar en vez de copiarlo por HTTP.
 *
 * SÓLO LECTURA y sólo las columnas que el Shop usa. El dueño de estas tablas y
 * de sus migraciones es `apps/admin`: por eso viven fuera de `schema.ts`, que es
 * lo único que mira `drizzle.config.ts` — declararlas ahí haría que
 * `db:generate` intentara crearlas.
 *
 * Toda lectura filtra por `tenant_id = shopTenantId()`: las tablas son de todos
 * los tenants del CRM.
 *
 * Permisos: el rol de runtime del Shop (`shop_app`) necesita `SELECT` sobre
 * las tablas del catálogo; el de las vistas del catálogo de Alegra
 * (`catalog_products_shop` y `catalog_categories_shop`) lo conceden las
 * migraciones 0035 y 0037 de apps/admin; los de cuenta corriente (vista del espejo de
 * contactos, `tenants` por columna, condiciones, avisos y comprobantes) los
 * concede la migración 0032 de apps/admin (ver docs/una-base-esquema-shop.md,
 * "Cuenta corriente: lectura/escritura en public").
 *
 * Contrato de columnas: `crm-contrato.test.ts` compara lo declarado acá contra
 * `__fixtures__/crm-contrato.json`. Si el CRM cambia una columna, se actualizan
 * los dos en el mismo cambio (y el lado CRM verifica el fixture contra su base).
 */
import {
  PgSchema,
  boolean,
  customType,
  date,
  integer,
  jsonb,
  numeric,
  smallint,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

/**
 * `public`, CALIFICADO. Con `pgTable` drizzle escribe el nombre pelado
 * (`"catalog_overlay"`) y lo resuelve el `search_path`, que para `shop_app` es
 * `shop, public`: si el esquema `shop` tuviera una tabla homónima (como la
 * copia vieja del catálogo), la consulta leería ésa y no la del CRM. `pgSchema("public")`
 * está vedado por drizzle para que nadie genere migraciones sobre `public`;
 * instanciar la clase lo saltea, y acá es seguro porque este archivo no lo mira
 * drizzle-kit.
 */
const publico = new PgSchema("public");

/** Una foto del overlay tal como la guarda el CRM: la KEY en R2, no la URL. */
export interface FotoCrm {
  key: string;
  w: number;
  alt?: string;
}

/** Un video de YouTube del overlay tal como lo guarda el CRM: sólo el id (11 caracteres). */
export interface VideoCrm {
  id: string;
}

/** La ficha técnica (PDF) del overlay tal como la guarda el CRM: la KEY en R2, no la URL. */
export interface FichaTecnicaCrm {
  key: string;
  nombre: string;
  bytes: number;
}

/** Taxonomía propia de la tienda, hasta 3 niveles (`public.shop_categories`). */
export const crmCategorias = publico.table("shop_categories", {
  id: uuid("id").primaryKey(),
  tenantId: text("tenant_id").notNull(),
  parentId: uuid("parent_id"),
  nombre: text("nombre").notNull(),
  orden: integer("orden").notNull(),
  nivel: smallint("nivel").notNull(),
  activa: boolean("activa").notNull(),
});

/**
 * Overlay comercial por producto (`public.catalog_overlay`). ESPARSO: sólo hay
 * fila para los productos que alguien tocó en el admin; sin fila, el producto
 * no está publicado.
 */
export const crmOverlay = publico.table("catalog_overlay", {
  id: uuid("id").primaryKey(),
  tenantId: text("tenant_id").notNull(),
  alegraId: text("alegra_id").notNull(),
  visible: boolean("visible").notNull(),
  nombre: text("nombre"),
  /** Descripción curada en el admin; pisa la de Alegra en la ficha (`descripcionExhibida`). */
  descripcion: text("descripcion"),
  categoriaId: uuid("categoria_id"),
  fotos: jsonb("fotos").$type<FotoCrm[]>().notNull(),
  /** Videos de YouTube de la ficha (`[{ id }]`). Migración 0098 del CRM. */
  videos: jsonb("videos").$type<VideoCrm[]>().notNull(),
  fichaTecnica: jsonb("ficha_tecnica").$type<FichaTecnicaCrm | null>(),
  /**
   * Slugs de `sucursales` donde el producto NO se ofrece (vacío = visible en todas). Migración
   * 0045 del CRM. Sólo se lee con el flag `disponibilidad-sucursal` prendido.
   */
  ocultoEnSucursales: text("oculto_en_sucursales").array().notNull(),
  /** false = no exhibir la marca del producto (card, ficha, filtro, carrito). Migración 0048 del CRM. */
  mostrarMarca: boolean("mostrar_marca").notNull(),
  /**
   * Destacado a mano del admin: null = sin destacar; menor primero; 9999 = destacado sin posición.
   * Columna de la migración 0027 del CRM (sin migración nueva: el SELECT de tabla de 0038 la cubre).
   */
  orden: integer("orden"),
  /**
   * true = esta variante (la fila es la del `alegra_id` de la variante, no la del grupo) no se
   * muestra ni se vende en la tienda. Migración 0087 del CRM.
   */
  ocultaEnTienda: boolean("oculta_en_tienda").notNull(),
  // migración 0094 del CRM; sólo se nombra en SQL con modalidades activas (lectura tolerante)
  modalidadSinStockId: uuid("modalidad_sin_stock_id"),
});

// ---------------------------------------------------------------------------
// Cuenta corriente (change `portal-al-shop`). Dueño del DDL: apps/admin.
// Permisos: migración 0032_shop_cuenta_corriente.sql de apps/admin.
// ---------------------------------------------------------------------------

/**
 * Espejo de contactos de Alegra, visto por el Shop (`public.alegra_contacts_shop`,
 * migraciones 0031, 0032, 0034 y 0036 de apps/admin). Es una VISTA: `.existing()`
 * para que drizzle-kit nunca intente crearla. No expone `raw`, `phones_norm` ni
 * `seller_id`.
 *
 * `tipo_cuenta` es la columna generada del CRM (plazo > 0 o límite > 0 ⇒
 * `corriente`): el Shop la LEE, no la recalcula. `status` NO es el estado de
 * Alegra: es "visto en la última corrida de la sync" (`active` | `inactive`).
 */
export const crmContactos = publico
  .view("alegra_contacts_shop", {
    tenantId: text("tenant_id").notNull(),
    alegraAccount: text("alegra_account").notNull(),
    alegraId: text("alegra_id").notNull(),
    name: text("name").notNull(),
    identification: text("identification"),
    identificationNorm: text("identification_norm"),
    email: text("email"),
    emailsNorm: text("emails_norm").array().notNull(),
    types: text("types").array().notNull(),
    priceListId: text("price_list_id"),
    priceListName: text("price_list_name"),
    priceListStatus: text("price_list_status"),
    tipoCuenta: text("tipo_cuenta").$type<"corriente" | "contado">(),
    alegraStatus: text("alegra_status"),
    status: text("status").notNull(),
    syncedAt: timestamp("synced_at", { withTimezone: true }).notNull(),
    // 0032: lo que necesitan Condiciones y la barra de límite de crédito.
    sellerName: text("seller_name"),
    paymentTermName: text("payment_term_name"),
    paymentTermDays: integer("payment_term_days"),
    creditLimit: numeric("credit_limit", { precision: 16, scale: 2 }),
    // 0034 (change `contacto-fuente-unica`): datos de facturación, columnas
    // GENERADAS desde `raw` en el CRM. Vacío o ausente en Alegra ⇒ NULL.
    ivaCondition: text("iva_condition"),
    identificationType: text("identification_type"),
    identificationNumber: text("identification_number"),
    addressStreet: text("address_street"),
    addressCity: text("address_city"),
    addressProvince: text("address_province"),
    addressPostalCode: text("address_postal_code"),
    // 0036: teléfonos tal cual los guarda la sync (texto de Alegra, sin
    // normalizar). El checkout no vuelve a pedir un teléfono que ya está acá.
    // Requieren la 0036 aplicada en la base: sin ella, la vista no los tiene.
    phonePrimary: text("phone_primary"),
    phoneSecondary: text("phone_secondary"),
    mobile: text("mobile"),
    // 0039 (change `clientes-tienda-admin`): acceso a Facturación de Mi cuenta =
    // cuenta corriente O excepción vigente otorgada desde el admin del CRM
    // (tabla `contactos_acceso_facturacion`, que el Shop no lee). Declarada acá
    // para el contrato; ningún select la pide todavía: se empieza a leer en R4b,
    // que requiere la 0039 aplicada en la base.
    accesoFacturacion: boolean("acceso_facturacion").notNull(),
  })
  .existing();

/**
 * Catálogo de productos del CRM, POR CUENTA de precios (`public.catalog_products_shop_cuenta`,
 * migración 0112 de apps/admin, change `precios-desde-listas-alegra`): las columnas de
 * `catalog_products_shop` (migraciones 0035 y 0037) más `cuenta` y `en_cuenta`. Una fila por
 * (tenant, cuenta, producto): toda consulta filtra por tenant Y cuenta (`enTenantCatalogo(cuenta)`,
 * con la cuenta del despliegue de `shopCuentaPrecios()`); sin la cuenta, un producto sale repetido
 * una vez por cuenta y con precios de otra tienda. Es la ÚNICA fuente del catálogo del Shop: el CRM
 * la mantiene al día con su sync diaria y con los webhooks de Alegra (un cambio
 * de nombre, stock o precio llega en minutos). Es una VISTA de todos los
 * tenants: toda consulta que la tenga de base filtra por
 * `tenant_id = shopTenantId()` en el WHERE (`enTenantCatalogo`, ver
 * `src/lib/catalogo-fuente.ts`). `shop_app` tiene SELECT sobre la vista y nada
 * sobre la tabla (no ve `raw`).
 *
 * - `preciosAlegra` son los precios ONLINE del CRM (migración 0065; el nombre de la columna es
 *   histórico y se conserva para no romper el contrato): `[{ idPriceList, name, price, main }]`
 *   con el uuid de cada lista online y `main` en la de referencia. Los precios de las listas de
 *   Alegra NO llegan al Shop. Un producto sin costo no tiene precio (`[]`). Se normaliza con
 *   `mapPrecios` antes de resolver una lista.
 * - `activo` = visto en la última sync del CRM y no inactivo en Alegra.
 * - `alegraLeidoAt` = cuándo se le pidió el dato a Alegra (frescura).
 * - `brand` sigue la regla del CRM (customField llamado "marca"/"brand").
 * - `ivaPorcentaje` es la SUMA de los impuestos del ítem en Alegra (regla única
 *   del CRM, `alegra_suma_impuestos`); null = sin impuestos numéricos.
 */
export const crmCatalogo = publico
  .view("catalog_products_shop_cuenta", {
    tenantId: text("tenant_id").notNull(),
    alegraId: text("alegra_id").notNull(),
    stock: numeric("stock"),
    preciosAlegra: jsonb("precios_alegra").notNull(),
    activo: boolean("activo").notNull(),
    alegraLeidoAt: timestamp("alegra_leido_at", { withTimezone: true }),
    // 0037: el producto entero, para que el Shop no necesite copia propia.
    name: text("name").notNull(),
    description: text("description"),
    code: text("code"),
    brand: text("brand"),
    categoryAlegraId: text("category_alegra_id"),
    ivaPorcentaje: numeric("iva_porcentaje", { precision: 5, scale: 2 }),
    // 0083 (change `variantes-de-producto`): el grupo de variantes ya resuelto por el CRM. Con el flag
    // `variantes-selector` APAGADO el Shop no las lee (se comporta como antes); prendido, agrupa por
    // `esRepresentante` y lee el overlay de `overlayAlegraId` (el ancla del grupo, o el propio id).
    /** 'simple' | 'padre' | 'variante'. El padre nunca es `activo`. */
    tipo: text("tipo").notNull(),
    /** Grupo efectivo (manual o del padre de Alegra); null = se vende suelto. */
    grupoId: text("grupo_id"),
    /** Texto de la opción en el selector ("Verde", "Rojo / 5m"). */
    etiqueta: text("etiqueta"),
    /** La card del listado cuando se agrupa; true también en los productos sueltos. */
    esRepresentante: boolean("es_representante").notNull(),
    /** `coalesce(grupo_id, alegra_id)`: de quién se lee el overlay (nombre, fotos, ficha, visibilidad). */
    overlayAlegraId: text("overlay_alegra_id").notNull(),
    /**
     * 0095 (campañas de precios): las campañas no terminadas (o terminadas hace < 24 h) que alcanzan
     * al producto, con su precio NETO por lista pública:
     * `[{ id, reglaId, inicio, fin, pct, unidades, precios: [{ idPriceList, price }] }]`, por inicio.
     * null = ninguna. Qué campaña rige lo decide el Shop por request (`lib/campanias/`), nunca adentro
     * de un `use cache`. Se normaliza con `mapCampanias`.
     */
    campaniasOnline: jsonb("campanias_online"),
    /**
     * 0112: slug de la cuenta de precios (`principal`, implícita para todo tenant, o una secundaria
     * activa). En modo `calculo` las columnas son las de `catalog_products_shop`; en modo `alegra`,
     * precios, campañas y representante salen de las listas de Alegra de ESA cuenta.
     */
    cuenta: text("cuenta").notNull(),
    /**
     * 0112: el producto existe y está vigente en esa cuenta de Alegra. `false` = sólo existe en otra
     * cuenta (se muestra sin precio y sin stock, E5). En modo `calculo` es siempre `true`.
     */
    enCuenta: boolean("en_cuenta").notNull(),
  })
  .existing();

/**
 * Ventanas de las campañas de precios (`public.campanias_shop`, migración 0095 del CRM): las no
 * terminadas o terminadas hace menos de 24 h (para recotizar un pedido pendiente creado durante la
 * campaña). Sin reglas: el Shop sólo necesita saber cuáles están activas en un instante dado.
 */
export const crmCampanias = publico
  .view("campanias_shop", {
    tenantId: text("tenant_id").notNull(),
    id: uuid("id").notNull(),
    nombre: text("nombre").notNull(),
    etiqueta: text("etiqueta").notNull(),
    inicio: timestamp("inicio", { withTimezone: true, mode: "string" }).notNull(),
    fin: timestamp("fin", { withTimezone: true, mode: "string" }).notNull(),
    /** 0108 del CRM: la ficha dice «Hasta agotar stock» en vez del fin (que sigue cortando la campaña). */
    hastaAgotarStock: boolean("hasta_agotar_stock").notNull(),
    /**
     * 0119 del CRM: slug de la cuenta de la tienda donde rige ('principal' o la secundaria). NULL =
     * todas. El Shop sólo ve las de su cuenta (`shopCuentaPrecios`) y las de todas.
     */
    tienda: text("tienda"),
  })
  .existing();

/**
 * Cupones de descuento (`public.cupones_shop`, migración 0097 del CRM): un renglón por código, con
 * su promoción. SIN filtro de fecha (el Shop dice "Este cupón venció") y sin datos internos (token,
 * autor, referencia del bot). `codigo_norm` = mayúsculas y sólo [A-Z0-9]: la clave de búsqueda.
 * `medios`/`formas`/`provincias_envio` NULL = todos; `minimo` con IVA a la lista general.
 */
export const crmCupones = publico
  .view("cupones_shop", {
    tenantId: text("tenant_id").notNull(),
    codigoId: uuid("codigo_id").notNull(),
    codigo: text("codigo").notNull(),
    codigoNorm: text("codigo_norm").notNull(),
    promocionId: uuid("promocion_id").notNull(),
    nombre: text("nombre").notNull(),
    tipo: text("tipo").notNull(),
    pct: smallint("pct"),
    envioGratis: boolean("envio_gratis").notNull(),
    provinciasEnvio: text("provincias_envio").array(),
    inicio: timestamp("inicio", { withTimezone: true, mode: "string" }).notNull(),
    fin: timestamp("fin", { withTimezone: true, mode: "string" }).notNull(),
    venceEn: timestamp("vence_en", { withTimezone: true, mode: "string" }),
    soloPrimeraCompra: boolean("solo_primera_compra").notNull(),
    minimo: numeric("minimo", { precision: 14, scale: 2 }),
    medios: text("medios").array(),
    formas: text("formas").array(),
    permiteCuotas: boolean("permite_cuotas").notNull(),
    limiteCanjes: integer("limite_canjes"),
    condiciones: text("condiciones").notNull(),
    activa: boolean("activa").notNull(),
  })
  .existing();

/**
 * Precios de las listas PRIVADAS, por cuenta (`public.catalog_products_shop_privados_cuenta`, 0112:
 * las columnas de `catalog_products_shop_privados`, migración 0068 del CRM, más `cuenta`;
 * change `listas-cuenta-corriente`): un renglón por (ítem activo, lista privada con precio). El
 * precio es NETO (sin IVA). `shop_app` tiene SELECT sólo sobre esta vista: la tabla
 * `catalog_products` y su columna `precios_online_privados` no se conceden, y la vista pública
 * (`crmCatalogo`) nunca trae listas privadas. El id de la lista sale SIEMPRE del servidor
 * (`lista-cuenta.ts`), jamás del navegador; esta vista no entra nunca en un `use cache`.
 */
export const crmPreciosPrivados = publico
  .view("catalog_products_shop_privados_cuenta", {
    tenantId: text("tenant_id").notNull(),
    alegraId: text("alegra_id").notNull(),
    listaId: uuid("lista_id").notNull(),
    precio: numeric("precio").notNull(),
    /** 0112: cuenta de precios (como en `crmCatalogo`); toda lectura la filtra con el tenant. */
    cuenta: text("cuenta").notNull(),
  })
  .existing();

/**
 * Enlace "lista de Alegra del contacto → lista online privada"
 * (`public.lista_precio_alegra_mapeo_shop`, migración 0068 del CRM). Clave única
 * (tenant, cuenta de Alegra, id de la lista de Alegra). Sólo trae ids: ningún costo ni coeficiente.
 */
export const crmListaMapeo = publico
  .view("lista_precio_alegra_mapeo_shop", {
    tenantId: text("tenant_id").notNull(),
    alegraAccount: text("alegra_account").notNull(),
    alegraPriceListId: text("alegra_price_list_id").notNull(),
    listaId: uuid("lista_id").notNull(),
  })
  .existing();

/**
 * Categorías de Alegra según el CRM (`public.catalog_categories_shop`,
 * migración 0037 de apps/admin). No confundir con `crmCategorias`, que es el
 * árbol PROPIO de la tienda (`shop_categories`). Vista de todos los tenants: el
 * join producto → categoría lleva el tenant EN el ON (`joinCategoriasAlegra`).
 * `activo` = vista en la última sync del CRM.
 */
export const crmCategoriasAlegra = publico
  .view("catalog_categories_shop", {
    tenantId: text("tenant_id").notNull(),
    alegraId: text("alegra_id").notNull(),
    name: text("name").notNull(),
    parentAlegraId: text("parent_alegra_id"),
    activo: boolean("activo").notNull(),
  })
  .existing();

/**
 * Función del CRM que deja el espejo al día después de un PUT del Shop a
 * Alegra (migración 0034 de apps/admin): `SECURITY DEFINER`, EXECUTE sólo para
 * `shop_app`. Recibe el contacto COMPLETO que devolvió Alegra y:
 *  - actualiza sólo una fila existente de (tenant, cuenta, id): nunca inserta;
 *  - sólo acepta llenar vacíos (nombre, documento, condición y domicilio no se
 *    pueden pisar ni borrar: D1 también en la base);
 *  - responde `'ok' | 'sin_fila' | 'rechazado'`.
 *
 * No entra al fixture de contrato (el test compara tablas/vistas): la firma la
 * cubre el test de integración del CRM. El jsonb se pasa como TEXTO y se castea
 * (`::text::jsonb`): postgres.js vuelve a serializar un string que va directo
 * a un parámetro `jsonb` y la función lo rechaza por no ser un objeto.
 */
export const FN_WRITE_THROUGH =
  "public.shop_contacto_write_through(text, text, text, jsonb)" as const;

/**
 * Datos públicos del tenant (`public.tenants`). El GRANT es POR COLUMNA: el
 * resto de la tabla (credenciales de Alegra, de la ai-api…) no se puede leer
 * como `shop_app`. Nunca declarar acá otra columna sin ampliar el GRANT.
 */
export const crmTenants = publico.table("tenants", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  whatsappNumber: text("whatsapp_number").notNull(),
  receiptsEmail: text("receipts_email").notNull(),
  /** Textos del chat (0078 del CRM, GRANT por columna). '' / [] = usar los del Shop. */
  chatEmptyState: text("chat_empty_state").notNull(),
  chatSuggestions: jsonb("chat_suggestions").$type<string[]>().notNull(),
  /**
   * Marca de la tienda (0085 del CRM, GRANT por columna): objeto con nombre, textos y logos.
   * '{}' = la de Central. Se lee SIEMPRE con un select de esta sola columna y tolerando que no
   * exista (`marca.ts`): ningún otro select de la tabla la nombra.
   */
  shopMarca: jsonb("shop_marca").$type<unknown>().notNull(),
  /**
   * Tema de la tienda (0086 del CRM, GRANT por columna): `{ base?, colores? }`. '{}' = el de
   * Central. Igual que `shopMarca`, se lee SIEMPRE con un select de esta sola columna y
   * tolerando que no exista (`tema-tenant-datos.ts`).
   */
  shopTema: jsonb("shop_tema").$type<unknown>().notNull(),
  /**
   * Dominios extra de la tienda (0099 del CRM; GRANT por columna en la 0100): lista de
   * `{ etiqueta, url, urlInterna?, marca?, tema?, remitente? }`. Con marca propia, el dominio en
   * el que corre este Shop se ve con ella (marca por dominio). Igual que `shopMarca`, se lee con
   * un select de esta sola columna y tolerando que el GRANT falte.
   */
  shopDestinosExtra: jsonb("shop_destinos_extra").$type<unknown>().notNull(),
});

/**
 * Condiciones comerciales cargadas a mano en el CRM
 * (`public.client_commercial_conditions`): lo que Alegra no modela (descuentos
 * por rubro, transporte, teléfono/email del vendedor). Sólo lectura.
 */
export const crmCondiciones = publico.table("client_commercial_conditions", {
  id: uuid("id").primaryKey(),
  tenantId: text("tenant_id").notNull(),
  codigocliente: text("codigocliente").notNull(),
  condicionPago: text("condicion_pago").notNull(),
  plazoDias: integer("plazo_dias").notNull(),
  listaPrecios: text("lista_precios").notNull(),
  descuentos: jsonb("descuentos").$type<{ concepto: string; porcentaje: number }[]>().notNull(),
  vendedor: jsonb("vendedor").$type<{ nombre?: string; telefono?: string; email?: string }>().notNull(),
  transporte: jsonb("transporte").$type<{ modalidad?: string; observaciones?: string }>().notNull(),
});

/**
 * Avisos de vencimiento que envía el CRM (`public.notification_log`). El Shop
 * los lee y sólo puede escribir `read_at` (GRANT por columna).
 */
export const crmAvisos = publico.table("notification_log", {
  id: uuid("id").primaryKey(),
  tenantId: text("tenant_id").notNull(),
  codigocliente: text("codigocliente").notNull(),
  facturaId: text("factura_id").notNull(),
  facturaAlegraId: text("factura_alegra_id"),
  type: text("type").notNull(),
  channel: text("channel").notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true }).notNull(),
  status: text("status").notNull(),
  readAt: timestamp("read_at", { withTimezone: true }),
});

/**
 * Comprobantes de pago informados por el cliente (`public.payment_receipts`).
 * El Shop inserta y actualiza sólo las columnas del flujo de informar pago
 * (GRANT por columna en 0032): nunca `loaded_*`, `alegra_payment_*`,
 * `declared_amount/paid_on`, `amount` ni `codigocliente` después del alta. Sin
 * DELETE. Las columnas del backoffice que el Shop no usa (quién lo cargó) no
 * se declaran.
 */
export const crmComprobantes = publico.table("payment_receipts", {
  id: uuid("id").primaryKey(),
  tenantId: text("tenant_id").notNull(),
  /** NULL (0056 del CRM) = comprador sin cuenta corriente: entonces hay `shopOrderId` + `clerkUserId`. */
  codigocliente: text("codigocliente"),
  /** Pedido de la tienda (`shop.orders.id`) al que corresponde; sin FK (otro esquema). */
  shopOrderId: uuid("shop_order_id"),
  /** Quién lo subió; dueño del comprobante cuando no hay `codigocliente`. */
  clerkUserId: text("clerk_user_id"),
  razonsocial: text("razonsocial").notNull(),
  cuit: text("cuit").notNull(),
  clientEmail: text("client_email"),
  amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
  currency: text("currency").notNull(),
  paidOn: date("paid_on").notNull(),
  method: text("method").notNull(),
  methodOther: text("method_other"),
  notes: text("notes"),
  status: text("status").notNull(),
  processingStartedAt: timestamp("processing_started_at", { withTimezone: true }),
  rejectReason: text("reject_reason"),
  declaredContentType: text("declared_content_type").notNull(),
  declaredSize: integer("declared_size").notNull(),
  fileKey: text("file_key"),
  fileMime: text("file_mime"),
  fileSize: integer("file_size"),
  fileOriginalName: text("file_original_name"),
  fileSha256: text("file_sha256"),
  convertedFrom: text("converted_from"),
  emailStatus: text("email_status").notNull(),
  emailError: text("email_error"),
  emailSentAt: timestamp("email_sent_at", { withTimezone: true }),
  emailAttempts: integer("email_attempts").notNull(),
  emailLastAttemptAt: timestamp("email_last_attempt_at", { withTimezone: true }),
  loadedAt: timestamp("loaded_at", { withTimezone: true }),
  alegraPaymentNumber: text("alegra_payment_number"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  submittedAt: timestamp("submitted_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
});

/**
 * Sucursales del tenant (`public.sucursales`, change `sucursales-igz-mdp`, migración 0041 del CRM).
 * SELECT por COLUMNA (0041, ampliado con `schedule` y `schedule_exceptions` en la 0051): quedan
 * afuera `id`, `maestra`, `deposito_alegra_id` y los timestamps, y
 * cualquier columna futura (p. ej. la cuenta de Alegra) hasta que una migración del CRM la conceda.
 * Declarar acá una columna no concedida rompería toda la consulta (`permission denied`).
 */
export const crmSucursales = publico.table("sucursales", {
  tenantId: text("tenant_id").notNull(),
  slug: text("slug").notNull(),
  nombre: text("nombre").notNull(),
  direccion: text("direccion").notNull(),
  ciudad: text("ciudad").notNull(),
  provincia: text("provincia").notNull(),
  whatsapp: text("whatsapp").notNull(),
  /** Destino del aviso de pedido nuevo (0054 del CRM, GRANT por columna); null = sin destinatario propio. */
  emailPedidos: text("email_pedidos"),
  horario: text("horario").notNull(),
  /** Horario semanal (shape de `tenants.schedule`); `{}` = sin configurar. GRANT de la 0051. */
  schedule: jsonb("schedule").$type<unknown>().notNull(),
  /** Excepciones (feriados, cierres, horario especial); `[]` = ninguna. GRANT de la 0051. */
  scheduleExceptions: jsonb("schedule_exceptions").$type<unknown>().notNull(),
  aceptaRetiro: boolean("acepta_retiro").notNull(),
  aceptaEnvio: boolean("acepta_envio").notNull(),
  envioCiudades: text("envio_ciudades").array().notNull(),
  orden: integer("orden").notNull(),
  activa: boolean("activa").notNull(),
  predeterminada: boolean("predeterminada").notNull(),
  /** Código postal de despacho (4 dígitos, 0122 del CRM); null = no se cotiza con transportistas desde ahí. */
  cp: text("cp"),
});

/**
 * Cuenta de Alegra de cada sucursal (`public.sucursales_cuenta_shop`, migración 0115 del CRM): slug de
 * la cuenta ('principal' o el de la secundaria activa) por sucursal. Sólo el par; `cuenta_alegra_id`
 * y `alegra_cuentas` siguen cerradas. Sucursal sin cuenta asignada: sin fila. La lee
 * `leerSucursalesDeCuenta` de forma tolerante (sin la vista, ninguna sucursal es propia).
 */
export const crmSucursalesCuenta = publico
  .view("sucursales_cuenta_shop", {
    tenantId: text("tenant_id").notNull(),
    slug: text("slug").notNull(),
    cuenta: text("cuenta").notNull(),
  })
  .existing();

/**
 * Interruptor de stock propio por tienda (`public.tiendas_shop`, migración 0117 del CRM, change
 * `tiendas-separadas`): una fila por cuenta de Alegra del tenant ('principal' siempre, el slug de cada
 * secundaria activa) con `stock_solo_propio`. Encendido, la tienda de esa cuenta sólo usa las
 * sucursales de su cuenta (`crmSucursalesCuenta`). `precios_fuente_cuenta` sigue cerrada: sólo la
 * vista abre el par. La lee `leerAlcanceTienda` de forma tolerante (sin la vista o sin permiso, sin
 * recorte: como antes).
 */
export const crmTiendas = publico
  .view("tiendas_shop", {
    tenantId: text("tenant_id").notNull(),
    cuenta: text("cuenta").notNull(),
    stockSoloPropio: boolean("stock_solo_propio").notNull(),
  })
  .existing();

/**
 * Zonas: provincia -> sucursal (`public.zonas`, migración 0041 del CRM). SELECT de la tabla entera
 * (no tiene nada sensible). Una fila por provincia y tenant; sin fila = sucursal predeterminada.
 */
export const crmZonas = publico.table("zonas", {
  id: uuid("id").notNull(),
  tenantId: text("tenant_id").notNull(),
  provinciaClave: text("provincia_clave").notNull(),
  provincia: text("provincia").notNull(),
  sucursal: text("sucursal").notNull(),
  facturaSucursal: text("factura_sucursal"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
});

/**
 * Stock por (producto, sucursal) (`public.catalog_stock_sucursal`, change `sucursales-igz-mdp`,
 * migración 0042 del CRM). SELECT por COLUMNA: `item_id_cuenta` (id del ítem en la cuenta de esa
 * sucursal), `origen` y `synced_at` NO se conceden. `alegraId` es el de `catalog_products` (el
 * mismo que `crmCatalogo.alegraId`, sintético `<cuenta>:<id>` para un producto de una sola cuenta
 * secundaria). Una fila ausente vale 0 sólo para un producto inventariable (`stock` no nulo en
 * `crmCatalogo`). Es el stock BRUTO de la cuenta: la reserva se resta con
 * `shop.stock_reservado_sucursal`.
 */
export const crmStockSucursal = publico.table("catalog_stock_sucursal", {
  tenantId: text("tenant_id").notNull(),
  sucursal: text("sucursal").notNull(),
  alegraId: text("alegra_id").notNull(),
  stock: numeric("stock").notNull(),
  leidoAt: timestamp("leido_at", { withTimezone: true }),
});

/**
 * Reglas de venta del tenant (`public.reglas_venta`, migración 0045 del CRM): UNA fila por tenant
 * (PK `tenant_id`), SELECT de la tabla entera. Sin fila (tenant nuevo) el Shop usa los mismos
 * defaults que el CRM (`REGLAS_VENTA_DEFAULT` en `sucursales-repo.ts`). `reservaDias` = 0 significa
 * que la reserva nunca vence.
 */
export const crmReglasVenta = publico.table("reglas_venta", {
  tenantId: text("tenant_id").notNull(),
  respaldoEnvio: boolean("respaldo_envio").notNull(),
  retiroSinStock: text("retiro_sin_stock").$type<"bloquear" | "ofrecer">().notNull(),
  trasladoDias: integer("traslado_dias").notNull(),
  reservaDias: integer("reserva_dias").notNull(),
  avisoSinContactarHoras: integer("aviso_sin_contactar_horas").notNull(),
  contactoHorasHabiles: integer("contacto_horas_habiles").notNull(),
  /**
   * Texto de la confirmación del pedido (rebanada C). Vacío = el texto por defecto del Shop.
   * Admite `{plazo}` y `{whatsapp}`. Llega con una migración del CRM que puede no estar aplicada
   * todavía: NO se lee junto con el resto de las reglas (ver `leerMensajeConfirmacion`).
   */
  mensajeConfirmacion: text("mensaje_confirmacion").notNull(),
  /**
   * Envío a domicilio configurable desde el CRM (change `envio-gratis-configurable`, rebanada A).
   * Llegan con una migración del CRM que puede no estar aplicada todavía: NO se leen junto con el
   * resto de las reglas (ver `leerConfigEnvio` en sucursales-repo.ts). Los NULL de alcance, modo y
   * mínimo significan "sin configurar"; el CHECK del CRM impide encender el envío gratis sin ellos.
   */
  envioDomicilioActivo: boolean("envio_domicilio_activo").notNull(),
  envioGratisActivo: boolean("envio_gratis_activo").notNull(),
  envioGratisAlcance: text("envio_gratis_alcance").$type<"pais" | "provincias">(),
  /** Claves de provincia (`claveProvincia`), como `zonas.provincia_clave`. */
  envioGratisProvincias: text("envio_gratis_provincias").array().notNull(),
  envioGratisMinimoModo: text("envio_gratis_minimo_modo").$type<"sin_minimo" | "desde">(),
  /** Sin impuestos; sólo con modo `desde`. */
  envioGratisMinimo: numeric("envio_gratis_minimo", { precision: 12, scale: 2 }),
  /**
   * Plazo de despacho del envío a domicilio (migración 0093 del CRM): si se muestra y en cuántos
   * días hábiles sale el pedido (1..30, CHECK en el CRM). Como las de envío, NO se leen junto con
   * el resto de las reglas (ver `leerConfigDespacho` en sucursales-repo.ts).
   */
  despachoVisible: boolean("despacho_visible").notNull(),
  despachoDiasHabiles: integer("despacho_dias_habiles").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
});

/**
 * Medios de pago del Shop (`public.medios_pago_shop`, rebanada C del change `sucursales-igz-mdp`),
 * editables en el admin del CRM. SELECT de la tabla entera para `shop_app`. El pedido guarda el
 * `slug` en `orders.pago_metodo`. `cobro_online` no cambia nada todavía (no hay integración): el
 * Shop lo trata como manual. La migración del CRM puede no estar aplicada: toda lectura tolera que
 * la tabla no exista (`medios-pago-repo.ts`).
 */
export const crmMediosPagoShop = publico.table("medios_pago_shop", {
  id: uuid("id").notNull(),
  tenantId: text("tenant_id").notNull(),
  slug: text("slug").notNull(),
  nombre: text("nombre").notNull(),
  instrucciones: text("instrucciones").notNull(),
  activo: boolean("activo").notNull(),
  aplicaRetiro: boolean("aplica_retiro").notNull(),
  aplicaEnvio: boolean("aplica_envio").notNull(),
  cobroOnline: boolean("cobro_online").notNull(),
  orden: integer("orden").notNull(),
  // Migración 0061 del CRM (destacado y ficha). La lista de precio que rige para el medio ya no
  // vive acá: la migración 0065 borró `id_lista_precios` y la lleva `lista_precio_condiciones`.
  destacarEnCatalogo: boolean("destacar_en_catalogo").notNull(),
  mostrarEnFicha: boolean("mostrar_en_ficha").notNull(),
  // Migración 0069 del CRM: 'publico' | 'cuenta_corriente' (el medio de las cuentas corrientes).
  audiencia: text("audiencia").notNull(),
  // Migración 0071 del CRM: etiquetas del medio [{texto, tono}], hasta 3. Se lee de forma tolerante
  // (`leerChipsMedio`): lo que no cumple el formato se descarta.
  chips: jsonb("chips").notNull(),
  // Migración 0073 del CRM: formas de pago del cobro en línea ('credito' | 'debito' | 'cuenta_mp').
  // Se lee en una consulta aparte, tolerante a la columna ausente (`opcionesCobroDeLosMedios`).
  opcionesCobro: text("opciones_cobro").array().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
});

/**
 * Qué lista de precio ONLINE rige para un medio de pago (`public.lista_precio_condiciones`,
 * migración 0065 del CRM, change `listas-precio-online`). SELECT de la tabla entera para
 * `shop_app`; el Shop NO ve las listas ni sus coeficientes ni costos: sólo el uuid de la lista,
 * que coincide con el `idPriceList` de los precios de la vista del catálogo. `cuotas` NULL = pago
 * único (el Shop de hoy sólo usa esa; las cuotas llegan con la rebanada D). La migración puede no
 * estar aplicada: toda lectura tolera que la tabla no exista (`medios-pago-repo.ts`).
 */
export const crmListaPrecioCondiciones = publico.table("lista_precio_condiciones", {
  id: uuid("id").notNull(),
  tenantId: text("tenant_id").notNull(),
  listaId: uuid("lista_id").notNull(),
  medioSlug: text("medio_slug").notNull(),
  cuotas: integer("cuotas"),
  // Mínimo CON impuestos para ofrecer esa cantidad de cuotas (migración 0066 del CRM, change
  // `payway-cobro`). numeric -> string; NULL = sin mínimo. Aditiva: el SELECT es de tabla entera.
  montoMinimo: numeric("monto_minimo", { precision: 14, scale: 2 }),
  // Tarjetas a las que aplica esa cantidad de cuotas (migración 0074 del CRM, change
  // `cuotas-en-el-formulario`): ids canónicos de `lib/pagos/marcas.ts`; NULL = todas. Se lee en una
  // consulta aparte, tolerante a la columna ausente (`marcasDeLasCondiciones`).
  marcas: text("marcas").array(),
  // Forma de pago a la que aplica la lista del pago único (migración 0076 del CRM, change
  // `listas-por-forma-de-pago`): credito | debito | cuenta_mp; NULL = todas. Se lee en una consulta
  // aparte, tolerante a la columna ausente (`formasDeLasCondiciones`).
  forma: text("forma"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
});

/**
 * Cuentas bancarias del Shop para pagos por transferencia (`public.cuentas_bancarias_shop`,
 * migración 0055 del CRM, change `pago-transferencia-comprobante`). SELECT POR COLUMNA para
 * `shop_app`: quedan afuera `created_at` y `updated_at` (declararlos rompería la consulta con
 * `permission denied`). Los montos son `numeric` (llegan como string); `sucursal_slugs` es el
 * array de slugs de `public.sucursales` cuando `todas_las_sucursales` es false. La migración del
 * CRM puede no estar aplicada: toda lectura tolera que la tabla no exista
 * (`cuentas-bancarias-repo.ts`).
 */
export const crmCuentasBancariasShop = publico.table("cuentas_bancarias_shop", {
  id: uuid("id").notNull(),
  tenantId: text("tenant_id").notNull(),
  alias: text("alias").notNull(),
  cbu: text("cbu").notNull(),
  banco: text("banco").notNull(),
  titular: text("titular").notNull(),
  cuit: text("cuit").notNull(),
  todasLasSucursales: boolean("todas_las_sucursales").notNull(),
  sucursalSlugs: text("sucursal_slugs").array().notNull(),
  montoMin: numeric("monto_min", { precision: 14, scale: 2 }),
  montoMax: numeric("monto_max", { precision: 14, scale: 2 }),
  activa: boolean("activa").notNull(),
  predeterminada: boolean("predeterminada").notNull(),
  orden: integer("orden").notNull(),
});

/**
 * Atributos técnicos estructurados por producto (`public.catalog_atributos`, migración 0049 del
 * CRM; catálogo asistido fase 2). SELECT POR COLUMNA: `fuente` y `updated_at` NO se conceden (la
 * precedencia manual > pdf > nombre la resuelve el CRM al escribir; el Shop lee el valor que
 * quedó). Una fila por (tenant, producto, clave); `alegraId` es el de `crmCatalogo`. La migración
 * puede no estar aplicada: el Shop lo averigua antes de usarla (`catalogo-atributos-disponibles.ts`)
 * y, sin ella, filtra con los patrones del nombre como en la fase 1.
 */
export const crmAtributos = publico.table("catalog_atributos", {
  tenantId: text("tenant_id").notNull(),
  alegraId: text("alegra_id").notNull(),
  clave: text("clave").notNull(),
  valorNum: numeric("valor_num"),
  valorTexto: text("valor_texto"),
});

/**
 * Modalidades de venta sin stock (`public.modalidades_sin_stock`, migración 0094 del CRM; SELECT
 * para `shop_app`). La migración puede no estar aplicada: `venta-sin-stock-repo.ts` lee con
 * tolerancia y, sin ella, el Shop se comporta como siempre. `plazoDias` null = "a coordinar".
 */
export const crmModalidadesSinStock = publico.table("modalidades_sin_stock", {
  id: uuid("id").primaryKey(),
  tenantId: text("tenant_id").notNull(),
  nombre: text("nombre").notNull(),
  texto: text("texto").notNull(),
  plazoDias: integer("plazo_dias"),
  flujo: text("flujo").notNull(),
  activa: boolean("activa").notNull(),
});

/**
 * `time` sin zona. drizzle lo declara como "time" y Postgres lo informa como "time without time
 * zone": el contrato de columnas compara con `format_type`, así que se declara con el nombre completo.
 * Llega como texto "HH:MM:SS".
 */
const horaSinZona = customType<{ data: string }>({
  dataType() {
    return "time without time zone";
  },
});

/**
 * Métodos de envío por zona (`public.metodos_envio`, change `envio-por-zona-con-tarifa`, migración
 * 0101 del CRM). SELECT de la tabla entera (nada sensible: el ítem de Alegra se copia al pedido).
 * `tenant_id = shopTenantId()` en toda lectura. El CRM es el dueño; el Shop sólo lee. Con el flag
 * `envio-por-zona` apagado el Shop ni las consulta.
 */
export const crmMetodosEnvio = publico.table("metodos_envio", {
  id: uuid("id").notNull(),
  tenantId: text("tenant_id").notNull(),
  slug: text("slug").notNull(),
  nombre: text("nombre").notNull(),
  /** `tarifa_zona` | `transportista` (0122). */
  tipo: text("tipo").notNull(),
  activo: boolean("activo").notNull(),
  orden: smallint("orden").notNull(),
  /** `claveProvincia` (ej. `buenosaires`): el método sólo aplica en esa provincia. NULL sólo en un transportista. */
  provinciaClave: text("provincia_clave"),
  /**
   * Id del transportista (`lib/envios`), sólo con `tipo = 'transportista'` (0122 del CRM). La leen sólo las
   * consultas de `lib/envios/repo.ts`: nombrarla en `leerMetodosEnvio` dejaría sin «Envío rápido» a una base
   * sin la 0122.
   */
  proveedor: text("proveedor"),
  /** Slug de `sucursales`; null = sin condición de origen. */
  sucursalOrigen: text("sucursal_origen"),
  /** Días operativos ISO (1 = lunes … 5 = viernes). */
  diasOperativos: smallint("dias_operativos").array().notNull(),
  /** "HH:MM:SS" en hora argentina. */
  horaCorte: horaSinZona("hora_corte").notNull(),
  margenMin: smallint("margen_min").notNull(),
  promesa: text("promesa").notNull(),
  avisoFeriados: text("aviso_feriados").notNull(),
  gratisAplica: boolean("gratis_aplica").notNull(),
  itemAlegraId: text("item_alegra_id"),
  itemAlegraIva: numeric("item_alegra_iva", { precision: 5, scale: 2 }).notNull(),
  config: jsonb("config").$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
});

/**
 * Zonas de un método (`public.metodos_envio_zonas`, 0101 del CRM). `geometria` = `coordinates` de un
 * GeoJSON MultiPolygon en [lon, lat]; `[]` = sin dibujo (vive de sus entradas). Precio FINAL con IVA.
 */
export const crmMetodosEnvioZonas = publico.table("metodos_envio_zonas", {
  id: uuid("id").notNull(),
  metodoId: uuid("metodo_id").notNull(),
  nombre: text("nombre").notNull(),
  precio: numeric("precio", { precision: 12, scale: 2 }).notNull(),
  /** Si dos zonas se superponen, gana la de menor orden. */
  orden: smallint("orden").notNull(),
  activa: boolean("activa").notNull(),
  geometria: jsonb("geometria").$type<number[][][][]>().notNull(),
});

/**
 * Peso y medidas de cada producto (`public.catalog_datos_envio`). SELECT por COLUMNA (0122 del CRM): peso en kg y
 * lados en cm, cualquiera puede faltar.
 */
export const crmCatalogDatosEnvio = publico.table("catalog_datos_envio", {
  tenantId: text("tenant_id").notNull(),
  alegraId: text("alegra_id").notNull(),
  pesoKg: numeric("peso_kg", { precision: 10, scale: 3 }),
  altoCm: numeric("alto_cm", { precision: 8, scale: 2 }),
  anchoCm: numeric("ancho_cm", { precision: 8, scale: 2 }),
  largoCm: numeric("largo_cm", { precision: 8, scale: 2 }),
});

/** Peso y medidas típicos de una categoría de la tienda (`public.categoria_datos_envio`, 0122 del CRM). */
export const crmCategoriaDatosEnvio = publico.table("categoria_datos_envio", {
  tenantId: text("tenant_id").notNull(),
  categoriaId: uuid("categoria_id").notNull(),
  pesoKg: numeric("peso_kg", { precision: 10, scale: 3 }).notNull(),
  altoCm: numeric("alto_cm", { precision: 8, scale: 2 }).notNull(),
  anchoCm: numeric("ancho_cm", { precision: 8, scale: 2 }).notNull(),
  largoCm: numeric("largo_cm", { precision: 8, scale: 2 }).notNull(),
});

/** Respaldo de una zona por localidad Georef o CP (`public.metodos_envio_zona_entradas`, 0101 del CRM). */
export const crmMetodosEnvioEntradas = publico.table("metodos_envio_zona_entradas", {
  id: uuid("id").notNull(),
  zonaId: uuid("zona_id").notNull(),
  metodoId: uuid("metodo_id").notNull(),
  /** `georef` (id de localidad) | `cp` (4 dígitos o CPA). */
  tipo: text("tipo").notNull(),
  valor: text("valor").notNull(),
  etiqueta: text("etiqueta").notNull(),
  /** `claveTexto` del nombre de la localidad (georef) o del CP. */
  nombreNorm: text("nombre_norm").notNull(),
});

/**
 * Localidades que atiende el método (`public.metodos_envio_localidades`, 0101 del CRM): abreviaturas
 * del autocompletado ("mdp"), centro y rectángulo para estimar el precio antes de tener la dirección.
 */
export const crmMetodosEnvioLocalidades = publico.table("metodos_envio_localidades", {
  id: uuid("id").notNull(),
  metodoId: uuid("metodo_id").notNull(),
  georefId: text("georef_id").notNull(),
  etiqueta: text("etiqueta").notNull(),
  nombreNorm: text("nombre_norm").notNull(),
  abreviaturas: text("abreviaturas").array().notNull(),
  centroLat: numeric("centro_lat", { precision: 9, scale: 6 }),
  centroLon: numeric("centro_lon", { precision: 9, scale: 6 }),
  bboxSur: numeric("bbox_sur", { precision: 9, scale: 6 }),
  bboxOeste: numeric("bbox_oeste", { precision: 9, scale: 6 }),
  bboxNorte: numeric("bbox_norte", { precision: 9, scale: 6 }),
  bboxEste: numeric("bbox_este", { precision: 9, scale: 6 }),
});

/**
 * Reglas de envío gratis por zona (`public.envio_gratis_reglas`, 0120 del CRM, change
 * `envio-gratis-por-zona`): cada regla con su mínimo SIN impuestos (numeric → string; NULL = sin
 * mínimo). SELECT de tabla para `shop_app`; el Shop declara sólo lo que lee. La migración puede no
 * estar aplicada: la lectura (`leerConfigEnvio`) cae a las columnas viejas de `reglas_venta`.
 */
export const crmEnvioGratisReglas = publico.table("envio_gratis_reglas", {
  id: uuid("id").notNull(),
  tenantId: text("tenant_id").notNull(),
  nombre: text("nombre").notNull(),
  activo: boolean("activo").notNull(),
  orden: integer("orden").notNull(),
  minimo: numeric("minimo", { precision: 12, scale: 2 }),
});

/**
 * Destinos de cada regla (`public.envio_gratis_regla_destinos`, 0120 del CRM): `pais`, `provincia`
 * (`provincia_clave` = `claveProvincia`) o `localidad` (Georef: id, etiqueta "X — Provincia",
 * `nombre_norm` y abreviaturas en `claveTexto`, centro y rectángulo best-effort). Un destino es de UNA
 * sola regla del tenant (UNIQUE parciales en el CRM). El rectángulo nunca viaja al navegador.
 */
export const crmEnvioGratisReglaDestinos = publico.table("envio_gratis_regla_destinos", {
  id: uuid("id").notNull(),
  reglaId: uuid("regla_id").notNull(),
  tenantId: text("tenant_id").notNull(),
  tipo: text("tipo").notNull(),
  provinciaClave: text("provincia_clave"),
  georefId: text("georef_id"),
  etiqueta: text("etiqueta"),
  nombreNorm: text("nombre_norm"),
  abreviaturas: text("abreviaturas").array().notNull(),
  bboxSur: numeric("bbox_sur", { precision: 9, scale: 6 }),
  bboxOeste: numeric("bbox_oeste", { precision: 9, scale: 6 }),
  bboxNorte: numeric("bbox_norte", { precision: 9, scale: 6 }),
  bboxEste: numeric("bbox_este", { precision: 9, scale: 6 }),
});
