import {
  pgTable,
  uuid,
  text,
  jsonb,
  timestamp,
  integer,
  bigint,
  boolean,
  numeric,
  date,
  smallint,
  time,
  index,
  uniqueIndex,
  unique,
  primaryKey,
  foreignKey,
  customType,
  type AnyPgColumn,
} from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"
import type { WeeklySchedule, ScheduleException } from "@/lib/schedule"
import type { ShopMarca, ShopTema } from "@/lib/tienda-online"
import type { ListasMostrador, PapelLista } from "@/lib/mostrador/config"
import type { EstadoPedido, RenglonPedido } from "@/lib/mostrador/pedido"
import type { ClientePedido, CondicionIva } from "@/lib/mostrador/clientes"
import type { EstadoAlegra, MotivoAlegra } from "@/lib/mostrador/codigos"
import type { Linea } from "@/lib/mostrador/lineas"

const bytea = customType<{ data: Buffer }>({
  dataType() { return "bytea" },
})

// Config por tenant — reemplaza las variables de entorno {PREFIX}_*
export const tenants = pgTable("tenants", {
  id: text("id").primaryKey(), // ej. "central-led"
  name: text("name").notNull(),
  subtitle: text("subtitle").notNull().default(""),
  logoPath: text("logo_path").notNull(),
  // Credenciales Alegra — ERP del portal (clientes, facturas, pagos, catálogo, cotizaciones).
  // Auth Basic email:token. alegraMock=true usa fixtures locales hasta tener el token real.
  alegraEmail: text("alegra_email").notNull().default(""),
  alegraToken: text("alegra_token").notNull().default(""),
  alegraMock: boolean("alegra_mock").notNull().default(false),
  whatsappNumber: text("whatsapp_number").notNull().default(""),
  resendFrom: text("resend_from").notNull(),
  // Mail de la empresa donde el portal avisa los comprobantes de pago informados por los
  // clientes. Vacío = la feature queda sin destino (el mail queda "skipped"). Se edita desde
  // Configuración del backoffice; el valor real vive en la DB, nunca en el repo.
  receiptsEmail: text("receipts_email").notNull().default(""),
  // Hosts COMPLETOS donde vive este tenant, coma-separados (ej. "crm.cliente.example").
  // Solo hace falta para dominios propios: el caso normal es el subdominio de la plataforma
  // ("avantec.plataforma.example"), que resuelve por el primer label = este `id` sin configurar nada.
  // Vivía en la env var `{PREFIX}_DOMAINS`; está acá para que dar de alta una empresa sea un
  // INSERT y no un redeploy. Ver src/lib/tenants.ts.
  domains: text("domains").notNull().default(""),
  // Datos legales para las páginas públicas de /legal (privacidad, términos, eliminación
  // de datos). Vacío = el dato no se cargó y la página lo muestra como "[pendiente: ...]".
  legalName: text("legal_name").notNull().default(""),
  legalTaxId: text("legal_tax_id").notNull().default(""),
  legalAddress: text("legal_address").notNull().default(""),
  legalEmail: text("legal_email").notNull().default(""),
  // Copiloto del operador en el inbox (ADR 0007). false = ni siquiera se ofrece el botón.
  // No alcanza con que la ai-api responda "no configurado": sin esto el operador ve un
  // "Asistente IA" que al tocarlo da error, que es peor que no tenerlo. Avantec todavía
  // no tiene copiloto (tenants.settings.assistAgentId vacío en la ai-api).
  copilotEnabled: boolean("copilot_enabled").notNull().default(true),
  aiApiUrl: text("ai_api_url").notNull().default(""),
  aiApiKey: text("ai_api_key").notNull().default(""),
  aiAgentId: text("ai_agent_id").notNull().default(""),
  // UUID del tenant en la ai-api (para auth de inbox/staff)
  aiTenantId: text("ai_tenant_id").notNull().default(""),
  // Horario de atención canónico: franjas por día en formato { monday: [{open,close}, ...],
  // ..., sunday: [] }. Un día sin franjas = cerrado. Lo consulta el ai-api
  // (GET /api/internal/business-hours) para saber si está abierto y a qué hora. Ver src/lib/schedule.ts.
  schedule: jsonb("schedule").$type<WeeklySchedule>().notNull().default(sql`'{}'::jsonb`),
  // Excepciones al horario semanal: feriados/vacaciones (cerrado) u horario especial en una
  // fecha puntual. El ai-api las recibe renderizadas como texto en el campo `notes` de la
  // respuesta del endpoint interno (ver exceptionsToNotes en src/lib/schedule.ts).
  scheduleExceptions: jsonb("schedule_exceptions").$type<ScheduleException[]>().notNull().default(sql`'[]'::jsonb`),
  // Condiciones de pago mostradas por el agente. Ej: [{ method: "Transferencia", discount: "5%" }]
  paymentConditions: jsonb("payment_conditions").notNull().default([]),
  // Chat del Shop (0078), editables en Datos → Chat de la tienda. Vacíos = el Shop usa sus
  // textos por defecto (apps/clientes/src/lib/chat-ia-textos.ts). Validación: src/lib/chat-tienda.ts.
  chatEmptyState: text("chat_empty_state").notNull().default(""),
  chatSuggestions: jsonb("chat_suggestions").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  // Shop del tenant (0084). shopUrl = URL pública (enlaces); shopInternalUrl = base del ping de
  // revalidación. El secreto del ping NO va acá: env SHOP_CRM_SECRET_<SLUG>. '' = sin Shop propio
  // (rige el par histórico de envs). Ver src/lib/shop-destino.ts.
  shopUrl: text("shop_url").notNull().default(""),
  shopInternalUrl: text("shop_internal_url").notNull().default(""),
  // Shops ADICIONALES del tenant (0099, change `dominios-clerk-por-host`): mismo código, otro dominio.
  // Lista de `{ etiqueta, url, urlInterna? }`; el principal sigue siendo shopUrl/shopInternalUrl.
  // Llega sin validar: la lee `parsearDestinosExtra` (src/lib/shop-destino.ts). El secreto de cada
  // uno NO va acá: env SHOP_CRM_SECRET_<SLUG>__<ETIQUETA>. Sin GRANT a `shop_app` (el Shop no la lee).
  shopDestinosExtra: jsonb("shop_destinos_extra").$type<unknown[]>().notNull().default(sql`'[]'::jsonb`),
  // Marca de la tienda (0085): '{}' = el Shop se ve como siempre. Forma y validación en
  // src/lib/tienda-online.ts; el Shop (`shop_app`) la lee con GRANT por columna.
  shopMarca: jsonb("shop_marca").$type<ShopMarca>().notNull().default(sql`'{}'::jsonb`),
  shopTema: jsonb("shop_tema").$type<ShopTema>().notNull().default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
})

// Operadores del backoffice — empleados que usan la sección /admin
export const adminUsers = pgTable(
  "admin_users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    email: text("email").notNull(),
    name: text("name").notNull(),
    // 'operator': puede usar el inbox y responder mensajes
    // 'superadmin': todo lo anterior + gestión de usuarios
    role: text("role").notNull().default("operator"),
    // Departamentos del operador (multi): un operador puede atender varias áreas (ej.
    // ['ventas', 'asesoramiento-tecnico']). Slugs, mismo formato que la tabla departments.
    // Se usa para el routing automático: matchea si el depto del handoff está incluido.
    departments: text("departments").array().notNull().default(sql`'{}'::text[]`),
    // Canales del inbox que el usuario puede ver (claves de canalKey(): channel_account_id, o
    // "canal:<canal>" sin cuenta). NULL = todos; {} = ninguno; lista = solo esos. Solo restringe a
    // los operadores (admin/superadmin son exentos). Sin default: los usuarios existentes quedan
    // en NULL y ven lo mismo que antes. Ver lib/canal-acceso.ts (0092).
    canalesPermitidos: text("canales_permitidos").array(),
    // Secciones del backoffice que el usuario puede ver (claves tildables de lib/secciones.ts).
    // NULL = default del rol; lista = exactamente esas; {} = ninguna tildable. Superadmin y
    // «compras» la ignoran. Sin default: los existentes quedan en NULL (0106).
    seccionesPermitidas: text("secciones_permitidas").array(),
    // Ver precio de costo. NULL = default del rol (admin+); true/false = explícito. Superadmin
    // siempre ve; «compras» nunca. Ver puedeVerCostos en lib/secciones.ts (0106).
    verCostos: boolean("ver_costos"),
    // Presencia para asignación de handoff: 'available' = el operador está atendiendo y
    // puede recibir conversaciones; 'away' = no se le asignan. Distinto de "cuenta activa"
    // (passwordHash): existir ≠ estar disponible ahora. Default 'away'. Ver ADR 0006.
    availability: text("availability").notNull().default("away"),
    availabilityChangedAt: timestamp("availability_changed_at", { withTimezone: true }),
    // null mientras el usuario no haya aceptado la invitación y seteado contraseña
    passwordHash: text("password_hash"),
    // Las cookies `admin-session` emitidas ANTES de esta fecha dejan de valer (lo setea
    // reset-password). NULL = no se revocó nada. Ver getGuardedAdminSession (0075).
    sessionsRevokedBefore: timestamp("sessions_revoked_before", { withTimezone: true }),
    // Verificación en dos pasos (TOTP), 0096. Obligatoria para admin/superadmin. Ver lib/admin-2fa.ts.
    // Secreto cifrado (AES-256-GCM); NULL = sin 2FA.
    totpSecretEnc: text("totp_secret_enc"),
    totpEnabledAt: timestamp("totp_enabled_at", { withTimezone: true }),
    // Último paso de 30 s aceptado: un código no vale dos veces.
    totpLastStep: bigint("totp_last_step", { mode: "number" }),
    // SHA-256 de los códigos de respaldo sin usar.
    totpRecoveryHashes: text("totp_recovery_hashes").array().notNull().default(sql`'{}'::text[]`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("admin_users_email").on(t.email)],
)

/**
 * Códigos de acceso al portal del cliente (send-code / verify-code), en el servidor (0075).
 *
 * Antes el código, su vencimiento y el contador de intentos viajaban dentro de la cookie
 * sellada `portal-otp`: como el servidor no guardaba nada, reenviar la cookie original dejaba
 * el contador en cero y los 6 dígitos se forzaban en la ventana de 10 minutos. Ahora la cookie
 * lleva sólo el `id` de esta fila.
 *
 *  - `codeHash`: HMAC del código (ver src/lib/portal-otp.ts). El código en claro sólo existe
 *    en el email.
 *  - `intentos`: lo incrementa verify-code en el MISMO UPDATE que lee el hash (atómico).
 *  - `consumedAt`: un código vale una sola vez.
 */
export const portalOtps = pgTable(
  "portal_otps",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    /** Documento normalizado (sólo dígitos) con el que se pidió el código. */
    identifier: text("identifier").notNull(),
    /** Id de Alegra del contacto resuelto al pedir el código: verify-code no lo vuelve a buscar. */
    codigocliente: text("codigocliente").notNull(),
    codeHash: text("code_hash").notNull(),
    intentos: integer("intentos").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("po_tenant_identifier").on(t.tenantId, t.identifier, t.createdAt),
    index("po_expira").on(t.expiresAt),
  ],
)

// Catálogo de departamentos por tenant — se usa como fuente única para:
// (a) el select del formulario de usuarios en el backoffice, y
// (b) el catálogo de derivación que ai-api inyecta en el agente vía /api/internal/departments.
// Los valores guardados en admin_users.departments (array) y en conversation_assignments.department
// referencian `key` (slug estable). `label` es el nombre visible y se puede renombrar
// sin migrar datos. La lista es editable por tenant (no todos tienen "Cuentas Corrientes").
export const departments = pgTable(
  "departments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    key: text("key").notNull(),
    label: text("label").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("departments_tenant_key").on(t.tenantId, t.key)],
)

// Tokens para recuperar contraseña e invitaciones (mismo flujo):
// se genera un token aleatorio, se guarda el hash SHA-256, se envía el token plano por email.
export const adminPasswordTokens = pgTable(
  "admin_password_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => adminUsers.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    type: text("type").notNull(), // 'reset' | 'invite'
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("apt_token_hash").on(t.tokenHash)],
)

// Condiciones comerciales por cliente dentro de un tenant.
// Flexxus no las almacena, por eso viven en nuestra DB.
export const clientCommercialConditions = pgTable(
  "client_commercial_conditions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
    codigocliente: text("codigocliente").notNull(),
    condicionPago: text("condicion_pago").notNull(),
    plazoDias: integer("plazo_dias").notNull().default(30),
    listaPrecios: text("lista_precios").notNull().default(""),
    descuentos: jsonb("descuentos").notNull().default([]), // { concepto, porcentaje }[]
    vendedor: jsonb("vendedor").notNull().default({}), // { nombre, telefono, email }
    transporte: jsonb("transporte").notNull().default({}), // { modalidad, observaciones }
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("ccc_tenant_cliente").on(t.tenantId, t.codigocliente)],
)

// Listas de precios cargadas desde Excel (temporal hasta integrar Alegra)
// Cada lista tiene N columnas de precio (ej: "Público", "Distribuidor", "Especial")
// configuradas en priceColumns: { key: "lista1", label: "Precio público" }[]
export const priceLists = pgTable("price_lists", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: text("tenant_id").notNull().references(() => tenants.id),
  name: text("name").notNull(), // ej: "Cables de acometida"
  category: text("category").notNull(), // ej: "cables-acometida"
  // [{ key: "lista1", label: "Precio público" }, ...]
  priceColumns: jsonb("price_columns").notNull().default([]),
  fileData: bytea("file_data"),
  fileName: text("file_name"),
  active: boolean("active").notNull().default(true),
  uploadedAt: timestamp("uploaded_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
})

// Productos parseados del Excel de lista de precios
export const catalogItems = pgTable(
  "catalog_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    priceListId: uuid("price_list_id").notNull().references(() => priceLists.id, { onDelete: "cascade" }),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    code: text("code").notNull(),
    description: text("description").notNull(),
    // { lista1: "14341.17", lista2: "12487.55", lista3: "0.00" }
    prices: jsonb("prices").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("ci_tenant_code").on(t.tenantId, t.code),
    index("ci_price_list").on(t.priceListId),
  ],
)

// ── Catálogo cacheado desde Alegra (híbrido: cache local para navegar/buscar; el
// precio/stock exacto se confirma en vivo en el momento decisivo). Ver ADR catálogo Alegra. ──

// Categorías de ítems de Alegra (espejo local). Refrescadas por la sync.
export const catalogCategories = pgTable(
  "catalog_categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    alegraId: text("alegra_id").notNull(),
    name: text("name").notNull(),
    parentAlegraId: text("parent_alegra_id"), // null = categoría raíz
    status: text("status").notNull().default("active"), // 'active' | 'inactive' (stale)
    syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("cat_tenant_alegra").on(t.tenantId, t.alegraId)],
)

// Productos de Alegra (espejo local). El precio/stock acá es un SNAPSHOT de la última sync,
// para mostrar y buscar; para el número exacto se confirma en vivo (getItemsLive). Ver ADR.
export const catalogProducts = pgTable(
  "catalog_products",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    alegraId: text("alegra_id").notNull(),
    code: text("code"), // = reference de Alegra (puede faltar en algunos ítems)
    name: text("name").notNull(),
    description: text("description"),
    categoryAlegraId: text("category_alegra_id"),
    // Todas las listas de precio del ítem: [{ idPriceList, name, price }] (diseño flexible)
    prices: jsonb("prices").notNull().default([]),
    stock: numeric("stock"), // snapshot de inventario
    // OJO: `status` NO es el estado de Alegra, es "visto en la última corrida del sync":
    // lo que no aparece se marca 'inactive' (baja lógica). El estado real de Alegra vive en
    // `alegraStatus`. Eran lo mismo y se pisaban; por eso ahora son dos columnas.
    status: text("status").notNull().default("active"), // 'active' | 'inactive' (stale/baja)
    /** Estado que Alegra le pone al ítem ('active' | 'inactive'). null = todavía no sincronizado. */
    alegraStatus: text("alegra_status"),
    /** No es nativa de Alegra: sale de customFields. La vidriera filtra por acá. */
    brand: text("brand"),
    /**
     * Para el precio final con IVA. SUMA de raw.tax (alegra-impuestos.ts = alegra_suma_impuestos,
     * 0037): la escribe el mapper de la sync y del webhook; no es generada a propósito.
     */
    ivaPorcentaje: numeric("iva_porcentaje", { precision: 5, scale: 2 }),
    /**
     * Costo unitario SIN IVA (inventory.unitCost de Alegra; 0063). NULL = sin costo. Lo escribe la
     * sync/webhook con frescura por fila. NUNCA lo lee shop_app (no está en la vista del Shop).
     */
    costo: numeric("costo", { precision: 14, scale: 4 }),
    /** Costo sobre el que se calculó el precio vigente (0063). Lo gobierna la retención (rebanada B). */
    costoAplicado: numeric("costo_aplicado", { precision: 14, scale: 4 }),
    /**
     * Precios online vigentes [{idPriceList,name,price,main}] (neto sin IVA), materializados por
     * `aplicar_precios_online` (0064). '[]' = sin precio online. shop_app todavía no los lee.
     */
    preciosOnline: jsonb("precios_online").notNull().default(sql`'[]'::jsonb`),
    /**
     * Precios de las listas PRIVADAS [{idPriceList,name,price}] (neto sin IVA; 0068, change
     * `listas-cuenta-corriente`). NUNCA va en `precios_online` ni en la vista pública
     * `catalog_products_shop`: shop_app solo la lee por `catalog_products_shop_privados`.
     */
    preciosOnlinePrivados: jsonb("precios_online_privados").notNull().default(sql`'[]'::jsonb`),
    /** Precio online de la lista de referencia (para ordenar y filtrar en el admin). */
    precioOnlineRef: numeric("precio_online_ref", { precision: 14, scale: 2 }),
    preciosOnlineAt: timestamp("precios_online_at", { withTimezone: true }),
    /**
     * Campañas no terminadas (o terminadas hace < 24 h) que alcanzan al producto, con su precio por
     * lista PÚBLICA (neto sin IVA). [{id, reglaId, inicio, fin, pct, unidades, precios:[{idPriceList,
     * price}]}], ordenadas por inicio; NULL = ninguna. La escribe `aplicar_campanias_online` (0095).
     */
    campaniasOnline: jsonb("campanias_online"),
    /** El ítem COMPLETO como lo devuelve Alegra. Nada se descarta. ~2,5 KB por ítem. */
    raw: jsonb("raw").$type<Record<string, unknown>>(),
    /**
     * Precios crudos de Alegra (raw->'price'), generada STORED (0037) para que la vista
     * catalog_products_shop no destoastee `raw` en cada lectura del Shop. raw NULL → [].
     */
    preciosAlegra: jsonb("precios_alegra").generatedAlwaysAs(sql`coalesce("raw"->'price', '[]'::jsonb)`),
    images: jsonb("images").notNull().default([]),
    syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
    /**
     * Momento en que se le PIDIÓ a Alegra el dato de esta fila (la sync pasa su inicio; el
     * webhook, el instante previo a su GET). El upsert sólo pisa las columnas de Alegra si su
     * lectura es igual o más nueva (lib/catalog-products-repo.ts). NULL = −∞ (filas viejas).
     */
    alegraLeidoAt: timestamp("alegra_leido_at", { withTimezone: true }),
    /** Quién hizo esa lectura: 'sync' | 'webhook'. */
    leidoPor: text("leido_por"),
    /**
     * Cuenta de Alegra de la que sale la fila (change `sucursales-igz-mdp`, rebanada D, catálogo
     * unión). NULL = cuenta PRINCIPAL del tenant (todas las filas de hoy). Una fila con `cuentaId`
     * es un producto que vive SOLO en esa cuenta secundaria. `stock` = stock de la cuenta de origen.
     */
    cuentaId: uuid("cuenta_id").references((): AnyPgColumn => alegraCuentas.id),
    /** Id del ítem en SU cuenta de origen. NULL = igual a `alegraId` (filas de la principal). */
    alegraIdCuenta: text("alegra_id_cuenta"),
    /** Si otra fila absorbió a esta (mismo código dado de alta en la principal): su `alegraId`. */
    reemplazadoPorAlegraId: text("reemplazado_por_alegra_id"),
    // ── Variantes de producto (0080, change `variantes-de-producto`) ──
    // Alegra manda tipo / padre / opción (columnas "de Alegra": se pisan con frescura por fila, como
    // el resto). `grupo_id`, `etiqueta` y `es_representante` son DERIVADAS: las escribe
    // `recalcularGrupos` (lib/catalogo-variantes-repo.ts), nunca el upsert del espejo.
    /** 'simple' (default) | 'padre' (ítem Alegra no vendible) | 'variante'. CHECK solo en SQL. */
    tipo: text("tipo").notNull().default("simple"),
    /** Variantes: id del padre. Principal = id de Alegra; fila solo-secundaria = `<slug>:<id>` (sintético). */
    padreAlegraId: text("padre_alegra_id"),
    /** Opción(es) de la variante: [{"atributo":"Color","opcion":"Verde"}]. */
    variante: jsonb("variante").$type<{ atributo: string; opcion: string }[]>(),
    /** Clave normalizada de la opción (pareo entre cuentas; ver lib/variantes-puras.ts). */
    varianteClave: text("variante_clave"),
    /** Grupo (modelo) al que pertenece: el padre, o el ancla de un grupo manual. NULL = se vende suelta. */
    grupoId: text("grupo_id"),
    /** Texto del selector de la variante (opciones unidas con " / " o la etiqueta manual). */
    etiqueta: text("etiqueta"),
    /** La variante que da la cara del modelo en el listado. Simples y huérfanas: true. */
    esRepresentante: boolean("es_representante").notNull().default(true),
  },
  (t) => [
    uniqueIndex("cp_tenant_alegra").on(t.tenantId, t.alegraId),
    index("cp_tenant_grupo").on(t.tenantId, t.grupoId).where(sql`${t.grupoId} is not null`),
    index("cp_tenant_padre").on(t.tenantId, t.padreAlegraId).where(sql`${t.padreAlegraId} is not null`),
    index("cp_tenant_cuenta").on(t.tenantId, t.cuentaId),
    index("cp_tenant_code").on(t.tenantId, t.code),
    index("cp_tenant_category").on(t.tenantId, t.categoryAlegraId),
    index("cp_tenant_precio_ref").on(t.tenantId, t.precioOnlineRef),
    index("cp_tenant_sin_costo").on(t.tenantId).where(sql`${t.costo} is null`),
  ],
)

// Grupos de variantes armados a mano (0082, change `variantes-de-producto`, S4). Una fila = "este
// producto de Alegra va en el grupo `grupoId` con esta etiqueta". `grupoId` es el `alegra_id` del
// ANCLA (un padre de Alegra, o un producto suelto elegido como base, que lleva además su propia fila
// con `grupoId = alegraId`). Sin FK a catalog_products: el espejo se reescribe. La lee y materializa
// `recalcularGrupos` en `catalog_products.grupo_id`. Sin GRANT al Shop (lo lee por la vista).
export const catalogVariantesManuales = pgTable(
  "catalog_variantes_manuales",
  {
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    alegraId: text("alegra_id").notNull(),
    grupoId: text("grupo_id").notNull(),
    etiqueta: text("etiqueta").notNull(),
    orden: integer("orden").notNull().default(0),
    updatedBy: text("updated_by"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "cvm_pk", columns: [t.tenantId, t.alegraId] }),
    index("cvm_tenant_grupo").on(t.tenantId, t.grupoId),
  ],
)

// Bitácora de cada corrida de sync (observabilidad + "última sincronización" en el admin).
export const catalogSyncLog = pgTable(
  "catalog_sync_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    trigger: text("trigger").notNull(), // 'cron' | 'manual'
    status: text("status").notNull().default("running"), // 'running' | 'ok' | 'parcial' (guarda, lib/alegra-sync-guarda.ts) | 'error'
    itemsSynced: integer("items_synced").notNull().default(0),
    categoriesSynced: integer("categories_synced").notNull().default(0),
    error: text("error"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    /** Cuenta que sincronizó esta corrida. NULL = la principal (change `sucursales-igz-mdp`, D). */
    cuentaId: uuid("cuenta_id").references((): AnyPgColumn => alegraCuentas.id),
    /**
     * Detalle de la corrida de una cuenta secundaria (0043): pareados, solo-secundaria y los
     * "Códigos a revisar". Forma en `ResumenSync` (lib/alegra-sync-cuenta.ts). NULL en la principal.
     */
    resumen: jsonb("resumen"),
    /**
     * Última señal de vida de una corrida por tramos (0047). Una fila 'running' sin actividad hace
     * más de VENTANA_CORRIDA_EN_CURSO_MIN se considera abandonada. NULL = se usa `started_at`.
     */
    actividadAt: timestamp("actividad_at", { withTimezone: true }),
  },
  (t) => [index("csl_tenant_started").on(t.tenantId, t.startedAt)],
)

// Cursor de la sync reanudable por tramos (0047): una fila por tenant mientras haya una corrida
// a medias (cuenta actual, offset de lectura, resultados ya cerrados). Forma en `CursorSync`
// (lib/alegra-sync-tenant.ts). Se borra al terminar la corrida. `lockHasta` = tramo en ejecución.
export const catalogSyncCursor = pgTable("catalog_sync_cursor", {
  tenantId: text("tenant_id").primaryKey().references(() => tenants.id),
  cursor: jsonb("cursor").notNull(),
  lockHasta: timestamp("lock_hasta", { withTimezone: true }),
  actividadAt: timestamp("actividad_at", { withTimezone: true }).notNull().defaultNow(),
})

// ── Stock casi en tiempo real: avisos de Alegra (change `webhooks-stock-alegra`) ───────────
//
// Un aviso de factura/compra/ítem NO trae el stock que vale: es sólo un disparador. La ruta
// encola los ids de ítems (dedupe por PK) y un drenador único por tenant los re-lee con
// GET /items/{id} a ritmo fijo (lib/alegra-stock-cola.ts). Ninguna tabla guarda datos del
// documento (cliente, proveedor, montos): sólo ids.

// Cola de ítems a re-leer. Re-encolar uno pendiente actualiza `pedido_at` y resetea intentos.
export const alegraItemRefresh = pgTable(
  "alegra_item_refresh",
  {
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    alegraId: text("alegra_id").notNull(),
    /** Último aviso que lo pidió. */
    pedidoAt: timestamp("pedido_at", { withTimezone: true }).notNull().defaultNow(),
    /** Evento que lo encoló (el último). */
    motivo: text("motivo").notNull(),
    intentos: integer("intentos").notNull().default(0),
    /** Lease de la fila: mientras no venza, otro drenador no la toma. */
    tomadoHasta: timestamp("tomado_hasta", { withTimezone: true }),
    /** Motivo corto (`alegra_http_500`, `db_XXXXX`), nunca el mensaje de Alegra. */
    ultimoError: text("ultimo_error"),
  },
  (t) => [
    primaryKey({ name: "air_pk", columns: [t.tenantId, t.alegraId] }),
    index("air_tenant_pedido").on(t.tenantId, t.pedidoAt),
  ],
)

// Índice documento→ítems: qué ítems tenía cada factura/compra según el último aviso. Cubre el
// `delete-invoice` (llega con items vacío) y los ítems que una edición quitó.
export const alegraDocumentoItems = pgTable(
  "alegra_documento_items",
  {
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    tipo: text("tipo").notNull(), // 'invoice' | 'bill'
    alegraDocId: text("alegra_doc_id").notNull(),
    itemIds: text("item_ids").array().notNull().default(sql`'{}'::text[]`),
    /** status (invoice) / state (bill) del último aviso. */
    estado: text("estado"),
    actualizadoAt: timestamp("actualizado_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ name: "adi_pk", columns: [t.tenantId, t.tipo, t.alegraDocId] })],
)

// Lease por tenant: un solo drenador a la vez (sin locks de sesión: el pooler de Neon va en
// modo transacción). Se auto-libera si la función muere.
export const alegraStockDrenaje = pgTable("alegra_stock_drenaje", {
  tenantId: text("tenant_id")
    .primaryKey()
    .references(() => tenants.id),
  ocupadoHasta: timestamp("ocupado_hasta", { withTimezone: true }),
  ultimoDrenajeAt: timestamp("ultimo_drenaje_at", { withTimezone: true }),
})

// Avisos recibidos por tenant, día y evento: para detectar que dejaron de llegar (Alegra puede
// desactivar una suscripción sin avisar).
export const alegraWebhookAvisos = pgTable(
  "alegra_webhook_avisos",
  {
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    /** Fecha en America/Argentina/Buenos_Aires. */
    dia: date("dia").notNull(),
    evento: text("evento").notNull(),
    cantidad: integer("cantidad").notNull().default(0),
    ultimoAt: timestamp("ultimo_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ name: "awa_pk", columns: [t.tenantId, t.dia, t.evento] })],
)

// ── Espejo de contactos de Alegra (change `espejo-contactos-alegra`) ──────────────────────
//
// Copia del padrón de contactos de cada cuenta de Alegra, poblada por una sync completa y
// pausada (lib/alegra-contacts-sync.ts). Sirve para no bajar el padrón en vivo: antes buscar
// por teléfono o listar clientes costaba ~200 requests contra una cuota compartida.
//
// OJO: el Shop NO lee esta tabla sino la vista `public.alegra_contacts_shop` (migraciones
// 0031/0032/0034/0036/0039, vive solo en SQL; 0039 suma `acceso_facturacion`, calculada con
// `contactos_acceso_facturacion`), y la actualiza sólo vía la función SECURITY DEFINER
// `public.shop_contacto_write_through` (0034, también sólo en SQL). Si cambia o se borra una
// columna expuesta en esa vista, hay que recrear la vista EN LA MISMA MIGRACIÓN.
export const alegraContacts = pgTable(
  "alegra_contacts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    /** Cuenta de Alegra dentro del tenant. Hoy siempre 'principal' (una cuenta por tenant). */
    alegraAccount: text("alegra_account").notNull().default("principal"),
    alegraId: text("alegra_id").notNull(),
    name: text("name").notNull(),
    /** Crudo (string, u objeto {number} ya aplanado). */
    identification: text("identification"),
    /** Solo dígitos; null si queda vacío. */
    identificationNorm: text("identification_norm"),
    /** Crudo si es string; objeto/null → null (queda en raw). */
    email: text("email"),
    /** lower/trim, partido por [,; ]+: un contacto puede traer varias casillas. */
    emailsNorm: text("emails_norm").array().notNull().default(sql`'{}'::text[]`),
    phonePrimary: text("phone_primary"),
    phoneSecondary: text("phone_secondary"),
    mobile: text("mobile"),
    /** normalizePhone() de los tres teléfonos, sin vacíos ni repetidos. */
    phonesNorm: text("phones_norm").array().notNull().default(sql`'{}'::text[]`),
    /** raw.type de Alegra ('client' / 'provider'). */
    types: text("types").array().notNull().default(sql`'{}'::text[]`),
    priceListId: text("price_list_id"),
    priceListName: text("price_list_name"),
    priceListStatus: text("price_list_status"),
    sellerId: text("seller_id"),
    sellerName: text("seller_name"),
    paymentTermId: text("payment_term_id"),
    paymentTermName: text("payment_term_name"),
    paymentTermDays: integer("payment_term_days"),
    creditLimit: numeric("credit_limit", { precision: 16, scale: 2 }),
    /**
     * Regla canónica de cuenta corriente, en el dato: todo lector (CRM y Shop) lee esta
     * columna en vez de recalcularla. Casos cubiertos en
     * test/integration/alegra-contacts-schema.integration.test.ts.
     */
    tipoCuenta: text("tipo_cuenta").generatedAlwaysAs(
      sql`CASE WHEN coalesce("payment_term_days",0) > 0 OR coalesce("credit_limit",0) > 0 THEN 'corriente' ELSE 'contado' END`,
    ),
    // Datos de facturación derivados de `raw` (0034, change `contacto-fuente-unica`). Vacío,
    // espacios, clave ausente o forma inesperada ⇒ NULL. Expresiones IDÉNTICAS al .sql;
    // casos en test/integration/alegra-contacts-schema.integration.test.ts.
    ivaCondition: text("iva_condition").generatedAlwaysAs(sql`NULLIF(btrim("raw"->>'ivaCondition'), '')`),
    identificationType: text("identification_type").generatedAlwaysAs(
      sql`NULLIF(btrim("raw"->'identificationObject'->>'type'), '')`,
    ),
    identificationNumber: text("identification_number").generatedAlwaysAs(
      sql`NULLIF(btrim("raw"->'identificationObject'->>'number'), '')`,
    ),
    addressStreet: text("address_street").generatedAlwaysAs(sql`NULLIF(btrim("raw"->'address'->>'address'), '')`),
    addressCity: text("address_city").generatedAlwaysAs(sql`NULLIF(btrim("raw"->'address'->>'city'), '')`),
    addressProvince: text("address_province").generatedAlwaysAs(sql`NULLIF(btrim("raw"->'address'->>'province'), '')`),
    addressPostalCode: text("address_postal_code").generatedAlwaysAs(
      sql`NULLIF(btrim("raw"->'address'->>'postalCode'), '')`,
    ),
    /** Estado real del contacto en Alegra. */
    alegraStatus: text("alegra_status"),
    /** NO es el estado de Alegra: "visto en la última corrida OK" ('active' | 'inactive'). */
    status: text("status").notNull().default("active"),
    /** Último que escribió la fila: 'sync' | 'fallback' | 'write_through' | 'webhook'. */
    origen: text("origen").notNull().default("sync"),
    /** El contacto COMPLETO como lo devuelve Alegra. No lo ve el Shop (fuera de la vista). */
    raw: jsonb("raw").$type<Record<string, unknown>>(),
    syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("ac_tenant_cuenta_alegra").on(t.tenantId, t.alegraAccount, t.alegraId),
    index("ac_tenant_ident").on(t.tenantId, t.identificationNorm).where(sql`"identification_norm" IS NOT NULL`),
    index("ac_emails_gin").using("gin", t.emailsNorm),
    index("ac_phones_gin").using("gin", t.phonesNorm),
  ],
)

// Excepción de acceso a Facturación de Mi cuenta del Shop, por CONTACTO de Alegra (empresa),
// change `clientes-tienda-admin` (0039). Hoy el Shop sólo muestra Facturación a los contactos en
// cuenta corriente; un admin/superadmin del CRM puede otorgarla a un contacto de contado.
//  - Una fila por otorgamiento; quitar = UPDATE de revocado_* (nunca DELETE: el historial queda).
//  - A lo sumo UNA vigente por (tenant, cuenta, contacto): índice parcial `caf_vigente`.
//  - otorgado_por / revocado_por sin FK a admin_users: el nombre queda congelado y el historial
//    sobrevive a la baja del usuario (patrón `estado_actualizado_por_nombre`).
//  - CHECK `caf_revocacion_completa` (revocado_en y revocado_por van juntos): vive SÓLO en el
//    .sql, como el resto de los CHECK de esta app.
//  - Sin FK a alegra_contacts: la sync reescribe esa tabla por upsert y un contacto puede salir
//    del espejo; la excepción queda registrada y la vista la ignora mientras no esté activo.
// El Shop NO lee esta tabla (sin GRANT a shop_app): ve sólo `alegra_contacts_shop.acceso_facturacion`.
export const contactosAccesoFacturacion = pgTable(
  "contactos_acceso_facturacion",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    alegraAccount: text("alegra_account").notNull().default("principal"),
    alegraId: text("alegra_id").notNull(),
    otorgadoPor: uuid("otorgado_por").notNull(),
    otorgadoPorNombre: text("otorgado_por_nombre").notNull(),
    otorgadoEn: timestamp("otorgado_en", { withTimezone: true }).notNull().defaultNow(),
    revocadoPor: uuid("revocado_por"),
    revocadoPorNombre: text("revocado_por_nombre"),
    revocadoEn: timestamp("revocado_en", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("caf_vigente")
      .on(t.tenantId, t.alegraAccount, t.alegraId)
      .where(sql`"revocado_en" IS NULL`),
  ],
)

// Bitácora de cada corrida de la sync de contactos. `requests` mide el presupuesto de cuota
// que se llevó cada corrida.
export const alegraContactsSyncLog = pgTable(
  "alegra_contacts_sync_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    alegraAccount: text("alegra_account").notNull().default("principal"),
    trigger: text("trigger").notNull(), // 'cron' | 'manual'
    status: text("status").notNull().default("running"), // 'running' | 'ok' | 'error' | 'skipped'
    contactsSynced: integer("contacts_synced").notNull().default(0),
    markedInactive: integer("marked_inactive").notNull().default(0),
    requests: integer("requests").notNull().default(0),
    /** Motivo técnico, NUNCA datos de contactos (nombres, emails, documentos). */
    error: text("error"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [index("acsl_tenant_started").on(t.tenantId, t.startedAt)],
)

// ── Catálogo comercial del Shop, administrado desde el CRM (change `catalogo-shop`) ────────
//
// Alegra manda sobre identidad (alegra_id), stock y precio; todo lo demás se edita acá. Vive
// en tablas aparte porque alegra-sync pisa TODAS las columnas de catalog_products.

// Taxonomía propia de la tienda, hasta 3 niveles. El `nivel` está denormalizado (CHECK en la
// migración) y la app garantiza nivel = padre.nivel + 1.
export const shopCategories = pgTable(
  "shop_categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    // ON DELETE RESTRICT: borrar una categoría con hijas es un 409, no una cascada.
    parentId: uuid("parent_id").references((): AnyPgColumn => shopCategories.id, {
      onDelete: "restrict",
    }),
    nombre: text("nombre").notNull(),
    slug: text("slug").notNull(),
    orden: integer("orden").notNull().default(0),
    nivel: smallint("nivel").notNull().default(1),
    activa: boolean("activa").notNull().default(true),
    // Foto de la categoría, para las tarjetas de la home y del menú de la tienda. Igual que en
    // `catalog_overlay.fotos`, se guarda la KEY del objeto en R2 y la url se compone al servir.
    imagenKey: text("imagen_key"),
    imagenAlt: text("imagen_alt"),
    // Categoría de Alegra de la que salió al importar, o null si se creó a mano. Evita duplicarla
    // si la importación se corre dos veces.
    origenAlegraId: text("origen_alegra_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Dos parciales y no un UNIQUE compuesto: en Postgres NULL <> NULL, así que un UNIQUE
    // normal no impediría dos raíces con el mismo slug.
    uniqueIndex("shop_categories_slug_raiz_uniq")
      .on(t.tenantId, t.slug)
      .where(sql`${t.parentId} is null`),
    uniqueIndex("shop_categories_slug_hijo_uniq")
      .on(t.tenantId, t.parentId, t.slug)
      .where(sql`${t.parentId} is not null`),
    index("shop_categories_tenant_parent_orden_idx").on(t.tenantId, t.parentId, t.orden),
  ],
)

/**
 * Una variante de foto del overlay. Las URLs son absolutas, públicas e inmutables: la misma
 * foto nunca cambia de URL si no se la modificó (reemplazarla es una key nueva).
 */
// Se guarda la KEY del objeto en R2, NO la URL: la base pública de hoy es un `pub-*.r2.dev`
// temporal, y mudarla a un dominio propio tiene que ser un cambio de env, no una migración de
// datos. La URL se compone al leer, en `urlPublicaFoto()`.
export interface FotoOverlay {
  key: string
  w: number
  alt?: string
}

/** Un video de YouTube del producto: sólo el id (11 caracteres). El embed y el poster se componen al leer. */
export interface VideoOverlay {
  id: string
}

/**
 * La ficha técnica (PDF) de un producto, o null si no tiene. Igual que las fotos: se guarda la
 * KEY del objeto en R2, nunca la URL (la url se compone al leer, en `urlPublicaFicha()`).
 * `nombre` es el nombre del archivo original (para el link de descarga) y `bytes` su tamaño.
 */
export interface FichaTecnicaOverlay {
  key: string
  nombre: string
  bytes: number
  /**
   * sha256 (hex) del PDF. Presente cuando la key es POR CONTENIDO (`fichaContenidoKey`): varios
   * productos pueden compartir el mismo objeto. El Shop sólo usa `key`: los campos extra son
   * inertes para él.
   */
  sha256?: string
  /**
   * La key de antes de pasar a contenido (la copia propia del producto). Se conserva como
   * respaldo para `revertir`; no se borra del bucket sin una orden explícita.
   */
  origen?: { key: string; bytes: number }
}

// Modalidades de venta sin stock por tenant (feature "venta sin stock por modalidad"; migración 0094).
// `nombre` es interno (único por tenant, no viaja al comprador); `texto` lo ve el comprador. El Shop la
// lee con GRANT SELECT a `shop_app`. Drift que vive SOLO en SQL: los CHECK (`plazo_dias` NULL o 1..60,
// `flujo` en en_linea/a_confirmar, `texto` de 1 a 40 caracteres) y el GRANT.
export const modalidadesSinStock = pgTable(
  "modalidades_sin_stock",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    nombre: text("nombre").notNull(),
    texto: text("texto").notNull(),
    // NULL = sin plazo.
    plazoDias: integer("plazo_dias"),
    // 'en_linea' | 'a_confirmar'
    flujo: text("flujo").notNull(),
    activa: boolean("activa").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("modalidades_sin_stock_tenant_nombre_uniq").on(t.tenantId, t.nombre)],
)

// Overlay comercial, ESPARSO: sólo hay fila para los productos que alguien tocó. La ausencia
// de fila equivale a todos los defaults (visible=false, sin nombre, sin categoría, sin fotos).
export const catalogOverlay = pgTable(
  "catalog_overlay",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    // Sin FK a catalog_products: el overlay puede preceder al espejo.
    alegraId: text("alegra_id").notNull(),
    visible: boolean("visible").notNull().default(false),
    nombre: text("nombre"),
    descripcion: text("descripcion"),
    categoriaId: uuid("categoria_id").references(() => shopCategories.id, { onDelete: "set null" }),
    orden: integer("orden"), // null = sin destacar (NULLS LAST en la vidriera)
    fotos: jsonb("fotos").$type<FotoOverlay[]>().notNull().default([]),
    // Videos de YouTube del producto: sólo el id de 11 caracteres (el embed y el poster se componen
    // al leer). Máx. 3. Migración 0098; el Shop lo lee directo del overlay (GRANT por columna).
    videos: jsonb("videos").$type<VideoOverlay[]>().notNull().default([]),
    // Ficha técnica (PDF), opcional. A diferencia de `fotos` (array de variantes) es un solo
    // archivo: null = sin ficha cargada.
    fichaTecnica: jsonb("ficha_tecnica").$type<FichaTecnicaOverlay | null>(),
    // Slugs de `sucursales` donde el producto NO se ofrece (vacío = visible en todas). Sin FK
    // (array): la API del admin valida los slugs. Migración 0045; el Shop la lee directo del
    // overlay (GRANT por columna) solo con el flag `disponibilidad-sucursal`.
    ocultoEnSucursales: text("oculto_en_sucursales").array().notNull().default(sql`'{}'::text[]`),
    // false = el Shop no exhibe la marca de este producto (ni en la card, ni en la ficha, ni en el
    // filtro de marcas). Migración 0048; el Shop la lee directo del overlay (GRANT por columna).
    mostrarMarca: boolean("mostrar_marca").notNull().default(true),
    // true = esta variante no se muestra en la tienda aunque su modelo sí (overlay PROPIO de la variante;
    // default false = se muestra). Migración 0087; el Shop la lee directo del overlay (GRANT por columna).
    ocultaEnTienda: boolean("oculta_en_tienda").notNull().default(false),
    // Modalidad de venta sin stock asignada al producto (NULL = sin modalidad). Migración 0094; el Shop la
    // lee directo del overlay (GRANT por columna).
    modalidadSinStockId: uuid("modalidad_sin_stock_id").references(() => modalidadesSinStock.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    // Insumo del delta hacia el Shop: lo setea el repo con now() de Postgres en CADA escritura.
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: text("updated_by"),
  },
  (t) => [
    uniqueIndex("catalog_overlay_tenant_alegra_uniq").on(t.tenantId, t.alegraId),
    // El orden de columnas es exactamente el del ORDER BY del cursor keyset.
    index("catalog_overlay_tenant_updated_idx").on(t.tenantId, t.updatedAt, t.alegraId),
    index("catalog_overlay_tenant_categoria_idx").on(t.tenantId, t.categoriaId),
    // "Sin foto" es el filtro central del flujo de trabajo, no un extra.
    index("catalog_overlay_sin_foto_idx")
      .on(t.tenantId)
      .where(sql`jsonb_array_length(${t.fotos}) = 0`),
  ],
)

// Tags administrables: entidad propia, planos (sin jerarquía ni orden). El uuid es la
// referencia estable ⇒ renombrar no toca ninguna fila de producto.
export const shopTags = pgTable(
  "shop_tags",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    nombre: text("nombre").notNull(),
    slug: text("slug").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("shop_tags_slug_uniq").on(t.tenantId, t.slug)],
)

// Relación N↔N. Toda escritura acá tiene que bumpear catalog_overlay.updated_at en la misma
// transacción: los tags de un producto viven en OTRA tabla y el delta no se entera solo.
export const catalogOverlayTags = pgTable(
  "catalog_overlay_tags",
  {
    overlayId: uuid("overlay_id")
      .notNull()
      .references(() => catalogOverlay.id, { onDelete: "cascade" }),
    tagId: uuid("tag_id")
      .notNull()
      .references(() => shopTags.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.overlayId, t.tagId] }),
    index("cot_tag_idx").on(t.tagId),
  ],
)

// Frescura del aviso al Shop. El CRM registra SU último aviso entregado, no la sync del Shop.
export const shopSyncPing = pgTable("shop_sync_ping", {
  tenantId: text("tenant_id")
    .primaryKey()
    .references(() => tenants.id),
  ultimoOkAt: timestamp("ultimo_ok_at", { withTimezone: true }),
  ultimoIntentoAt: timestamp("ultimo_intento_at", { withTimezone: true }),
})

// Reglas de notificación por tenant (editables por SQL hasta que exista el panel)
export const notificationRules = pgTable("notification_rules", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: text("tenant_id")
    .notNull()
    .references(() => tenants.id)
    .unique(),
  daysBefore: jsonb("days_before").notNull().default([3, 1]), // días antes del vencimiento
  daysAfter: jsonb("days_after").notNull().default([1, 7, 15]), // días de mora
  channels: jsonb("channels").notNull().default(["email"]), // 'email' | 'whatsapp'
  enabled: boolean("enabled").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
})

// Historial de notificaciones enviadas — el unique index hace la deduplicación
export const notificationLog = pgTable(
  "notification_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
    codigocliente: text("codigocliente").notNull(),
    facturaId: text("factura_id").notNull(),
    // Id de la factura en Alegra. `factura_id` es el número legible (el que ve el cliente),
    // que no sirve para abrirla: Alegra no busca por número. Sin este id, el "Ver factura"
    // de una notificación solo encontraba la factura si estaba entre las cargadas.
    // Nullable: las notificaciones anteriores a esta columna no lo tienen.
    facturaAlegraId: text("factura_alegra_id"),
    type: text("type").notNull(), // ej. 'before_due_3' | 'after_due_7'
    channel: text("channel").notNull(), // 'email' | 'whatsapp'
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
    status: text("status").notNull(), // 'sent' | 'failed'
    error: text("error"),
    readAt: timestamp("read_at", { withTimezone: true }), // null = no leída
  },
  (t) => [
    index("nl_tenant_cliente_sent").on(t.tenantId, t.codigocliente, t.sentAt),
    uniqueIndex("nl_dedup").on(t.tenantId, t.codigocliente, t.facturaId, t.type, t.channel),
  ],
)

// Bitácora del copiloto: cada vez que el operador manda un mensaje que venía del "Copiar" del
// copiloto (insert-en-draft), guardamos si lo mandó tal cual o lo editó. Es la métrica que
// dispara el switch copilot → bot-first en ventas (criterio: ~80%+ as-is durante ~2 semanas).
// Ver docs/superpowers/plans/2026-07-16-copiar-a-draft.md.
export const copilotDraftEvents = pgTable(
  "copilot_draft_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    conversationId: text("conversation_id").notNull(),
    operatorId: uuid("operator_id").notNull().references(() => adminUsers.id, { onDelete: "cascade" }),
    // 'as-is': el operador mandó exactamente lo que el copiloto sugirió.
    // 'edited': el operador tocó el texto antes de mandar.
    outcome: text("outcome").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("cde_tenant_created").on(t.tenantId, t.createdAt)],
)

// Asignación conversación → operador, DUEÑA en el CRM (no en ai-api). Ver ADR 0006.
// El bot de ai-api solo etiqueta el departamento y deriva a humano sin dueño; el CRM
// decide y persiste acá qué operador atiende cada conversación, para que no se mezclen.
// El unique(tenant, conversation) garantiza un único operador por conversación.
export const conversationAssignments = pgTable(
  "conversation_assignments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
    // conversationId es el UUID opaco de la conversación en ai-api.
    conversationId: text("conversation_id").notNull(),
    operatorId: uuid("operator_id")
      .notNull()
      .references(() => adminUsers.id, { onDelete: "cascade" }),
    // Snapshot informativo del depto al que se ruteó el handoff (viene de ai-api).
    department: text("department"),
    assignedAt: timestamp("assigned_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("ca_tenant_conversation").on(t.tenantId, t.conversationId),
    index("ca_tenant_operator").on(t.tenantId, t.operatorId),
  ],
)

// Suscripciones Web Push de los operadores (una por browser/dispositivo). El CRM es dueño de
// las suscripciones porque los operadores son usuarios del CRM; ai-api solo dispara eventos.
// El endpoint es globalmente único (lo emite el push service del navegador), así que sirve de
// clave de deduplicación: un mismo browser re-suscribiéndose hace upsert de sus claves.
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
    operatorId: uuid("operator_id")
      .notNull()
      .references(() => adminUsers.id, { onDelete: "cascade" }),
    // Datos de la PushSubscription del navegador (endpoint + claves ECDH).
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("ps_endpoint").on(t.endpoint),
    index("ps_tenant_operator").on(t.tenantId, t.operatorId),
  ],
)

// Comprobantes de pago informados por el cliente desde el portal (botón "Informar pago").
// El ARCHIVO no vive acá: está en R2 (bucket del portal). Esta tabla guarda los metadatos,
// la máquina de estados (uploading → processing → pending → loaded; rejected = interno,
// nunca visible) y el resultado del mail a la empresa. Ver migración 0023 y el design de
// comprobantes de pago. Los CHECKs viven solo en el SQL (drizzle no los necesita para leer).
export const paymentReceipts = pgTable(
  "payment_receipts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    // Id de contacto en Alegra, de la SESIÓN del portal (nunca del body). NULL (0056) = comprador
    // de la tienda sin cuenta corriente: entonces hay `shopOrderId` + `clerkUserId` (CHECK).
    codigocliente: text("codigocliente"),
    // Pedido de la tienda (`shop.orders.id`) al que corresponde; sin FK (otro esquema).
    shopOrderId: uuid("shop_order_id"),
    // Quién lo subió en el Shop; dueño del comprobante cuando no hay `codigocliente`.
    clerkUserId: text("clerk_user_id"),
    // Snapshot al informar: el backoffice no le pega a Alegra para listar.
    razonsocial: text("razonsocial").notNull(),
    cuit: text("cuit").notNull().default(""),
    clientEmail: text("client_email"),
    // amount llega como string decimal ("12345.67") y se formatea en la UI.
    amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
    currency: text("currency").notNull().default("ARS"),
    paidOn: date("paid_on").notNull(),
    // 'transferencia' | 'cheque' | 'efectivo' | 'otro' (el CHECK está en la migración).
    method: text("method").notNull(),
    methodOther: text("method_other"),
    notes: text("notes"),
    // 'uploading' | 'processing' | 'pending' | 'loaded' | 'rejected' (CHECK en la migración).
    status: text("status").notNull().default("uploading"),
    // Lease del processing: el confirm lo toma con UPDATE condicional; NULL = libre.
    processingStartedAt: timestamp("processing_started_at", { withTimezone: true }),
    rejectReason: text("reject_reason"),
    // Lo que el cliente DECLARÓ en el init (firma de la URL PUT). El confirm lo contrasta con R2.
    declaredContentType: text("declared_content_type").notNull(),
    declaredSize: integer("declared_size").notNull(),
    // Lo VERIFICADO en el confirm. fileMime es siempre el sniffeado/convertido, nunca el declarado.
    fileKey: text("file_key"),
    fileMime: text("file_mime"),
    fileSize: integer("file_size"),
    fileOriginalName: text("file_original_name"),
    fileSha256: text("file_sha256"),
    convertedFrom: text("converted_from"),
    // 'pending' | 'sent' | 'failed' | 'skipped' (CHECK en la migración).
    emailStatus: text("email_status").notNull().default("pending"),
    emailError: text("email_error"),
    emailSentAt: timestamp("email_sent_at", { withTimezone: true }),
    emailAttempts: integer("email_attempts").notNull().default(0),
    emailLastAttemptAt: timestamp("email_last_attempt_at", { withTimezone: true }),
    loadedAt: timestamp("loaded_at", { withTimezone: true }),
    // Sin FK de tenant: la escritura siempre usa el user.id del guard, que ya es del mismo tenant.
    loadedBy: uuid("loaded_by").references(() => adminUsers.id, { onDelete: "set null" }),
    // Snapshot del nombre al marcar: sobrevive al borrado del usuario.
    loadedByName: text("loaded_by_name"),
    // Pago REAL creado en Alegra desde el backoffice (ver migración 0024). Con id cargado no hay
    // deshacer ni re-carga: la guarda es el UPDATE condicional `alegra_payment_id IS NULL`.
    alegraPaymentId: integer("alegra_payment_id"),
    // Número legible del pago en Alegra (ej. recibo de caja), para mostrar sin pegarle a la API.
    alegraPaymentNumber: text("alegra_payment_number"),
    // Lo que el cliente DECLARÓ al informar, cuando el admin corrige monto/fecha al cargar
    // (el comprobante manda). NULL = cargado con los datos declarados.
    declaredAmount: numeric("declared_amount", { precision: 14, scale: 2 }),
    declaredPaidOn: date("declared_paid_on"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("payment_receipts_tenant_status_submitted_idx").on(
      t.tenantId,
      t.status,
      sql`${t.submittedAt} desc`,
    ),
    index("payment_receipts_tenant_cliente_created_idx").on(
      t.tenantId,
      t.codigocliente,
      sql`${t.createdAt} desc`,
    ),
    index("payment_receipts_tenant_pedido_idx").on(t.tenantId, t.shopOrderId),
    index("payment_receipts_tenant_clerk_created_idx").on(
      t.tenantId,
      t.clerkUserId,
      sql`${t.createdAt} desc`,
    ),
  ],
)

// Proveedores de pago del tenant en el Shop (Pagos y cuotas).
// v2 (platform/contracts/cuotas/v2): una fila por proveedor con codigo_proveedor = "credito"
// (aplica a todas las tarjetas de crédito). Las filas v1 por marca (visa, master) quedan en la
// tabla y se ignoran. Tasas y sin interés los informa el proveedor (no viven acá).
export const paymentMethods = pgTable(
  "payment_methods",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    // Ej. "mercadopago".
    proveedor: text("proveedor").notNull(),
    // v2: siempre "credito" (CODIGO_CREDITO en src/lib/cuotas.ts). v1: "visa" | "master".
    codigoProveedor: text("codigo_proveedor").notNull(),
    nombre: text("nombre").notNull(),
    activo: boolean("activo").notNull().default(true),
    orden: integer("orden").notNull().default(0),
    // Cantidad de cuotas a mostrar en card y ficha del Shop (2..24, CHECK en la migración 0062).
    // NULL = Automático (mayor sin interés; si no hay, la mayor con interés).
    cuotasCatalogo: smallint("cuotas_catalogo"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("payment_methods_tenant_proveedor_codigo_uniq").on(t.tenantId, t.proveedor, t.codigoProveedor)],
)

// Escalones de cuotas por proveedor (v2): desde `montoMinimo` se ofrecen hasta `cuotas`
// (= cuotasMax). Aplican igual a TODOS los productos. "No dos escalones activos del mismo
// proveedor con el mismo monto mínimo" se valida en src/lib/cuotas-repo.ts con advisory lock.
// El CHECK de cuotas 1..24 vive en la migración 0026. sin_interes y vigencias son de v1 y
// quedan sin uso.
export const installmentOptions = pgTable(
  "installment_options",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    paymentMethodId: uuid("payment_method_id")
      .notNull()
      .references(() => paymentMethods.id, { onDelete: "cascade" }),
    // cuotasMax del escalón (1..24).
    cuotas: integer("cuotas").notNull(),
    // v1, sin uso en v2 (el sin interés lo informa el proveedor con tasa 0).
    sinInteres: boolean("sin_interes").notNull().default(false),
    // Con IVA, sobre el monto base (precio final, total del carrito o del pedido). String decimal.
    montoMinimo: numeric("monto_minimo", { precision: 14, scale: 2 }).notNull().default("0"),
    // v1, sin uso en v2 (quedan null).
    vigenteDesde: date("vigente_desde"),
    vigenteHasta: date("vigente_hasta"),
    activo: boolean("activo").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    // Id del admin que hizo el último cambio (auditoría liviana).
    updatedBy: text("updated_by"),
  },
  (t) => [
    index("installment_options_tenant_idx").on(t.tenantId),
    index("installment_options_method_cuotas_idx").on(t.paymentMethodId, t.cuotas),
  ],
)

// Versión de la configuración de cuotas por tenant: se pisa `updatedAt` en CADA escritura de
// proveedores o escalones (incluidos borrados), así `actualizadoEn` del contrato v2 cambia
// aunque la fila modificada ya no exista. Migración 0026.
export const paymentConfigVersions = pgTable("payment_config_versions", {
  tenantId: text("tenant_id")
    .primaryKey()
    .references(() => tenants.id),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
})

// ── Sucursales y zonas (change `sucursales-igz-mdp`, rebanada A) ───────────────────────────
//
// La sucursal es la unidad comercial (zona, retiro, reserva); no se confunde con la cuenta de
// Alegra que factura (esa relación llega en la rebanada D). Todos los valores (direcciones,
// WhatsApp, horarios) se cargan por el admin: la migración crea solo estructura. El Shop lee
// estas tablas con `shop_app` (GRANT por columna en la migración 0041).
//
// Drift que vive SOLO en SQL: el CHECK del slug (`^[a-z0-9-]{2,20}$`) y los GRANTs.
export const sucursales = pgTable(
  "sucursales",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    // Estable e inmutable: `shop.orders.sucursal` la guarda como texto, sin FK entre esquemas.
    slug: text("slug").notNull(),
    nombre: text("nombre").notNull(),
    direccion: text("direccion").notNull().default(""),
    ciudad: text("ciudad").notNull().default(""),
    provincia: text("provincia").notNull().default(""),
    whatsapp: text("whatsapp").notNull().default(""),
    horario: text("horario").notNull().default(""),
    aceptaRetiro: boolean("acepta_retiro").notNull().default(true),
    aceptaEnvio: boolean("acepta_envio").notNull().default(true),
    // Ciudades a las que envía esta sucursal; vacío = toda su zona.
    envioCiudades: text("envio_ciudades").array().notNull().default(sql`'{}'::text[]`),
    orden: integer("orden").notNull().default(0),
    // Baja lógica: nunca se borra una sucursal que algún pedido usa.
    activa: boolean("activa").notNull().default(true),
    // Una por tenant: destino de las provincias sin zona.
    predeterminada: boolean("predeterminada").notNull().default(false),
    // Una por tenant: la de la cuenta de Alegra maestra del catálogo.
    maestra: boolean("maestra").notNull().default(false),
    // Reservada por si una sola cuenta de Alegra sirve a dos sucursales (no se usa todavía).
    depositoAlegraId: text("deposito_alegra_id"),
    // Cuenta de Alegra que factura y de la que se sincroniza el stock de esta sucursal (rebanada
    // D). NULL = sin asignar. FK compuesta (tenant_id, cuenta_alegra_id): no cruza tenants. NO la
    // lee el Shop (GRANT por columna de 0041).
    cuentaAlegraId: uuid("cuenta_alegra_id"),
    // Destino del aviso "pedido nuevo" del Shop (0054). NULL = sin destinatario propio: el Shop
    // cae a `tenants.receipts_email`. Lo lee el Shop (GRANT por columna de 0054).
    emailPedidos: text("email_pedidos"),
    // Código postal (4 dígitos, CHECK) desde el que despachan los transportistas (0122). NULL = no se
    // cotiza desde esta sucursal. Lo lee el Shop (GRANT por columna de 0122).
    cp: text("cp"),
    // Horario semanal y excepciones PROPIOS de la sucursal (0051), mismo shape que `tenants`.
    // '{}' = sin horario configurado. Los lee el Shop (GRANT por columna de 0051) y el endpoint
    // interno business-hours; los edita Admin → Horarios. `horario` (texto libre) queda deprecado.
    schedule: jsonb("schedule").$type<WeeklySchedule>().notNull().default(sql`'{}'::jsonb`),
    scheduleExceptions: jsonb("schedule_exceptions").$type<ScheduleException[]>().notNull().default(sql`'[]'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "sucursales_cuenta_alegra_fk",
      columns: [t.tenantId, t.cuentaAlegraId],
      foreignColumns: [alegraCuentas.tenantId, alegraCuentas.id],
    }),
    // UNIQUE completo (no parcial): lo necesitan las FK compuestas de `zonas`.
    uniqueIndex("sucursales_tenant_slug_uniq").on(t.tenantId, t.slug),
    uniqueIndex("sucursales_predeterminada_uniq").on(t.tenantId).where(sql`${t.predeterminada}`),
    uniqueIndex("sucursales_maestra_uniq").on(t.tenantId).where(sql`${t.maestra}`),
  ],
)

// Zona = provincia -> sucursal. Una fila por provincia y tenant; sin fila, rige la
// predeterminada. `provinciaClave` es el nombre normalizado (mayúsculas/tildes/espacios).
export const zonas = pgTable(
  "zonas",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    provinciaClave: text("provincia_clave").notNull(),
    provincia: text("provincia").notNull(),
    sucursal: text("sucursal").notNull(),
    // Sucursal cuya cuenta factura las ventas de esta zona, si difiere de la que despacha.
    facturaSucursal: text("factura_sucursal"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("zonas_tenant_provincia_uniq").on(t.tenantId, t.provinciaClave),
    foreignKey({
      name: "zonas_sucursal_fk",
      columns: [t.tenantId, t.sucursal],
      foreignColumns: [sucursales.tenantId, sucursales.slug],
    }),
    foreignKey({
      name: "zonas_factura_sucursal_fk",
      columns: [t.tenantId, t.facturaSucursal],
      foreignColumns: [sucursales.tenantId, sucursales.slug],
    }),
  ],
)

// Reglas de venta por tenant (change `sucursales-igz-mdp`, rebanada B; migración 0045). Una fila
// por tenant; si falta, rigen los mismos defaults en código (`reglas-venta-validacion.ts`).
// Drift que vive SOLO en SQL: los CHECK (enteros >= 0; `retiro_sin_stock` en bloquear/ofrecer), la
// siembra de filas por tenant y el GRANT SELECT a `shop_app`.
export const reglasVenta = pgTable("reglas_venta", {
  tenantId: text("tenant_id").primaryKey().references(() => tenants.id),
  // Envío: si la sucursal de la zona no tiene stock, se despacha desde otra ("a traer").
  respaldoEnvio: boolean("respaldo_envio").notNull().default(true),
  // Retiro sin stock en el local: 'bloquear' o 'ofrecer' (con demora de `traslado_dias`).
  retiroSinStock: text("retiro_sin_stock").notNull().default("ofrecer"),
  // Días de demora prometidos al traer de otra sucursal (0 = "a coordinar").
  trasladoDias: integer("traslado_dias").notNull().default(7),
  // Días que un pedido sin cobro online reserva stock (0 = nunca vence).
  reservaDias: integer("reserva_dias").notNull().default(7),
  // Horas sin contactar tras las cuales el pedido se resalta en Pedidos.
  avisoSinContactarHoras: integer("aviso_sin_contactar_horas").notNull().default(24),
  // Horas hábiles que se le prometen al cliente para el contacto.
  contactoHorasHabiles: integer("contacto_horas_habiles").notNull().default(24),
  // Mensaje de confirmación que ve el cliente al terminar la compra (migración 0046). Vacío = texto
  // por defecto del Shop. Variables `{plazo}` y `{whatsapp}` que reemplaza el Shop.
  mensajeConfirmacion: text("mensaje_confirmacion").notNull().default(""),
  // Envío configurable (migración 0049, change `envio-gratis-configurable`). Dos interruptores:
  // domicilio (se ofrece, con costo a coordinar) y gratis (apagado al migrar). Alcance, provincias
  // y mínimo sólo aplican con gratis activo; NULL = sin configurar. Los CHECK viven sólo en SQL.
  envioDomicilioActivo: boolean("envio_domicilio_activo").notNull().default(true),
  envioGratisActivo: boolean("envio_gratis_activo").notNull().default(false),
  // 'pais' | 'provincias'
  envioGratisAlcance: text("envio_gratis_alcance"),
  // Claves de provincia (`claveProvincia`), como `zonas.provincia_clave`.
  envioGratisProvincias: text("envio_gratis_provincias").array().notNull().default(sql`'{}'::text[]`),
  // 'sin_minimo' | 'desde'
  envioGratisMinimoModo: text("envio_gratis_minimo_modo"),
  // Sin impuestos; sólo con modo 'desde'.
  envioGratisMinimo: numeric("envio_gratis_minimo", { precision: 12, scale: 2 }),
  // Plazo de despacho del envío a domicilio que muestra el Shop (migración 0093). Visible por
  // defecto; días hábiles desde la compra (1 = "24 h hábiles"). El CHECK 1..30 vive sólo en SQL.
  despachoVisible: boolean("despacho_visible").notNull().default(true),
  despachoDiasHabiles: integer("despacho_dias_habiles").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
})

// Medios de pago del checkout del Shop (change `sucursales-igz-mdp`, rebanada C; migración 0046).
// Tabla APARTE de `payment_methods` (esa es de proveedores de cuotas: decisión O10). Una fila por
// medio y tenant; `slug` es lo que el Shop guarda en `shop.orders.pago_metodo` (sin FK entre
// esquemas), por eso es inmutable y no se borra si algún pedido lo usa (se desactiva).
// `instrucciones` es el texto que ve el cliente al elegirlo. `cobro_online` queda reservado
// (todavía sin uso: ningún medio de esta tabla cobra online).
//
// Drift que vive SOLO en SQL: el CHECK del slug (`^[a-z0-9-]{2,30}$`), la siembra por tenant y el
// GRANT SELECT a `shop_app`.
export const mediosPagoShop = pgTable(
  "medios_pago_shop",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    slug: text("slug").notNull(),
    nombre: text("nombre").notNull(),
    instrucciones: text("instrucciones").notNull().default(""),
    activo: boolean("activo").notNull().default(true),
    aplicaRetiro: boolean("aplica_retiro").notNull().default(true),
    aplicaEnvio: boolean("aplica_envio").notNull().default(true),
    cobroOnline: boolean("cobro_online").notNull().default(false),
    orden: integer("orden").notNull().default(0),
    // La lista de precio que rige para el medio vive en `lista_precio_condiciones` (migración
    // 0065); las columnas con el id de una lista de Alegra se eliminaron.
    // A lo sumo un medio por tenant (índice único parcial); `mostrarEnFicha` no tiene límite.
    destacarEnCatalogo: boolean("destacar_en_catalogo").notNull().default(false),
    mostrarEnFicha: boolean("mostrar_en_ficha").notNull().default(false),
    // Quién puede pagar con el medio: 'publico' o 'cuenta_corriente' (migración 0069). A lo sumo uno
    // de cuenta corriente por tenant (índice único parcial). Drift solo en SQL: los CHECK del valor
    // y de que el medio de cuenta corriente no cobre en línea ni se destaque.
    audiencia: text("audiencia").notNull().default("publico"),
    // Etiquetas del medio en el checkout (migración 0071): [{texto, tono}], hasta 3. Drift solo en
    // SQL: el CHECK de que sea un array; la validación fina vive en medios-pago-shop-chips.ts.
    chips: jsonb("chips").notNull().default(sql`'[]'::jsonb`),
    // Formas de pago que ofrece el cobro online (migración 0073): 'credito' | 'debito' | 'cuenta_mp'
    // (Payway ignora 'cuenta_mp'). Drift solo en SQL: el CHECK de valores permitidos; la regla de
    // "al menos una aplicable" vive en medios-pago-shop-validacion.ts.
    opcionesCobro: text("opciones_cobro")
      .array()
      .notNull()
      .default(sql`ARRAY['credito','debito','cuenta_mp']::text[]`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("medios_pago_shop_tenant_slug_uniq").on(t.tenantId, t.slug),
    uniqueIndex("medios_pago_shop_tenant_destacado_uniq").on(t.tenantId).where(sql`${t.destacarEnCatalogo} = true`),
    uniqueIndex("medios_pago_shop_tenant_cc_uniq").on(t.tenantId).where(sql`${t.audiencia} = 'cuenta_corriente'`),
  ],
)

// ── Cuentas bancarias del Shop (change `pago-transferencia-comprobante`, rebanada A) ─────────
//
// Cuentas a las que el cliente transfiere. El Shop elige una por sucursal y monto (menor `orden`
// entre las que cumplen; la predeterminada es respaldo y compite como cualquiera). Sin datos reales
// en el repo: se cargan por el admin.
//
// Drift que vive SOLO en SQL: los CHECKs (CBU 22 dígitos, CUIT 11 o vacío, todas OR >=1 sucursal,
// rango de montos, predeterminada => activa), el índice único parcial de la predeterminada y el
// GRANT SELECT por columna a `shop_app`.
export const cuentasBancariasShop = pgTable(
  "cuentas_bancarias_shop",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    alias: text("alias").notNull(),
    cbu: text("cbu").notNull(),
    banco: text("banco").notNull().default(""),
    titular: text("titular").notNull().default(""),
    cuit: text("cuit").notNull().default(""),
    // "Todas las sucursales" es una elección explícita; false exige al menos un slug.
    todasLasSucursales: boolean("todas_las_sucursales").notNull().default(false),
    sucursalSlugs: text("sucursal_slugs").array().notNull().default(sql`'{}'::text[]`),
    // NULL = sin límite. Rango inclusivo sobre el total con impuestos.
    montoMin: numeric("monto_min", { precision: 14, scale: 2 }),
    montoMax: numeric("monto_max", { precision: 14, scale: 2 }),
    activa: boolean("activa").notNull().default(true),
    predeterminada: boolean("predeterminada").notNull().default(false),
    orden: integer("orden").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("cuentas_bancarias_shop_tenant_cbu_uniq").on(t.tenantId, t.cbu)],
)

// ── Cuentas de Alegra y stock por sucursal (change `sucursales-igz-mdp`, rebanada D) ───────
//
// La sucursal es la unidad comercial; la CUENTA de Alegra es la unidad contable (credenciales,
// CUIT, sync). `sucursales.cuenta_alegra_id` las une (N:1).
//
// La cuenta PRINCIPAL (`principal = true`, una por tenant, creada por la migración 0042) NO
// guarda credenciales: reutiliza las de `tenants` (`configParaCuenta`), así no hay dos copias del
// token. Las secundarias guardan email/token acá; la API NUNCA devuelve el token y `shop_app` no
// tiene ningún permiso sobre esta tabla. (Cifrado en reposo: pendiente, igual que `tenants`.)
//
// Drift que vive SOLO en SQL: el CHECK del slug (`^[a-z0-9-]{2,12}$`, entra en el `alegra_id`
// sintético `<slug>:<id>` de los productos solo-secundaria), el índice único parcial de
// `principal` y los GRANTs.
export const alegraCuentas = pgTable(
  "alegra_cuentas",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    // Inmutable una vez creada.
    slug: text("slug").notNull(),
    nombre: text("nombre").notNull(),
    // Solo dígitos (11), validado con dígito verificador en la app. '' = sin cargar.
    cuit: text("cuit").notNull().default(""),
    alegraEmail: text("alegra_email").notNull().default(""),
    alegraToken: text("alegra_token").notNull().default(""),
    alegraMock: boolean("alegra_mock").notNull().default(false),
    // La que manda en los productos repetidos. Una por tenant.
    principal: boolean("principal").notNull().default(false),
    activa: boolean("activa").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("alegra_cuentas_tenant_slug_uniq").on(t.tenantId, t.slug),
    // Lo necesita la FK compuesta de `sucursales`.
    uniqueIndex("alegra_cuentas_tenant_id_uniq").on(t.tenantId, t.id),
    uniqueIndex("alegra_cuentas_principal_uniq").on(t.tenantId).where(sql`${t.principal}`),
  ],
)

// Stock de cada producto en cada sucursal (una fila por producto × sucursal). `alegraId` es el
// `alegra_id` de la fila de `catalog_products` (real o sintético `<slug>:<id>`); `itemIdCuenta`
// es el id del ítem en la cuenta de ESA sucursal (pareo). Fila ausente = 0 solo para ítems
// inventariables. El Shop lee (tenant_id, sucursal, alegra_id, stock, leido_at), sin `item_id_cuenta`.
//
// Drift que vive SOLO en SQL: CHECK de `origen` y GRANT por columna.
export const catalogStockSucursal = pgTable(
  "catalog_stock_sucursal",
  {
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    sucursal: text("sucursal").notNull(),
    alegraId: text("alegra_id").notNull(),
    itemIdCuenta: text("item_id_cuenta"),
    stock: numeric("stock").notNull().default("0"),
    // 'sync' | 'webhook' | 'factura' | 'manual' ('manual' = par forzado desde el admin; el sync no lo pisa)
    origen: text("origen").notNull(),
    leidoAt: timestamp("leido_at", { withTimezone: true }),
    syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "css_pk", columns: [t.tenantId, t.sucursal, t.alegraId] }),
    uniqueIndex("css_sucursal_item_uniq").on(t.tenantId, t.sucursal, t.itemIdCuenta).where(sql`${t.itemIdCuenta} is not null`),
    foreignKey({
      name: "css_sucursal_fk",
      columns: [t.tenantId, t.sucursal],
      foreignColumns: [sucursales.tenantId, sucursales.slug],
    }).onDelete("cascade"),
  ],
)

// ── Cuenta de Alegra que factura cada pedido (change `sucursales-igz-mdp`, rebanada D, lote 3) ──
//
// Una fila por pedido cuando el operador eligió otra cuenta o cuando se emitió una factura. El
// DEFAULT (cuenta de la sucursal que despacha, o la de la zona si la regla lo fuerza) NO se guarda:
// se calcula (`resolverCuentaFactura`). `order_id` referencia `shop.orders.id` SIN FK (otro
// esquema, dueño Shop): esta tabla es del CRM a propósito para no pedirle una columna al Shop.
//
//  - `cuenta_override_id` + `override_*`: la elección del operador y su auditoría (quién, cuándo y
//    la cuenta que había antes; NULL = era el default). El historial del pedido no admite tipos de
//    evento nuevos (CHECK del Shop), por eso la auditoría vive acá.
//  - `factura_cuenta_id` / `factura_cruzada`: la cuenta con la que SE EMITIÓ la factura y si difiere
//    de la sucursal que despacha (la reserva de stock sigue en la que despacha, rebanada B). Se
//    limpian al desvincular la factura.
//
// `shop_app` NO tiene permiso sobre esta tabla (rebanada B decide si necesita `factura_cruzada`).
export const pedidoFacturaCuenta = pgTable(
  "pedido_factura_cuenta",
  {
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    orderId: uuid("order_id").notNull(),
    cuentaOverrideId: uuid("cuenta_override_id"),
    overridePor: text("override_por"),
    overridePorNombre: text("override_por_nombre"),
    overrideEn: timestamp("override_en", { withTimezone: true }),
    overrideAnteriorId: uuid("override_anterior_id"),
    facturaCuentaId: uuid("factura_cuenta_id"),
    facturaCruzada: boolean("factura_cruzada").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "pfc_pk", columns: [t.tenantId, t.orderId] }),
    foreignKey({
      name: "pfc_override_fk",
      columns: [t.tenantId, t.cuentaOverrideId],
      foreignColumns: [alegraCuentas.tenantId, alegraCuentas.id],
    }),
    foreignKey({
      name: "pfc_anterior_fk",
      columns: [t.tenantId, t.overrideAnteriorId],
      foreignColumns: [alegraCuentas.tenantId, alegraCuentas.id],
    }),
    foreignKey({
      name: "pfc_factura_fk",
      columns: [t.tenantId, t.facturaCuentaId],
      foreignColumns: [alegraCuentas.tenantId, alegraCuentas.id],
    }),
  ],
)

// ── Atributos técnicos estructurados del catálogo (fase 2 del catálogo asistido, subproyecto 5) ──
//
// Una fila por (producto, clave). `alegraId` es el de `catalog_products` (sin FK: igual que el
// overlay, puede preceder al espejo). Las numéricas van en `valorNum` (potencia_w, temperatura_k,
// flujo_lm, tension_v, ip) y las categóricas en `valorTexto` (tono, zocalo; tension_v de rango
// guarda además "85-265" en `valorTexto`).
//
// Precedencia de `fuente`: manual > pdf > nombre. Una escritura NUNCA pisa una fila de mayor
// precedencia (lo hace cumplir el upsert de `lib/catalogo-atributos-repo.ts` en SQL).
//
// Drift que vive SOLO en SQL (como 0046): los CHECK de `clave` y `fuente` y el GRANT por columna
// a `shop_app` (tenant_id, alegra_id, clave, valor_num, valor_texto). Migración 0049; la 0053
// amplió el CHECK de `clave` a 18: potencia_w, temperatura_k, tono, ip, flujo_lm, tension_v,
// zocalo, corriente_a, polos, seccion_mm2, medidas_mm, color, poder_corte_ka, curva,
// sensibilidad_ma, largo_m, montaje, angulo_grados; la 0058 sumó leds_m y potencia_w_m (20 claves); la 0059, leds_rollo (21); la 0070, diametro_mm y ancho_mm (23); la 0072, dimerizable y modulos (25); la 0079, irc, vida_util_h, factor_potencia y equivalencia_w (29).
// Textuales: tono, zocalo, medidas_mm, color,
// curva, montaje; el resto va en `valorNum`.
export const catalogAtributos = pgTable(
  "catalog_atributos",
  {
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    alegraId: text("alegra_id").notNull(),
    clave: text("clave").notNull(),
    valorNum: numeric("valor_num"),
    valorTexto: text("valor_texto"),
    // 'nombre' | 'pdf' | 'manual'
    fuente: text("fuente").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ name: "catalog_atributos_pk", columns: [t.tenantId, t.alegraId, t.clave] })],
)

// Datos de envío por producto: peso y medidas de la UNIDAD DE VENTA EMBALADA, unidad mínima y unidades por
// caja master. Para calcular el envío más adelante; hoy NO se muestran en la tienda (sin GRANT a shop_app).
// Tabla aparte del overlay: escribirla no dispara el delta hacia el Shop. Migración 0107.
export const catalogDatosEnvio = pgTable(
  "catalog_datos_envio",
  {
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    alegraId: text("alegra_id").notNull(),
    pesoKg: numeric("peso_kg", { precision: 10, scale: 3 }),
    altoCm: numeric("alto_cm", { precision: 8, scale: 2 }),
    anchoCm: numeric("ancho_cm", { precision: 8, scale: 2 }),
    largoCm: numeric("largo_cm", { precision: 8, scale: 2 }),
    unidadMinima: integer("unidad_minima"),
    unidadesPorCaja: integer("unidades_por_caja"),
    // 'coresa' | 'manual'
    fuente: text("fuente").notNull(),
    // De dónde sale el peso (0116): 'declarado' | 'derivado_master' (estimado) | 'manual'.
    // NULL ⇔ peso_kg NULL (CHECK catalog_datos_envio_peso_origen_check, sólo en SQL).
    pesoOrigen: text("peso_origen"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ name: "catalog_datos_envio_pk", columns: [t.tenantId, t.alegraId] })],
)

// Peso y medidas TÍPICOS (unidad embalada) por categoría de la tienda (0122): los usa el Shop para
// cotizar con un transportista los productos sin dato completo en `catalog_datos_envio`. Una categoría
// sin fila hereda la de su ascendiente más cercana. CHECK de positivos y GRANT: sólo en SQL.
export const categoriaDatosEnvio = pgTable(
  "categoria_datos_envio",
  {
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    categoriaId: uuid("categoria_id").notNull().references(() => shopCategories.id, { onDelete: "cascade" }),
    pesoKg: numeric("peso_kg", { precision: 10, scale: 3 }).notNull(),
    altoCm: numeric("alto_cm", { precision: 8, scale: 2 }).notNull(),
    anchoCm: numeric("ancho_cm", { precision: 8, scale: 2 }).notNull(),
    largoCm: numeric("largo_cm", { precision: 8, scale: 2 }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ name: "categoria_datos_envio_pk", columns: [t.tenantId, t.categoriaId] })],
)

// Nombre que el admin le da a cada canal de entrada del inbox (un número de WhatsApp por
// sucursal, la cuenta de Instagram...). `channel_account_id` es el id de la cuenta en ai-api,
// sin FK entre bases. Sin fila, la solapa del inbox muestra el teléfono o el nombre del canal.
export const inboxCanales = pgTable(
  "inbox_canales",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    channelAccountId: text("channel_account_id").notNull(),
    nombre: text("nombre").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("inbox_canales_tenant_cuenta_uniq").on(t.tenantId, t.channelAccountId)],
)

// Correo compartido (Resend Inboxes). Los mensajes, asuntos, remitentes y adjuntos viven en
// Resend: acá solo hay casillas, quién accede a cada una y un espejo mínimo (ids, carpeta,
// leído) para el badge y el push sin pegarle a Resend. Sin PII de cuerpos.
//
// `resend_inbox_id` es único global: el webhook resuelve el tenant por la inbox del evento.
export const correoCasillas = pgTable(
  "correo_casillas",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    resendInboxId: text("resend_inbox_id").notNull().unique(),
    email: text("email").notNull(),
    nombre: text("nombre").notNull(),
    activa: boolean("activa").notNull().default(true),
    orden: integer("orden").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("correo_casillas_tenant_idx").on(t.tenantId)],
)

// Usuarios con acceso explícito a una casilla. Admin y superadmin ven todas las activas del
// tenant sin necesidad de fila acá.
export const correoCasillaAccesos = pgTable(
  "correo_casilla_accesos",
  {
    casillaId: uuid("casilla_id").notNull().references(() => correoCasillas.id, { onDelete: "cascade" }),
    adminUserId: uuid("admin_user_id").notNull().references(() => adminUsers.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ name: "correo_casilla_accesos_pk", columns: [t.casillaId, t.adminUserId] })],
)

// Espejo mínimo por hilo: carpeta y leído para el badge. `folder`: inbox | archive | spam | sent | trash.
export const correoHilos = pgTable(
  "correo_hilos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    casillaId: uuid("casilla_id").notNull().references(() => correoCasillas.id, { onDelete: "cascade" }),
    resendThreadId: text("resend_thread_id").notNull(),
    folder: text("folder").notNull().default("inbox"),
    leido: boolean("leido").notNull().default(false),
    ultimoEventoAt: timestamp("ultimo_evento_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("correo_hilos_casilla_thread_uniq").on(t.casillaId, t.resendThreadId),
    index("correo_hilos_casilla_folder_leido_idx").on(t.casillaId, t.folder, t.leido),
  ],
)

// Idempotencia del webhook: un svix-id procesado no se reprocesa. Se limpia a los 30 días.
export const correoEventos = pgTable("correo_eventos", {
  svixId: text("svix_id").primaryKey(),
  recibidoAt: timestamp("recibido_at", { withTimezone: true }).notNull().defaultNow(),
})

// ── Listas de precio online (change `listas-precio-online`, rebanada B, migración 0064) ─────
//
// precio = costo x coeficiente, definido en el admin; Alegra solo informa el costo. El cálculo
// vive en dos funciones SQL (calcular_precios_online / aplicar_precios_online) que NO se modelan
// acá. Drift que vive solo en SQL: los CHECK (coeficiente >= 1, forma de los overrides, estados,
// tipos) y las funciones. Nada de esto lo lee shop_app.

export const listasPrecioOnline = pgTable(
  "listas_precio_online",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    nombre: text("nombre").notNull(),
    // Siempre >= 1 (CHECK en la migración).
    coeficiente: numeric("coeficiente", { precision: 7, scale: 4 }).notNull(),
    // Una sola por tenant (único parcial). Debe estar activa.
    esReferencia: boolean("es_referencia").notNull().default(false),
    orden: integer("orden").notNull().default(0),
    activa: boolean("activa").notNull().default(true),
    // Lista privada (0068): solo la ven los clientes con cuenta corriente cuya lista de Alegra esté
    // enlazada (lista_precio_alegra_mapeo). No puede ser la referencia ni tener condiciones de medio
    // (CHECK + trigger solo en SQL). Sus precios van a catalog_products.precios_online_privados.
    privada: boolean("privada").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("listas_precio_online_nombre_uniq").on(t.tenantId, sql`lower(${t.nombre})`),
    uniqueIndex("listas_precio_online_ref_uniq").on(t.tenantId).where(sql`${t.esReferencia}`),
    // Auxiliar de la FK compuesta del mapeo: así solo se puede enlazar una lista privada del mismo tenant.
    uniqueIndex("listas_precio_online_tenant_id_privada_uniq").on(t.tenantId, t.id, t.privada),
    // Destino de la FK compuesta de `lista_precio_fuente_alegra` (0111).
    uniqueIndex("listas_precio_online_tenant_id_uniq").on(t.tenantId, t.id),
  ],
)

// Enlace "lista de Alegra del contacto -> lista online privada" (0068), por cuenta de Alegra. La
// clave (tenant, cuenta, lista de Alegra) es única: una lista de Alegra apunta a UNA lista online.
// `privada` es siempre true (CHECK) y la FK (tenant, lista, privada) hace que solo se pueda enlazar
// una privada; borrar la lista borra sus enlaces. El Shop lo lee por `lista_precio_alegra_mapeo_shop`.
export const listaPrecioAlegraMapeo = pgTable(
  "lista_precio_alegra_mapeo",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    alegraAccount: text("alegra_account").notNull(),
    alegraPriceListId: text("alegra_price_list_id").notNull(),
    listaId: uuid("lista_id").notNull(),
    privada: boolean("privada").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "lista_precio_alegra_mapeo_lista_fk",
      columns: [t.tenantId, t.listaId, t.privada],
      foreignColumns: [listasPrecioOnline.tenantId, listasPrecioOnline.id, listasPrecioOnline.privada],
    }).onDelete("cascade"),
    uniqueIndex("lista_precio_alegra_mapeo_uniq").on(t.tenantId, t.alegraAccount, t.alegraPriceListId),
    index("lista_precio_alegra_mapeo_lista_idx").on(t.listaId),
  ],
)

// ── Precios web desde las listas de Alegra, por cuenta (change `precios-desde-listas-alegra`, 0111) ──
//
// Ninguna de estas tablas la lee el Shop (sin GRANT a shop_app). Drift que vive SOLO en SQL: los
// CHECK de `modo` ('calculo' | 'alegra'), `estado` ('active' | 'inactive') y `motivo`.

// Modo de precios y tienda de cada cuenta de Alegra (principal incluida). Sin fila = 'calculo'. La
// crea el admin al guardar el primer vínculo de la cuenta. `sitioOrigen`: origen normalizado de la
// tienda de esa cuenta (NULL = sitio principal del tenant, sólo para la principal).
export const preciosFuenteCuenta = pgTable(
  "precios_fuente_cuenta",
  {
    tenantId: text("tenant_id").notNull(),
    cuentaId: uuid("cuenta_id").notNull(),
    modo: text("modo").notNull().default("calculo"),
    sitioOrigen: text("sitio_origen"),
    // Configuración incompleta con la cuenta en 'alegra': no se materializa y queda el motivo acá.
    alerta: text("alerta"),
    alertaAt: timestamp("alerta_at", { withTimezone: true }),
    informeAprobadoAt: timestamp("informe_aprobado_at", { withTimezone: true }),
    informeAprobadoPor: text("informe_aprobado_por"),
    informeHuella: text("informe_huella"),
    modoCambiadoAt: timestamp("modo_cambiado_at", { withTimezone: true }),
    modoCambiadoPor: text("modo_cambiado_por"),
    // 0114: recálculo de la sombra por tramos. Completa y vigente sólo con `sombraPendiente` false.
    sombraPendiente: boolean("sombra_pendiente").notNull().default(true),
    // Último alegra_id ya recalculado en la pasada en curso (NULL = desde el principio).
    sombraCursor: text("sombra_cursor"),
    sombraPendienteDesde: timestamp("sombra_pendiente_desde", { withTimezone: true }).defaultNow(),
    sombraCompletaAt: timestamp("sombra_completa_at", { withTimezone: true }),
    // 0117 (tiendas-separadas, S1): el Shop de esta cuenta sólo usa las sucursales de su cuenta.
    // Lo lee el Shop por la vista `tiendas_shop` (la tabla sigue cerrada a shop_app).
    stockSoloPropio: boolean("stock_solo_propio").notNull().default(false),
    stockSoloPropioCambiadoAt: timestamp("stock_solo_propio_cambiado_at", { withTimezone: true }),
    stockSoloPropioCambiadoPor: text("stock_solo_propio_cambiado_por"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "precios_fuente_cuenta_pk", columns: [t.tenantId, t.cuentaId] }),
    foreignKey({
      name: "precios_fuente_cuenta_cuenta_fk",
      columns: [t.tenantId, t.cuentaId],
      foreignColumns: [alegraCuentas.tenantId, alegraCuentas.id],
    }),
  ],
)

// Vínculo lista web × cuenta -> lista de precios de Alegra de ESA cuenta.
export const listaPrecioFuenteAlegra = pgTable(
  "lista_precio_fuente_alegra",
  {
    tenantId: text("tenant_id").notNull(),
    listaId: uuid("lista_id").notNull(),
    cuentaId: uuid("cuenta_id").notNull(),
    alegraPriceListId: text("alegra_price_list_id").notNull(),
    alegraPriceListNombre: text("alegra_price_list_nombre").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    updatedPor: text("updated_por").notNull(),
  },
  (t) => [
    primaryKey({ name: "lista_precio_fuente_alegra_pk", columns: [t.tenantId, t.listaId, t.cuentaId] }),
    foreignKey({
      name: "lista_precio_fuente_alegra_lista_fk",
      columns: [t.tenantId, t.listaId],
      foreignColumns: [listasPrecioOnline.tenantId, listasPrecioOnline.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "lista_precio_fuente_alegra_cuenta_fk",
      columns: [t.tenantId, t.cuentaId],
      foreignColumns: [preciosFuenteCuenta.tenantId, preciosFuenteCuenta.cuentaId],
    }).onDelete("cascade"),
  ],
)

// Espejo de precios por ítem de una cuenta SECUNDARIA (la principal usa `catalog_products.precios_alegra`).
// `itemId` = id del ítem EN ESA CUENTA. `precios` = [{idPriceList, price}] tal cual Alegra. 404 o no
// visto en una corrida completa => estado 'inactive'. `leidoAt` = guarda de frescura por fila.
export const catalogAlegraPreciosCuenta = pgTable(
  "catalog_alegra_precios_cuenta",
  {
    tenantId: text("tenant_id").notNull(),
    cuentaId: uuid("cuenta_id").notNull(),
    itemId: text("item_id").notNull(),
    tipo: text("tipo"),
    estado: text("estado").notNull(),
    precios: jsonb("precios").$type<{ idPriceList: string; price: number }[]>().notNull().default(sql`'[]'::jsonb`),
    // Del ítem en ESA cuenta (0123, módulo Mostrador). `codigo_barras` va normalizado.
    ivaPorcentaje: numeric("iva_porcentaje", { precision: 5, scale: 2 }),
    unidad: text("unidad"),
    codigoBarras: text("codigo_barras"),
    leidoAt: timestamp("leido_at", { withTimezone: true }).notNull(),
    syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "catalog_alegra_precios_cuenta_pk", columns: [t.tenantId, t.cuentaId, t.itemId] }),
    foreignKey({
      name: "catalog_alegra_precios_cuenta_cuenta_fk",
      columns: [t.tenantId, t.cuentaId],
      foreignColumns: [alegraCuentas.tenantId, alegraCuentas.id],
    }).onDelete("cascade"),
    index("catalog_alegra_precios_cuenta_barras_idx")
      .on(t.tenantId, t.cuentaId, t.codigoBarras)
      .where(sql`${t.codigoBarras} is not null`),
  ],
)

// Configuración del Mostrador por sucursal (0123, módulo `mostrador`): de qué cuenta secundaria se
// lee y qué lista de Alegra cumple cada papel. `cuenta_id` es la de la sucursal AL GUARDAR: si
// después difieren, la configuración no vale (sus listas son de otra cuenta). El Shop no la lee.
//
// Drift que vive SOLO en SQL: CHECK de `listas.lista` y REVOKE a `shop_app`.
export const mostradorConfig = pgTable(
  "mostrador_config",
  {
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    sucursal: text("sucursal").notNull(),
    cuentaId: uuid("cuenta_id").notNull(),
    activo: boolean("activo").notNull().default(false),
    listas: jsonb("listas").$type<ListasMostrador>().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    updatedPor: text("updated_por"),
  },
  (t) => [
    primaryKey({ name: "mostrador_config_pk", columns: [t.tenantId, t.sucursal] }),
    foreignKey({
      name: "mostrador_config_sucursal_fk",
      columns: [t.tenantId, t.sucursal],
      foreignColumns: [sucursales.tenantId, sucursales.slug],
    }).onDelete("cascade"),
    foreignKey({
      name: "mostrador_config_cuenta_fk",
      columns: [t.tenantId, t.cuentaId],
      foreignColumns: [alegraCuentas.tenantId, alegraCuentas.id],
    }).onDelete("cascade"),
  ],
)

// Pedidos armados en el Mostrador para que la caja los cobre (0124; los CHECK viven en la migración).
// `renglones` es una foto con los precios al guardarlo. Mientras está abierto lo cambia sólo quien
// tiene la `toma` (0127). Sin relación con los pedidos de la tienda.
export const mostradorPedidos = pgTable(
  "mostrador_pedidos",
  {
    /** Lo genera el dispositivo: reintentar un envío no crea otro pedido. */
    id: uuid("id").primaryKey(),
    tenantId: text("tenant_id").notNull(),
    sucursal: text("sucursal").notNull(),
    numero: integer("numero").notNull(),
    nombre: text("nombre"),
    estado: text("estado").$type<EstadoPedido>().notNull().default("en_caja"),
    medio: text("medio").$type<PapelLista>().notNull().default("lista"),
    renglones: jsonb("renglones").$type<RenglonPedido[]>().notNull(),
    /** Foto del cliente; null = sin cliente (consumidor final). */
    cliente: jsonb("cliente").$type<ClientePedido>(),
    version: integer("version").notNull().default(1),
    /** La genera el dispositivo que lo está armando; null = nadie. */
    toma: uuid("toma"),
    tomadoPor: uuid("tomado_por"),
    enviadoAt: timestamp("enviado_at", { withTimezone: true }),
    creadoPor: uuid("creado_por"),
    cerradoPor: uuid("cerrado_por"),
    cerradoAt: timestamp("cerrado_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("mostrador_pedidos_numero_uniq").on(t.tenantId, t.sucursal, t.numero),
    index("mostrador_pedidos_estado_idx").on(t.tenantId, t.sucursal, t.estado, t.updatedAt),
    foreignKey({
      name: "mostrador_pedidos_sucursal_fk",
      columns: [t.tenantId, t.sucursal],
      foreignColumns: [sucursales.tenantId, sucursales.slug],
    }).onDelete("cascade"),
    foreignKey({ name: "mostrador_pedidos_creado_por_fk", columns: [t.creadoPor], foreignColumns: [adminUsers.id] }).onDelete("set null"),
    foreignKey({ name: "mostrador_pedidos_tomado_por_fk", columns: [t.tomadoPor], foreignColumns: [adminUsers.id] }).onDelete("set null"),
    foreignKey({ name: "mostrador_pedidos_cerrado_por_fk", columns: [t.cerradoPor], foreignColumns: [adminUsers.id] }).onDelete("set null"),
  ],
)

// De qué producto es un código de barras, según el Mostrador (0125; el CHECK vive en la migración).
// La fila vigente de cada código manda sobre Alegra; las reemplazadas quedan como registro.
export const mostradorCodigos = pgTable(
  "mostrador_codigos",
  {
    /** Lo genera el dispositivo: reintentar no guarda otra. */
    id: uuid("id").primaryKey(),
    tenantId: text("tenant_id").notNull(),
    cuentaId: uuid("cuenta_id").notNull(),
    codigo: text("codigo").notNull(),
    /** Id del ítem EN la cuenta. null: el código no es de ningún producto. */
    itemId: text("item_id"),
    /** Ítems de la cuenta a los que hay que sacarles este código en Alegra. */
    quitarDe: text("quitar_de").array().notNull().default(sql`'{}'::text[]`),
    alegraEstado: text("alegra_estado").$type<EstadoAlegra>().notNull().default("pendiente"),
    alegraMotivo: text("alegra_motivo").$type<MotivoAlegra>(),
    alegraIntentoAt: timestamp("alegra_intento_at", { withTimezone: true }),
    creadoPor: uuid("creado_por"),
    creadoAt: timestamp("creado_at", { withTimezone: true }).notNull().defaultNow(),
    reemplazadoAt: timestamp("reemplazado_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("mostrador_codigos_vigente_uniq").on(t.tenantId, t.cuentaId, t.codigo).where(sql`${t.reemplazadoAt} is null`),
    index("mostrador_codigos_item_idx").on(t.tenantId, t.cuentaId, t.itemId),
    foreignKey({
      name: "mostrador_codigos_cuenta_fk",
      columns: [t.tenantId, t.cuentaId],
      foreignColumns: [alegraCuentas.tenantId, alegraCuentas.id],
    }).onDelete("cascade"),
    foreignKey({ name: "mostrador_codigos_creado_por_fk", columns: [t.creadoPor], foreignColumns: [adminUsers.id] }).onDelete("set null"),
  ],
)

// Clientes creados desde el Mostrador (0126; el CHECK vive en la migración). Los que ya están en Alegra
// se leen de `alegra_contacts`; una fila "ok" también.
export const mostradorClientes = pgTable(
  "mostrador_clientes",
  {
    /** Lo genera el dispositivo: reintentar no crea otro. */
    id: uuid("id").primaryKey(),
    tenantId: text("tenant_id").notNull(),
    cuentaId: uuid("cuenta_id").notNull(),
    nombre: text("nombre").notNull(),
    /** Sólo números: CUIT (11) o DNI (7 u 8). */
    documento: text("documento"),
    iva: text("iva").$type<CondicionIva>().notNull(),
    telefono: text("telefono"),
    alegraEstado: text("alegra_estado").$type<EstadoAlegra>().notNull().default("pendiente"),
    alegraId: text("alegra_id"),
    alegraIntentoAt: timestamp("alegra_intento_at", { withTimezone: true }),
    creadoPor: uuid("creado_por"),
    creadoAt: timestamp("creado_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("mostrador_clientes_estado_idx").on(t.tenantId, t.cuentaId, t.alegraEstado),
    foreignKey({
      name: "mostrador_clientes_cuenta_fk",
      columns: [t.tenantId, t.cuentaId],
      foreignColumns: [alegraCuentas.tenantId, alegraCuentas.id],
    }).onDelete("cascade"),
    foreignKey({ name: "mostrador_clientes_creado_por_fk", columns: [t.creadoPor], foreignColumns: [adminUsers.id] }).onDelete("set null"),
  ],
)

// Catálogo de una línea de productos para mostrarle al cliente. La forma del contenido está en
// `src/lib/mostrador/lineas.ts`; lo carga `scripts/cargar-linea.ts`.
export const mostradorLineas = pgTable(
  "mostrador_lineas",
  {
    tenantId: text("tenant_id").notNull(),
    slug: text("slug").notNull(),
    orden: integer("orden").notNull().default(0),
    activa: boolean("activa").notNull().default(false),
    contenido: jsonb("contenido").$type<Linea>().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "mostrador_lineas_pk", columns: [t.tenantId, t.slug] }),
    foreignKey({ name: "mostrador_lineas_tenant_fk", columns: [t.tenantId], foreignColumns: [tenants.id] }).onDelete("cascade"),
  ],
)

// Precios web tomados de Alegra por cuenta y producto ("sombra", siempre al día). La llena
// `aplicar_precios_alegra` (0112); la vista por cuenta la expone sólo si la cuenta está en 'alegra'.
export const catalogPreciosWebAlegra = pgTable(
  "catalog_precios_web_alegra",
  {
    tenantId: text("tenant_id").notNull(),
    cuentaId: uuid("cuenta_id").notNull(),
    alegraId: text("alegra_id").notNull(),
    enCuenta: boolean("en_cuenta").notNull(),
    itemIdCuenta: text("item_id_cuenta"),
    preciosOnline: jsonb("precios_online").notNull().default(sql`'[]'::jsonb`),
    preciosOnlinePrivados: jsonb("precios_online_privados").notNull().default(sql`'[]'::jsonb`),
    precioOnlineRef: numeric("precio_online_ref", { precision: 14, scale: 2 }),
    campaniasOnline: jsonb("campanias_online"),
    esRepresentante: boolean("es_representante").notNull().default(true),
    // 'ok' | 'fuera_de_cuenta' | 'sin_referencia' | 'par_ambiguo' | 'item_inactivo'
    motivo: text("motivo"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "catalog_precios_web_alegra_pk", columns: [t.tenantId, t.cuentaId, t.alegraId] }),
    foreignKey({
      name: "catalog_precios_web_alegra_cuenta_fk",
      columns: [t.tenantId, t.cuentaId],
      foreignColumns: [preciosFuenteCuenta.tenantId, preciosFuenteCuenta.cuentaId],
    }).onDelete("cascade"),
    index("cpwa_ref_idx").on(t.tenantId, t.cuentaId, t.precioOnlineRef),
  ],
)

export const listaPrecioOverrides = pgTable(
  "lista_precio_overrides",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    listaId: uuid("lista_id")
      .notNull()
      .references(() => listasPrecioOnline.id, { onDelete: "cascade" }),
    // 'marca' | 'categoria' | 'producto' (0088) (CHECK de coherencia en la migración).
    tipo: text("tipo").notNull(),
    // Marca normalizada: lower(btrim(brand)).
    marca: text("marca"),
    categoriaId: uuid("categoria_id").references(() => shopCategories.id, { onDelete: "cascade" }),
    // Producto (catalog_products.alegra_id) del ajuste por producto (0088). Sin FK a propósito.
    alegraId: text("alegra_id"),
    coeficiente: numeric("coeficiente", { precision: 7, scale: 4 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("lista_precio_overrides_marca_uniq").on(t.listaId, t.marca).where(sql`${t.tipo} = 'marca'`),
    uniqueIndex("lista_precio_overrides_categoria_uniq")
      .on(t.listaId, t.categoriaId)
      .where(sql`${t.tipo} = 'categoria'`),
    uniqueIndex("lista_precio_overrides_producto_uniq")
      .on(t.listaId, t.alegraId)
      .where(sql`${t.tipo} = 'producto'`),
    index("lista_precio_overrides_tenant_idx").on(t.tenantId, t.tipo),
  ],
)

// Campañas de precios (0095, spec 2026-10-28-campanias-precios-design.md): un % de descuento con
// ventana horaria (fin exclusivo) encima del precio online normal. Sin estado manual: programada /
// activa / terminada sale de las fechas. Drift solo-SQL: CHECK de la ventana.
export const campanias = pgTable(
  "campanias",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    nombre: text("nombre").notNull(),
    etiqueta: text("etiqueta").notNull(),
    inicio: timestamp("inicio", { withTimezone: true }).notNull(),
    fin: timestamp("fin", { withTimezone: true }).notNull(),
    // 0108: el cliente ve «Hasta agotar stock» en vez del fin (que sigue rigiendo la ventana).
    hastaAgotarStock: boolean("hasta_agotar_stock").notNull().default(false),
    // 0119: tienda donde rige (slug de cuenta de Alegra, 'principal' o la secundaria). NULL = todas.
    // Drift solo-SQL: CHECK de formato.
    tienda: text("tienda"),
    creadoPor: text("creado_por"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("campanias_tenant_fin_idx").on(t.tenantId, t.fin)],
)

// Reglas de una campaña (0095): 'producto' (alegra_id; alcanza a todo el modelo) | 'marca'
// (normalizada lower+trim) | 'categoria'. `pct` 0..90 (0 = excluido); `unidades` sólo en producto.
// `minimo_unidades` (0109, >= 2, nunca junto con `unidades`): el descuento rige desde N unidades en el
// carrito. El id es estable entre ediciones: el Shop cuenta las unidades vendidas por regla. Drift
// solo-SQL: CHECK de forma, de pct, de unidades y de mínimo.
export const campaniaReglas = pgTable(
  "campania_reglas",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    campaniaId: uuid("campania_id")
      .notNull()
      .references(() => campanias.id, { onDelete: "cascade" }),
    tipo: text("tipo").notNull(),
    alegraId: text("alegra_id"),
    marca: text("marca"),
    categoriaId: uuid("categoria_id").references(() => shopCategories.id, { onDelete: "cascade" }),
    pct: smallint("pct").notNull(),
    unidades: integer("unidades"),
    minimoUnidades: integer("minimo_unidades"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("campania_reglas_producto_uniq").on(t.campaniaId, t.alegraId).where(sql`${t.tipo} = 'producto'`),
    uniqueIndex("campania_reglas_marca_uniq").on(t.campaniaId, t.marca).where(sql`${t.tipo} = 'marca'`),
    uniqueIndex("campania_reglas_categoria_uniq").on(t.campaniaId, t.categoriaId).where(sql`${t.tipo} = 'categoria'`),
    index("campania_reglas_tenant_tipo_idx").on(t.tenantId, t.tipo),
  ],
)

// Promociones de cupones (0097): 'generica' (un código a mano) | 'unicos' (`<PREFIJO>-XXXXX`, un
// uso). `pct` 1..50 y/o `envio_gratis`; `medios`/`formas`/`provincias_envio` NULL = todos. El
// estado (programada / activa / pausada / terminada) sale de fechas y `activa`. `token_hash` =
// token del bot (sha256). Drift solo-SQL: CHECK de tipo, pct, días, límite, ventana, beneficio y prefijo.
export const cuponPromociones = pgTable(
  "cupon_promociones",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    nombre: text("nombre").notNull(),
    tipo: text("tipo").notNull(),
    pct: smallint("pct"),
    envioGratis: boolean("envio_gratis").notNull().default(false),
    provinciasEnvio: text("provincias_envio").array(),
    inicio: timestamp("inicio", { withTimezone: true }).notNull(),
    fin: timestamp("fin", { withTimezone: true }).notNull(),
    venceDiasDesdeEmision: smallint("vence_dias_desde_emision"),
    soloPrimeraCompra: boolean("solo_primera_compra").notNull().default(true),
    minimo: numeric("minimo", { precision: 14, scale: 2 }),
    medios: text("medios").array(),
    formas: text("formas").array(),
    permiteCuotas: boolean("permite_cuotas").notNull().default(false),
    limiteCanjes: integer("limite_canjes"),
    condiciones: text("condiciones").notNull().default(""),
    prefijo: text("prefijo"),
    activa: boolean("activa").notNull().default(true),
    tokenHash: text("token_hash"),
    tokenCreadoEn: timestamp("token_creado_en", { withTimezone: true }),
    creadoPor: text("creado_por").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("cupon_promociones_tenant_fin_idx").on(t.tenantId, t.fin),
    uniqueIndex("cupon_promociones_token_hash").on(t.tokenHash).where(sql`${t.tokenHash} IS NOT NULL`),
  ],
)

// Códigos de una promoción (0097). `codigo_norm` (generada: mayúsculas, sólo [A-Z0-9]) es la clave
// de búsqueda del Shop y la del único por tenant. `referencia_externa` = id del contacto del bot:
// la misma referencia recibe el mismo código. Drift solo-SQL: CHECK de origen.
export const cuponCodigos = pgTable(
  "cupon_codigos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    promocionId: uuid("promocion_id")
      .notNull()
      .references(() => cuponPromociones.id, { onDelete: "cascade" }),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    codigo: text("codigo").notNull(),
    codigoNorm: text("codigo_norm").generatedAlwaysAs(sql`regexp_replace(upper("codigo"), '[^A-Z0-9]', '', 'g')`),
    origen: text("origen").notNull(),
    referenciaExterna: text("referencia_externa"),
    venceEn: timestamp("vence_en", { withTimezone: true }),
    emitidoEn: timestamp("emitido_en", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("cupon_codigos_tenant_norm").on(t.tenantId, t.codigoNorm),
    uniqueIndex("cupon_codigos_promo_ref").on(t.promocionId, t.referenciaExterna).where(sql`${t.referenciaExterna} IS NOT NULL`),
    index("cupon_codigos_promocion_idx").on(t.promocionId, t.origen),
  ],
)

// Qué lista de precio online rige para un medio de pago (migración 0065, rebanada C). `cuotas`
// NULL = pago único; con valor (>= 2, CHECK en la migración) lo usa la rebanada D. Una condición
// apunta a UNA lista (FK RESTRICT: no se borra una lista con condiciones). El Shop la lee
// (SELECT para shop_app). Drift solo-SQL: el CHECK de cuotas y el índice único con coalesce.
export const listaPrecioCondiciones = pgTable(
  "lista_precio_condiciones",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    listaId: uuid("lista_id")
      .notNull()
      .references(() => listasPrecioOnline.id, { onDelete: "restrict" }),
    medioSlug: text("medio_slug").notNull(),
    cuotas: integer("cuotas"),
    // Mínimo CON impuestos (a la lista del pago único) para ofrecer esa cantidad de cuotas (0066).
    // NULL = sin mínimo. Drift solo-SQL: CHECK (null, o con cuotas y >= 0).
    montoMinimo: numeric("monto_minimo", { precision: 14, scale: 2 }),
    // Tarjetas a las que aplica esa cantidad de cuotas (0074): ids de src/lib/marcas-tarjeta.ts.
    // NULL = todas. Drift solo-SQL: CHECK (null, o con cuotas, 1..20 ids [a-z0-9]+).
    marcas: text("marcas").array(),
    // Forma de pago a la que aplica la lista del pago único (0076): credito | debito | cuenta_mp, y
    // credito_1pago (0118, solo Mercado Pago; `credito` = crédito en cuotas). NULL = todas.
    // Drift solo-SQL: CHECK (null, o con cuotas NULL y valor del conjunto).
    forma: text("forma"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "lista_precio_condiciones_medio_fk",
      columns: [t.tenantId, t.medioSlug],
      foreignColumns: [mediosPagoShop.tenantId, mediosPagoShop.slug],
    }).onDelete("cascade"),
    uniqueIndex("lista_precio_condiciones_uniq").on(
      t.tenantId,
      t.medioSlug,
      sql`coalesce(${t.cuotas}, 0)`,
      sql`coalesce(${t.forma}, '')`,
    ),
    index("lista_precio_condiciones_lista_idx").on(t.listaId),
  ],
)

// Fila perezosa por tenant (sin fila rigen los defaults 20 / 10). `version` sube con cada cambio
// aplicado: la vista previa la guarda y aplicar la compara (409 si quedó vieja).
export const preciosOnlineConfig = pgTable("precios_online_config", {
  tenantId: text("tenant_id").primaryKey().references(() => tenants.id),
  version: integer("version").notNull().default(0),
  // Confirmación extra al SUPERAR esta variación entre el precio online anterior y el nuevo.
  umbralConfirmacionPct: numeric("umbral_confirmacion_pct", { precision: 5, scale: 2 }).notNull().default("20"),
  // Retención al SUPERAR esta variación de costo desde Alegra.
  umbralRetencionPct: numeric("umbral_retencion_pct", { precision: 5, scale: 2 }).notNull().default("10"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: text("updated_by"),
})

// Historial inmutable (la UI no edita ni borra). `objeto` identifica sobre qué cayó el cambio
// ('lista:<id>' | 'referencia' | 'override:<id>' | 'umbral' | 'costo:<alegra_id>') para revertir
// solo la última entrada vigente de cada objeto.
export const preciosOnlineCambios = pgTable(
  "precios_online_cambios",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    tipo: text("tipo").notNull(),
    objeto: text("objeto").notNull(),
    listaId: uuid("lista_id"),
    antes: jsonb("antes").$type<Record<string, unknown> | null>(),
    despues: jsonb("despues").$type<Record<string, unknown> | null>(),
    resumen: jsonb("resumen").$type<Record<string, unknown> | null>(),
    usuario: text("usuario").notNull(),
    creadoAt: timestamp("creado_at", { withTimezone: true }).notNull().defaultNow(),
    revertidoDe: uuid("revertido_de"),
    versionConfig: integer("version_config").notNull().default(0),
  },
  (t) => [
    index("precios_online_cambios_tenant_idx").on(t.tenantId, t.creadoAt),
    index("precios_online_cambios_objeto_idx").on(t.tenantId, t.objeto, t.creadoAt),
  ],
)

// Cambios de costo desde Alegra que superaron el umbral de retención y esperan aprobación.
export const preciosOnlineRetenciones = pgTable(
  "precios_online_retenciones",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    alegraId: text("alegra_id").notNull(),
    costoVigente: numeric("costo_vigente", { precision: 14, scale: 4 }),
    costoPropuesto: numeric("costo_propuesto", { precision: 14, scale: 4 }),
    variacionPct: numeric("variacion_pct", { precision: 9, scale: 2 }),
    // 'pendiente' | 'aprobada' | 'rechazada' | 'resuelta' (CHECK en la migración).
    estado: text("estado").notNull().default("pendiente"),
    creadoAt: timestamp("creado_at", { withTimezone: true }).notNull().defaultNow(),
    resueltoAt: timestamp("resuelto_at", { withTimezone: true }),
    resueltoPor: text("resuelto_por"),
  },
  (t) => [
    uniqueIndex("precios_online_retenciones_pendiente_uniq")
      .on(t.tenantId, t.alegraId)
      .where(sql`${t.estado} = 'pendiente'`),
    index("precios_online_retenciones_alegra_idx").on(t.tenantId, t.alegraId, t.estado),
  ],
)

// ── Envío por zona con tarifa (change `envio-por-zona-con-tarifa`, rebanada A; migración 0101) ──
//
// Método "Envío en el día": el operador dibuja polígonos en un mapa (una geometría por zona) y le
// pone un precio FINAL con IVA incluido a cada zona. Respaldo opcional por localidad Georef o CP.
// El Shop lee las cuatro tablas con `shop_app` (SELECT; GRANT en la 0101).
//
// Drift que vive SOLO en SQL: los CHECK (tipo, margen, días, slug, ítem de Alegra obligatorio para
// activar, precio > 0, geometría array, formato de georef/cp, georef_id) y el GRANT.
export const metodosEnvio = pgTable(
  "metodos_envio",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    slug: text("slug").notNull(),
    nombre: text("nombre").notNull(),
    // 'tarifa_zona' (zonas dibujadas) | 'transportista' (0122: cotiza un tercero, ver `proveedor`).
    tipo: text("tipo").notNull().default("tarifa_zona"),
    // Id del transportista (ej. 'correo-argentino'); NULL en 'tarifa_zona' (CHECK de la 0122).
    proveedor: text("proveedor"),
    activo: boolean("activo").notNull().default(false),
    orden: smallint("orden").notNull().default(0),
    // claveProvincia (ej. 'buenosaires'): el método sólo aplica en esa provincia. Obligatoria en
    // 'tarifa_zona' (CHECK); NULL en un transportista (nacional).
    provinciaClave: text("provincia_clave"),
    // Slug de `sucursales`; NULL = sin condición de origen. Obligatoria en un transportista (CHECK).
    sucursalOrigen: text("sucursal_origen"),
    // Días operativos ISO (1 = lunes … 5 = viernes).
    diasOperativos: smallint("dias_operativos").array().notNull().default(sql`'{1,2,3,4,5}'::smallint[]`),
    horaCorte: time("hora_corte").notNull().default("09:00"),
    margenMin: smallint("margen_min").notNull().default(0),
    promesa: text("promesa").notNull().default(""),
    avisoFeriados: text("aviso_feriados").notNull().default(""),
    // Si el envío gratis de la tienda (o un cupón de envío gratis) anula la tarifa de este método.
    gratisAplica: boolean("gratis_aplica").notNull().default(false),
    // Ítem de servicio "Envío" en Alegra y su alícuota; obligatorio para activar (CHECK).
    itemAlegraId: text("item_alegra_id"),
    itemAlegraIva: numeric("item_alegra_iva", { precision: 5, scale: 2 }).notNull().default("21"),
    config: jsonb("config").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("metodos_envio_tenant_slug_uniq").on(t.tenantId, t.slug),
    index("metodos_envio_tenant_activo_idx").on(t.tenantId, t.activo),
    uniqueIndex("metodos_envio_proveedor_origen_uniq")
      .on(t.tenantId, t.proveedor, t.sucursalOrigen)
      .where(sql`${t.proveedor} is not null`),
  ],
)

export const metodosEnvioZonas = pgTable(
  "metodos_envio_zonas",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    metodoId: uuid("metodo_id").notNull().references(() => metodosEnvio.id, { onDelete: "cascade" }),
    nombre: text("nombre").notNull(),
    // Precio FINAL con IVA incluido (CHECK > 0).
    precio: numeric("precio", { precision: 12, scale: 2 }).notNull(),
    // Si dos zonas se superponen, gana la de menor orden.
    orden: smallint("orden").notNull().default(0),
    activa: boolean("activa").notNull().default(true),
    // `coordinates` de un GeoJSON MultiPolygon: [ polígono[ anillo[ [lon, lat] ] ] ]. [] = sin dibujo.
    geometria: jsonb("geometria").$type<number[][][][]>().notNull().default(sql`'[]'::jsonb`),
  },
  (t) => [
    uniqueIndex("metodos_envio_zonas_metodo_nombre_uniq").on(t.metodoId, t.nombre),
    uniqueIndex("metodos_envio_zonas_id_metodo_uniq").on(t.id, t.metodoId),
  ],
)

export const metodosEnvioZonaEntradas = pgTable(
  "metodos_envio_zona_entradas",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    zonaId: uuid("zona_id").notNull(),
    metodoId: uuid("metodo_id").notNull(),
    // 'georef' (id de localidad de Georef) | 'cp' (4 dígitos o CPA).
    tipo: text("tipo").notNull(),
    valor: text("valor").notNull(),
    etiqueta: text("etiqueta").notNull(),
    nombreNorm: text("nombre_norm").notNull(),
  },
  (t) => [
    foreignKey({
      name: "metodos_envio_zona_entradas_zona_fk",
      columns: [t.zonaId, t.metodoId],
      foreignColumns: [metodosEnvioZonas.id, metodosEnvioZonas.metodoId],
    }).onDelete("cascade"),
    // Una entrada pertenece a una sola zona por método.
    uniqueIndex("metodos_envio_zona_entradas_metodo_tipo_valor_uniq").on(t.metodoId, t.tipo, t.valor),
  ],
)

// "Localidades que atiende": prioriza y abrevia el autocompletado del Shop ("mdp") y acota el
// precio estimado antes de tener la dirección (centro y rectángulo de la localidad).
export const metodosEnvioLocalidades = pgTable(
  "metodos_envio_localidades",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    metodoId: uuid("metodo_id").notNull().references(() => metodosEnvio.id, { onDelete: "cascade" }),
    georefId: text("georef_id").notNull(),
    etiqueta: text("etiqueta").notNull(),
    nombreNorm: text("nombre_norm").notNull(),
    abreviaturas: text("abreviaturas").array().notNull().default(sql`'{}'::text[]`),
    centroLat: numeric("centro_lat", { precision: 9, scale: 6 }),
    centroLon: numeric("centro_lon", { precision: 9, scale: 6 }),
    bboxSur: numeric("bbox_sur", { precision: 9, scale: 6 }),
    bboxOeste: numeric("bbox_oeste", { precision: 9, scale: 6 }),
    bboxNorte: numeric("bbox_norte", { precision: 9, scale: 6 }),
    bboxEste: numeric("bbox_este", { precision: 9, scale: 6 }),
  },
  (t) => [uniqueIndex("metodos_envio_localidades_metodo_georef_uniq").on(t.metodoId, t.georefId)],
)

// ── Envío gratis por zona (change `envio-gratis-por-zona`, migración 0120) ──────────────────────
// Reglas de envío gratis por tenant: mínimo sin impuestos (NULL = sin mínimo) y destinos (todo el
// país, provincias o localidades de Georef). Un destino pertenece a UNA regla del tenant (UNIQUE
// parciales). `destinos.tenant_id` está denormalizado: el repo lo escribe igual al de su regla.
// Drift que vive SOLO en SQL (0120): los CHECK, el GRANT SELECT a `shop_app` y la copia de datos.
export const envioGratisReglas = pgTable(
  "envio_gratis_reglas",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    nombre: text("nombre").notNull(),
    activo: boolean("activo").notNull().default(true),
    orden: integer("orden").notNull().default(0),
    // Sin impuestos; NULL = sin mínimo.
    minimo: numeric("minimo", { precision: 12, scale: 2 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("envio_gratis_reglas_tenant_idx").on(t.tenantId)],
)

export const envioGratisReglaDestinos = pgTable(
  "envio_gratis_regla_destinos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reglaId: uuid("regla_id").notNull().references(() => envioGratisReglas.id, { onDelete: "cascade" }),
    tenantId: text("tenant_id").notNull(),
    // 'pais' | 'provincia' | 'localidad'
    tipo: text("tipo").notNull(),
    // claveProvincia (ej. 'buenosaires'); NULL sólo en 'pais'.
    provinciaClave: text("provincia_clave"),
    georefId: text("georef_id"),
    // "Mar del Plata — Buenos Aires"; sólo localidades.
    etiqueta: text("etiqueta"),
    nombreNorm: text("nombre_norm"),
    abreviaturas: text("abreviaturas").array().notNull().default(sql`'{}'::text[]`),
    centroLat: numeric("centro_lat", { precision: 9, scale: 6 }),
    centroLon: numeric("centro_lon", { precision: 9, scale: 6 }),
    bboxSur: numeric("bbox_sur", { precision: 9, scale: 6 }),
    bboxOeste: numeric("bbox_oeste", { precision: 9, scale: 6 }),
    bboxNorte: numeric("bbox_norte", { precision: 9, scale: 6 }),
    bboxEste: numeric("bbox_este", { precision: 9, scale: 6 }),
  },
  (t) => [
    index("egrd_regla_idx").on(t.reglaId),
    uniqueIndex("egrd_pais_uniq").on(t.tenantId).where(sql`${t.tipo} = 'pais'`),
    uniqueIndex("egrd_provincia_uniq").on(t.tenantId, t.provinciaClave).where(sql`${t.tipo} = 'provincia'`),
    uniqueIndex("egrd_localidad_uniq").on(t.tenantId, t.georefId).where(sql`${t.tipo} = 'localidad'`),
  ],
)

// ── Compras en tránsito (change `compras-en-transito`) ───────────────────────────────────────────
// La factura del proveedor se carga en Alegra como bill con una línea de «Mercadería en tránsito»
// por alícuota; al recibir, el CRM pasa el neto recibido a los ítems. Las bills se escriben SOLO
// desde compras-service. Importes en CENTAVOS enteros; cantidades numeric(14,3); `neto_e5` en
// cienmilésimas de peso (precio_centavos x cantidad_milésimas, exacto: Alegra no redondea por
// línea). Cero datos reales. Sin GRANT a `shop_app`: el costo no viaja al Shop.
//
// Drift que vive SOLO en SQL (0105): los CHECK (moneda, estados, importes y cantidades).

// Configuración por cuenta de Alegra: categoría contable del tránsito, mapa de percepciones
// (nombre -> idPerception de Alegra; el catálogo no es listable por API) y almacén por defecto.
export const alegraComprasConfig = pgTable(
  "alegra_compras_config",
  {
    tenantId: text("tenant_id").notNull(),
    cuentaId: uuid("cuenta_id").notNull(),
    categoriaTransitoId: text("categoria_transito_id"),
    // Nombre buscado/forzado de la cuenta contable (override cuando hay más de una coincidencia).
    categoriaTransitoNombre: text("categoria_transito_nombre"),
    percepciones: jsonb("percepciones").$type<Record<string, string>>().notNull().default({}),
    almacenId: text("almacen_id"),
    updatedBy: uuid("updated_by").references(() => adminUsers.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.cuentaId], name: "alegra_compras_config_pk" }),
    foreignKey({
      name: "alegra_compras_config_cuenta_fk",
      columns: [t.tenantId, t.cuentaId],
      foreignColumns: [alegraCuentas.tenantId, alegraCuentas.id],
    }).onDelete("cascade"),
  ],
)

export const compras = pgTable(
  "compras",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id),
    cuentaId: uuid("cuenta_id").notNull(),
    proveedorAlegraId: text("proveedor_alegra_id").notNull(),
    proveedorNombre: text("proveedor_nombre").notNull(),
    proveedorCuit: text("proveedor_cuit"),
    numeroFactura: text("numero_factura").notNull(),
    fecha: date("fecha", { mode: "string" }).notNull(),
    vencimiento: date("vencimiento", { mode: "string" }).notNull(),
    observaciones: text("observaciones"),
    moneda: text("moneda").notNull().default("ARS"),
    almacenId: text("almacen_id").notNull(),
    // creando | pendiente | parcial | completa | cerrada_faltante | anulada | anulada_en_alegra
    estado: text("estado").notNull().default("creando"),
    // Alegra cambió algo que el CRM no sabe explicar: sin acciones hasta «Re-sincronizar».
    desincronizada: boolean("desincronizada").notNull().default(false),
    alegraBillId: text("alegra_bill_id"),
    // Neto, IVA y percepciones ESPERADOS; total = lo que debe dar la bill (IVA exacto, un redondeo).
    netoCentavos: bigint("neto_centavos", { mode: "number" }).notNull(),
    ivaCentavos: bigint("iva_centavos", { mode: "number" }).notNull(),
    percepcionesCentavos: bigint("percepciones_centavos", { mode: "number" }).notNull().default(0),
    totalCentavos: bigint("total_centavos", { mode: "number" }).notNull(),
    // Último estado conocido de las líneas de la bill (para detectar ediciones externas).
    snapshot: jsonb("snapshot"),
    snapshotHash: text("snapshot_hash"),
    idempotencyKey: text("idempotency_key").notNull(),
    creadaPor: uuid("creada_por").references(() => adminUsers.id, { onDelete: "set null" }),
    // Cierre con faltante (nota de débito del proveedor).
    cierreEstado: text("cierre_estado"),
    cierreIdempotencyKey: text("cierre_idempotency_key"),
    cierreNcNumero: text("cierre_nc_numero"),
    cierreImporteCentavos: bigint("cierre_importe_centavos", { mode: "number" }),
    cierreAlegraId: text("cierre_alegra_id"),
    cierreMotivo: text("cierre_motivo"),
    cierreAt: timestamp("cierre_at", { withTimezone: true }),
    anuladaAt: timestamp("anulada_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "compras_cuenta_fk",
      columns: [t.tenantId, t.cuentaId],
      foreignColumns: [alegraCuentas.tenantId, alegraCuentas.id],
    }),
    // Lo necesitan las FK compuestas de las tablas hijas (el hijo no puede ser de otro tenant).
    uniqueIndex("compras_tenant_id_uniq").on(t.tenantId, t.id),
    uniqueIndex("compras_tenant_idempotency_uniq").on(t.tenantId, t.idempotencyKey),
    // Mismo proveedor + número en la cuenta: una sola compra viva.
    uniqueIndex("compras_proveedor_numero_uniq")
      .on(t.tenantId, t.cuentaId, t.proveedorAlegraId, t.numeroFactura)
      .where(sql`${t.estado} NOT IN ('anulada','anulada_en_alegra')`),
    uniqueIndex("compras_alegra_bill_uniq")
      .on(t.tenantId, t.cuentaId, t.alegraBillId)
      .where(sql`${t.alegraBillId} IS NOT NULL`),
    index("compras_tenant_estado_idx").on(t.tenantId, t.estado, t.createdAt.desc()),
  ],
)

export const compraItems = pgTable(
  "compra_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull(),
    compraId: uuid("compra_id").notNull(),
    orden: integer("orden").notNull(),
    // catalog_products.alegra_id (real o sintético `<slug>:<id>`) e id real del ítem en la cuenta.
    alegraId: text("alegra_id").notNull(),
    itemIdCuenta: text("item_id_cuenta").notNull(),
    codigo: text("codigo"),
    nombre: text("nombre").notNull(),
    cantidadPedida: numeric("cantidad_pedida", { precision: 14, scale: 3 }).notNull(),
    cantidadRecibida: numeric("cantidad_recibida", { precision: 14, scale: 3 }).notNull().default("0"),
    // Costo unitario NETO (sin IVA ni percepciones), en centavos.
    costoUnitarioCentavos: bigint("costo_unitario_centavos", { mode: "number" }).notNull(),
    ivaPorcentaje: numeric("iva_porcentaje", { precision: 5, scale: 2 }).notNull(),
    taxAlegraId: text("tax_alegra_id").notNull(),
    // Subtotal exacto (costo x cantidad pedida) en cienmilésimas de peso, fijado al crear.
    netoE5: bigint("neto_e5", { mode: "number" }).notNull(),
  },
  (t) => [
    foreignKey({
      name: "compra_items_compra_fk",
      columns: [t.tenantId, t.compraId],
      foreignColumns: [compras.tenantId, compras.id],
    }).onDelete("cascade"),
    uniqueIndex("compra_items_tenant_id_uniq").on(t.tenantId, t.id),
    uniqueIndex("compra_items_compra_orden_uniq").on(t.compraId, t.orden),
  ],
)

// Percepciones: NO son líneas de la bill; se aplican con PUT /bills/{id}/perceptions (reemplaza la
// lista completa) y sobreviven al PUT de purchases. `alegraPerceptionId` = idPerception (uuid).
export const compraPercepciones = pgTable(
  "compra_percepciones",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull(),
    compraId: uuid("compra_id").notNull(),
    alegraPerceptionId: text("alegra_perception_id").notNull(),
    nombre: text("nombre").notNull(),
    importeCentavos: bigint("importe_centavos", { mode: "number" }).notNull(),
    numeroCertificado: text("numero_certificado"),
  },
  (t) => [
    foreignKey({
      name: "compra_percepciones_compra_fk",
      columns: [t.tenantId, t.compraId],
      foreignColumns: [compras.tenantId, compras.id],
    }).onDelete("cascade"),
    index("compra_percepciones_compra_idx").on(t.compraId),
  ],
)

export const compraRecepciones = pgTable(
  "compra_recepciones",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull(),
    compraId: uuid("compra_id").notNull(),
    secuencia: integer("secuencia").notNull(),
    // pendiente | aplicada | fallida | incierta
    estado: text("estado").notNull().default("pendiente"),
    idempotencyKey: text("idempotency_key").notNull(),
    remito: text("remito"),
    fecha: date("fecha", { mode: "string" }).notNull(),
    notas: text("notas"),
    lineasAntesHash: text("lineas_antes_hash").notNull(),
    lineasEsperadasHash: text("lineas_esperadas_hash").notNull(),
    totalAntesCentavos: bigint("total_antes_centavos", { mode: "number" }).notNull(),
    totalDespuesCentavos: bigint("total_despues_centavos", { mode: "number" }),
    motivoFallo: text("motivo_fallo"),
    creadaPor: uuid("creada_por").references(() => adminUsers.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    aplicadaAt: timestamp("aplicada_at", { withTimezone: true }),
  },
  (t) => [
    foreignKey({
      name: "compra_recepciones_compra_fk",
      columns: [t.tenantId, t.compraId],
      foreignColumns: [compras.tenantId, compras.id],
    }).onDelete("cascade"),
    uniqueIndex("compra_recepciones_tenant_id_uniq").on(t.tenantId, t.id),
    uniqueIndex("compra_recepciones_compra_secuencia_uniq").on(t.compraId, t.secuencia),
    uniqueIndex("compra_recepciones_compra_idempotency_uniq").on(t.compraId, t.idempotencyKey),
    // A lo sumo UNA recepción en vuelo por compra: es el lock lógico mientras se llama a Alegra.
    uniqueIndex("compra_recepciones_en_vuelo_uniq")
      .on(t.compraId)
      .where(sql`${t.estado} IN ('pendiente','incierta')`),
  ],
)

export const compraRecepcionItems = pgTable(
  "compra_recepcion_items",
  {
    tenantId: text("tenant_id").notNull(),
    recepcionId: uuid("recepcion_id").notNull(),
    compraItemId: uuid("compra_item_id").notNull(),
    cantidad: numeric("cantidad", { precision: 14, scale: 3 }).notNull(),
    // Neto exacto movido a este ítem en la recepción (E5).
    montoNetoE5: bigint("monto_neto_e5", { mode: "number" }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.recepcionId, t.compraItemId], name: "compra_recepcion_items_pk" }),
    foreignKey({
      name: "compra_recepcion_items_recepcion_fk",
      columns: [t.tenantId, t.recepcionId],
      foreignColumns: [compraRecepciones.tenantId, compraRecepciones.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "compra_recepcion_items_item_fk",
      columns: [t.tenantId, t.compraItemId],
      foreignColumns: [compraItems.tenantId, compraItems.id],
    }).onDelete("cascade"),
  ],
)
