import {
  pgSchema,
  check,
  uuid,
  text,
  jsonb,
  timestamp,
  date,
  integer,
  numeric,
  boolean,
  index,
  uniqueIndex,
  primaryKey,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { PlanDeCuotas, PlanPedido } from "../lib/pagos/cuotas-tipos";
import type { InfoPago, PagoInfoOrden } from "../lib/pagos/tipos";
import type { ReglaAplicada } from "../lib/sucursales";
import type { CuentaPagoSnapshot } from "../lib/cuentas-bancarias";
import type { SnapshotVentaSinStock } from "../lib/venta-sin-stock";
import type { CuponPedido } from "../lib/cupones/tipos";
import type { EnvioDetalle, EnvioDetalleTransporte } from "../lib/envio-snapshot";
import type { DatosDespacho, EventoEnvio } from "../lib/envios/tipos";
import type { ReglaGratisSnapshot } from "../lib/envio-gratis";

/**
 * Todas las tablas del Shop viven en el esquema `shop` de la base del CRM.
 *
 * Una sola base, dos dueños de datos: el CRM ocupa `public` y el Shop ocupa
 * `shop`. Declararlo con `pgSchema` (y no con un `search_path` del rol) hace que
 * drizzle califique cada tabla (`"shop"."orders"`) en todo el SQL que genera:
 * nada depende de cómo esté configurada la conexión, que detrás del pooler ni
 * siquiera garantiza los settings a nivel rol.
 *
 * Las migraciones llevan su propio control en `shop.__drizzle_migrations` (ver
 * drizzle.config.ts y src/db/migrate.ts), separado del `drizzle.*` del CRM.
 */
export const shop = pgSchema("shop");

/*
 * El catálogo NO vive en este esquema: el Shop lo lee de las vistas del CRM
 * (`public.catalog_products_shop` / `public.catalog_categories_shop`, ver
 * src/db/crm.ts). Las tablas del espejo propio (catalog_products,
 * catalog_categories y catalog_sync_log de este esquema) se dropearon en 0015.
 */

/**
 * Vinculación entre una cuenta de acceso (Clerk) y un cliente de Alegra.
 *
 * Son dos identidades distintas y no se corresponden 1 a 1:
 * - Clerk responde "quién está navegando" (una persona con un email de Google).
 * - Alegra responde "qué cliente es" (un CUIT, con su lista de precios y su
 *   cuenta corriente).
 *
 * Una empresa puede tener tres empleados comprando, cada uno con su Google, y
 * los tres apuntando al mismo `alegraContactId`. Y alguien puede comprar sin
 * ninguna vinculación: es consumidor final y ve la lista general.
 *
 * Los datos del cliente quedan como SNAPSHOT para no pegarle a Alegra en cada
 * request. La lista de precios sí se re-lee al cotizar — ver src/lib/auth.ts.
 */
export const clientLinks = shop.table(
  "client_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clerkUserId: text("clerk_user_id").notNull(),
    /** Id del contacto en Alegra = `codigocliente` en la sesión vieja del CRM. */
    alegraContactId: text("alegra_contact_id").notNull(),
    razonSocial: text("razon_social"),
    cuit: text("cuit"),
    idPriceList: text("id_price_list"),
    tipoCuenta: text("tipo_cuenta"), // 'corriente' | 'contado'
    /**
     * 'activa' | 'revocada' | 'sin_coincidencia'.
     *
     * Nunca se borra: la revocación es auditable. `sin_coincidencia` no es un
     * vínculo — es la marca de "ya buscamos el email de este usuario en Alegra
     * y no había nada", para no repetir esa consulta en cada visita.
     */
    estado: text("estado").notNull().default("activa"),
    /**
     * Cómo se probó la identidad:
     * - `email_verificado`: el email con el que entró (verificado por Clerk) ya
     *   figura en el contacto de Alegra. Es la misma prueba que el OTP —
     *   controlar esa casilla — pero ya la hizo Clerk al autenticar.
     * - `otp_email`: código a la casilla registrada. Para quien entra con un
     *   mail distinto al que tiene cargado el sistema.
     * - `cookie_crm` | `operador`.
     */
    metodo: text("metodo").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    /**
     * Auditoría de los vínculos que se hacen o deshacen desde el admin del CRM
     * (metodo 'operador', 0019): id y nombre CONGELADO del usuario del CRM (sin FK
     * a admin_users, así el historial sobrevive a su baja). Los caminos del Shop
     * no las escriben: quedan en null.
     */
    vinculadoPor: uuid("vinculado_por"),
    vinculadoPorNombre: text("vinculado_por_nombre"),
    revocadoPor: uuid("revocado_por"),
    revocadoPorNombre: text("revocado_por_nombre"),
    /**
     * Cuenta de Alegra a la que pertenece `alegra_contact_id` (migración 0047, change
     * `shop-contactos-alegra-mdp`): `principal` o el slug de una cuenta secundaria del tenant
     * (`mdp`). Los ids de Alegra NO son únicos entre cuentas: el contacto 123 de una cuenta es otra
     * empresa en la otra. El Shop lee y escribe sólo los vínculos de la cuenta de su despliegue
     * (`shopCuentaAlegra()`); los de otra cuenta quedan inertes (no se revocan). Filas anteriores a
     * la 0047 = `principal`.
     */
    alegraAccount: text("alegra_account").notNull().default("principal"),
  },
  (t) => [
    // Un usuario puede tener UNA sola vinculación activa POR CUENTA de Alegra,
    // pero sí varias revocadas en el historial. De ahí el índice parcial: un
    // unique común impediría re-vincular después de una revocación. Un usuario
    // con un vínculo `principal` activo puede tener además uno activo en otra
    // cuenta (el de otro despliegue).
    // El viejo `cl_user_activa` (una activa por usuario en total) se borró en 0049.
    uniqueIndex("cl_user_cuenta_activa")
      .on(t.clerkUserId, t.alegraAccount)
      .where(sql`${t.estado} = 'activa'`),
    check("client_links_alegra_account_check", sql`${t.alegraAccount} ~ '^[a-z0-9][a-z0-9-]{0,39}$'`),
    // Un cliente de Alegra sí puede tener varios usuarios activos (la misma
    // persona con dos emails, varias personas de una empresa): cada uno pasó
    // por el código al email de Alegra. `cl_contacto_activa` se borró en 0014.
    index("cl_contacto").on(t.alegraContactId),
    // Último vínculo de cada usuario en cualquier estado (el listado "Clientes
    // de la tienda" del CRM). `cl_user_cuenta_activa` es parcial y no sirve para eso.
    index("cl_usuario_fecha").on(t.clerkUserId, t.createdAt),
  ],
);

/**
 * Datos de facturación del comprador.
 *
 * Ojo con la confusión fácil: el CUIT de acá NO es el mismo concepto que el
 * CUIT de `client_links`, aunque sea el mismo número.
 *
 * - Acá es **un dato de la factura**: "emitíme el comprobante a este CUIT". Lo
 *   carga el cliente y es editable, porque sin esto no se le puede facturar a
 *   nadie. No otorga absolutamente nada.
 * - En `client_links` es **un reclamo de identidad**: "yo SOY ese cliente de
 *   Alegra, dame su lista de precios y su cuenta corriente". Eso se prueba con
 *   OTP y nunca se tipea.
 *
 * Cuando el usuario vincula, Alegra pasa a ser la fuente de verdad y este
 * perfil queda de solo lectura: los datos ya no son "lo que el cliente dice"
 * sino "lo que factura el sistema".
 */
export const billingProfiles = shop.table(
  "billing_profiles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clerkUserId: text("clerk_user_id").notNull(),

    /**
     * 'AR' | 'BR' | 'PY'. País del documento: define qué documentos se aceptan
     * y cómo se validan, y si se ofrece envío (solo Argentina). El domicilio
     * fiscal NO depende de esto.
     */
    pais: text("pais").notNull().default("AR"),
    /**
     * AR: 'CUIT' | 'DNI' (| 'CUIL', deducido del espejo). BR: 'CNPJ' | 'CPF'.
     * PY: 'RUC' | 'CI'.
     *
     * Documento, razón social y condición admiten NULL desde la 0009: un
     * comprador vinculado a Alegra (cuyos datos de facturación salen del espejo
     * del CRM) puede tener una fila "sólo teléfono". Una fila así nunca cuenta
     * como perfil completo (`perfilCompleto`).
     */
    tipoDoc: text("tipo_doc"),
    /** Sin guiones ni puntos: se normaliza al guardar. Solo el CNPJ trae letras. */
    nroDoc: text("nro_doc"),
    /** Razón social, o nombre y apellido si es consumidor final. */
    razonSocial: text("razon_social"),
    /** 'consumidor_final' | 'monotributo' | 'responsable_inscripto' | 'exento'. */
    condicionIva: text("condicion_iva"),

    // --- Domicilio fiscal (el de la factura, no el de entrega) ---
    domicilioCalle: text("domicilio_calle"),
    domicilioCiudad: text("domicilio_ciudad"),
    domicilioProvincia: text("domicilio_provincia"),
    domicilioCp: text("domicilio_cp"),

    /**
     * Teléfono de contacto para el pedido. Se guarda como lo escribió el
     * cliente (con "+", espacios o guiones) y el checkout lo precarga: sin esto
     * había que tipearlo en cada compra. Opcional en el perfil; el pedido lo
     * sigue exigiendo y, si el perfil no lo tenía, lo aprende de ahí.
     */
    telefono: text("telefono"),

    /**
     * Se detectó que este documento ya existe como contacto en Alegra. NO
     * vincula nada: solo habilita el aviso "parece que ya sos cliente" y marca
     * el pedido para que un operador lo mire antes de facturar. Vincular solo
     * por coincidencia de CUIT sería exactamente el agujero que tapa el OTP.
     */
    coincideConAlegra: text("coincide_con_alegra"),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("bp_user").on(t.clerkUserId),
    index("bp_doc").on(t.nroDoc),
  ],
);

/**
 * Códigos de un solo uso para probar que una cuenta corriente es tuya.
 *
 * Dos reglas que hacen que esto valga algo, y que el OTP del CRM no cumple:
 *
 * 1. El código se manda al email que YA está cargado en Alegra, nunca a uno que
 *    el usuario escriba. Si vuelve al que lo pidió, no prueba nada.
 * 2. Acá se guarda un HASH, no el código. Quien lea la base no puede usarlo.
 *
 * El CUIT no alcanza como prueba: en Argentina es público — está en cada
 * factura y en el padrón de AFIP.
 */
export const linkOtps = shop.table(
  "link_otps",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clerkUserId: text("clerk_user_id").notNull(),
    alegraContactId: text("alegra_contact_id").notNull(),
    /** SHA-256 del código. El código en claro solo existe en el email. */
    codeHash: text("code_hash").notNull(),
    /** Destino enmascarado (j***@empresa.com) para poder mostrarlo sin filtrarlo. */
    destinoMasked: text("destino_masked").notNull(),
    intentos: integer("intentos").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /**
     * Cuenta de Alegra del contacto del código (migración 0047). Un código pedido en una cuenta
     * no sirve para confirmar en otra: el id del contacto sería de otra empresa.
     */
    alegraAccount: text("alegra_account").notNull().default("principal"),
  },
  (t) => [
    index("lo_user").on(t.clerkUserId, t.createdAt),
    index("lo_expira").on(t.expiresAt),
  ],
);

/**
 * Pedidos armados desde el shop.
 *
 * El pedido es el ÚNICO concepto del que el Shop es dueño: Alegra no se entera
 * hasta que un operador factura a mano. Por eso vive entero acá y no se replica.
 *
 * Todo lo que se le prometió al cliente queda CONGELADO en la fila: razón
 * social, precios, IVA, totales. Si mañana cambia el precio en Alegra o el
 * cliente cambia de lista, un pedido histórico no puede mutar — es el registro
 * de lo que se acordó, no una vista del catálogo actual.
 */
export const orders = shop.table(
  "orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /**
     * Número correlativo visible al cliente (se muestra como PED-00001000).
     * Identity y no un contador en app: dos checkouts simultáneos con un
     * `max(numero) + 1` se pisan, la secuencia de Postgres no.
     */
    numero: integer("numero").generatedAlwaysAsIdentity({ startWith: 1000 }).notNull(),

    /**
     * Tenant dueño del pedido (slug de `public.tenants.id` del CRM).
     *
     * Obligatorio y sin default a propósito: la base es compartida con el CRM,
     * que lista los pedidos por tenant; un pedido sin tenant sería invisible
     * para todos, y un default lo asignaría en silencio al tenant equivocado.
     * Sin FK: es otro esquema, y el rol de runtime del Shop no tiene REFERENCES
     * sobre `public`.
     */
    tenantId: text("tenant_id").notNull(),

    // --- Cliente (snapshot de la sesión al momento de comprar) ---
    /**
     * Quién compró, del lado del acceso. Es el ancla del pedido: siempre está,
     * incluso cuando el comprador no tiene cuenta corriente.
     */
    clerkUserId: text("clerk_user_id"),
    /**
     * Id del contacto en Alegra. NULL = consumidor final: alguien logueado que
     * compró sin vincular cuenta corriente, a lista general. Por eso no es
     * `notNull`: exigirlo obligaría a inventar un contacto falso en Alegra para
     * cada visitante, que es exactamente lo que no queremos.
     */
    clienteCodigo: text("cliente_codigo"),
    /**
     * Cuenta de Alegra del despliegue donde se hizo el pedido (migración 0048, change
     * `shop-contactos-alegra-mdp`): `principal` o el slug de una secundaria (`mdp`). Es la cuenta a
     * la que pertenece `cliente_codigo` (los ids de Alegra no son únicos entre cuentas). La escribe
     * SIEMPRE el Shop con `shopCuentaAlegra()`, también sin cliente vinculado. "Mis pedidos" filtra
     * por código Y cuenta; el CRM la usa para decidir si reusa `cliente_codigo` al facturar.
     * Pedidos anteriores a la 0048 = `principal`.
     */
    clienteCuenta: text("cliente_cuenta").notNull().default("principal"),
    clienteRazonSocial: text("cliente_razon_social"),
    clienteCuit: text("cliente_cuit"),
    clienteEmail: text("cliente_email"),
    /** Lista de precios con la que se cotizó. null = lista principal. */
    idPriceList: text("id_price_list"),

    // --- Contacto para este pedido (puede diferir del titular de la cuenta) ---
    contactoNombre: text("contacto_nombre").notNull(),
    contactoTelefono: text("contacto_telefono").notNull(),

    // --- Entrega ---
    entregaTipo: text("entrega_tipo").notNull(), // 'retiro' | 'envio'
    entregaCiudad: text("entrega_ciudad"),
    entregaDireccion: text("entrega_direccion"),

    // --- Facturación (copia congelada del perfil al momento de comprar) ---
    //
    // Se copia en vez de referenciar `billing_profiles`: si el cliente después
    // corrige su razón social o se muda, una factura ya emitida no puede
    // cambiar retroactivamente. El pedido es el registro de lo que se acordó.
    facturacionTipoDoc: text("facturacion_tipo_doc"),
    facturacionNroDoc: text("facturacion_nro_doc"),
    facturacionRazonSocial: text("facturacion_razon_social"),
    facturacionCondicionIva: text("facturacion_condicion_iva"),
    facturacionDomicilio: text("facturacion_domicilio"),
    /**
     * Un operador debe revisar el pedido antes de facturar. El porqué va en
     * `motivoRevision`.
     */
    requiereRevision: boolean("requiere_revision").notNull().default(false),
    /**
     * Por qué requiere revisión (0010): 'documento_incompatible' |
     * 'condicion_iva_desconocida' | 'facturacion_en_pedido' |
     * 'otra_lista_precios' (ver `src/lib/motivo-revision.ts`). Sin CHECK a
     * propósito: sumar un motivo no pide migración. NULL en pedidos anteriores
     * a la 0010 y en los que no requieren revisión. Lo lee el CRM.
     */
    motivoRevision: text("motivo_revision"),

    // --- Pago ---
    pagoMetodo: text("pago_metodo").notNull(), // 'transferencia' | 'efectivo' | 'cuenta_corriente' | 'mercadopago'
    /**
     * 'pendiente' | 'pagado' | 'fallido'.
     *
     * Para los métodos offline lo mueve un operador. Para los online lo mueve
     * el webhook del proveedor, que es la ÚNICA fuente de verdad: la URL de
     * retorno del comprador se puede escribir a mano en la barra del navegador.
     */
    pagoEstado: text("pago_estado").notNull().default("pendiente"),

    /** 'mercadopago' | 'mobbex' | 'modo'. null = pago offline. */
    pagoProveedor: text("pago_proveedor"),
    /**
     * Id del pago en el proveedor. Único: es lo que hace idempotente al webhook,
     * que MP reintenta y puede mandar repetido.
     */
    pagoReferencia: text("pago_referencia"),
    /** 'tarjeta' | 'cuenta_mp'. Para poder mirar el mix de medios después. */
    pagoMedio: text("pago_medio"),
    /**
     * `status_detail` crudo del proveedor. Se guarda sin traducir a propósito:
     * cuando un cliente llama porque "no le anda la tarjeta", el motivo real es
     * lo único que permite ayudarlo. El mensaje que ve él es una traducción de
     * esto, no el dato.
     */
    pagoDetalle: text("pago_detalle"),
    pagoActualizadoEn: timestamp("pago_actualizado_en", { withTimezone: true }),

    // --- Estado del pedido ---
    estado: text("estado").notNull().default("pendiente"),
    /**
     * Motivo de la cancelación. Obligatorio cuando `estado = 'cancelado'` (lo
     * garantiza `orders_cancelacion_motivo_check`, para los DOS escritores: el
     * CRM y el propio Shop). Es un dato INTERNO: no se mapea nunca a lo que ve
     * el cliente. No se reutiliza `notas`, que es la aclaración que escribió el
     * comprador y que se le muestra de vuelta en Mis compras.
     */
    cancelacionMotivo: text("cancelacion_motivo"),
    /**
     * Auditoría del último cambio de estado. Todo null en un pedido recién
     * creado. `estadoActualizadoPor` es el id del operador del CRM
     * (`admin_users.id`), sin FK por ser otro esquema; queda null cuando el
     * cambio lo hace el propio cliente. El nombre se guarda como snapshot
     * para poder mostrar quién fue aunque el usuario se renombre o se borre.
     */
    estadoActualizadoEn: timestamp("estado_actualizado_en", { withTimezone: true }),
    estadoActualizadoPor: uuid("estado_actualizado_por"),
    estadoActualizadoPorNombre: text("estado_actualizado_por_nombre"),

    /**
     * Quién registró (o anuló) el último pago OFFLINE desde el CRM: operador y su nombre al
     * momento, sin FK (mismo patrón que `estadoActualizado*`). NULL en los pagos online, que
     * mueve el webhook del proveedor, y en los pedidos anteriores a la 0017.
     */
    pagoRegistradoPor: uuid("pago_registrado_por"),
    pagoRegistradoPorNombre: text("pago_registrado_por_nombre"),

    // --- Totales congelados ---
    subtotal: numeric("subtotal", { precision: 14, scale: 2 }).notNull(),
    iva: numeric("iva", { precision: 14, scale: 2 }).notNull(),
    costoEnvio: numeric("costo_envio", { precision: 14, scale: 2 }).notNull().default("0"),
    /**
     * Si el envío a domicilio resultó gratis según la regla vigente al pedir (`envio-gratis-
     * configurable`). NULL = retiro o pedido anterior a la 0027 (sin dato); false = envío a
     * domicilio con costo a coordinar. El costo online es siempre 0: esto distingue "gratis" de
     * "a coordinar" en Pedidos del admin.
     */
    envioGratis: boolean("envio_gratis"),
    /**
     * Cuenta bancaria congelada al crear un pedido por transferencia (change
     * `pago-transferencia-comprobante`). NULL = no había cuenta aplicable (u otro medio de pago, o
     * pedido anterior a la 0029): las vistas muestran "Le enviaremos los datos para transferir".
     * Se muestra lo congelado, nunca se vuelve a resolver.
     */
    pagoCuenta: jsonb("pago_cuenta").$type<CuentaPagoSnapshot>(),
    total: numeric("total", { precision: 14, scale: 2 }).notNull(),

    notas: text("notas"),

    /**
     * Clave que manda el checkout para que un reintento no cree un pedido de más.
     *
     * El caso que resuelve no es el doble clic (eso lo tapa el botón
     * deshabilitado), sino el peor: el POST llega, el pedido se crea, y la
     * respuesta se pierde en el camino. El cliente ve "no pudimos conectarnos",
     * reintenta, y termina con dos pedidos por una sola compra. Con pago online
     * eso sería un cobro doble.
     *
     * Nullable porque los pedidos anteriores a esta columna no la tienen, y
     * porque un pedido cargado a mano por un operador tampoco necesita una.
     */
    idempotencyKey: text("idempotency_key"),

    // --- Cuotas (cambio cuotas-configurables) ---
    /**
     * Máximo de cuotas congelado al crear el pedido, calculado en el server sobre
     * el total real. null = pedido anterior al cambio o sin oferta leíble al
     * crearlo ⇒ la ruta de pago aplica el comportamiento legacy (clamp 1..24).
     */
    cuotasMax: integer("cuotas_max"),
    /**
     * Snapshot `PlanPedido` (proveedor, máximo, opciones, versión de config).
     * Auditoría: la ruta de pago sólo lee `cuotas_max`. Pedidos anteriores a
     * cuotas v2 pueden traer el shape v1 (con `maxPorMedio`).
     */
    cuotasPlan: jsonb("cuotas_plan").$type<PlanPedido>(),
    /**
     * Cuotas sin interés congeladas al crear el pedido (change `listas-precio-online`, rebanada D):
     * 1 = un pago, N >= 2 = N cuotas. El pedido ya cotizó con la lista de esa cantidad
     * (`id_price_list`), así que `total` es el total en cuotas. null = pedido anterior o creado con
     * el flag `cuotas-cobro` apagado (rige el clamp de siempre). El cobro tiene que coincidir.
     */
    cuotas: integer("cuotas"),
    /**
     * Forma de pago con la que se cotizó y congeló el total (migración 0036, change
     * `listas-por-forma-de-pago`): `credito`, `debito` o `cuenta_mp`; `credito_1pago` (migración 0051,
     * change `credito-un-pago`) = crédito en 1 pago con lista propia. SOLO se guarda cuando el medio
     * tiene precios distintos por forma (`hayPreciosPorForma`); null = pedido anterior o medio sin
     * precios por forma, y entonces el cobro no valida la forma.
     */
    formaCobro: text("forma_cobro"),
    /**
     * Sitio (origen https) donde se hizo el pedido (migración 0044). Sale del entorno del despliegue,
     * nunca del request. Los mails del pedido linkean a este sitio. null = pedido anterior.
     */
    sitioOrigen: text("sitio_origen"),
    // --- Envío por zona (migración 0046, change `envio-por-zona-con-tarifa`) ---
    // Snapshot del método "Envío en el día" con el que se cotizó el pedido. Todo NULL = retiro, envío
    // a coordinar o pedido anterior. Cambiar el método en el CRM después no altera un pedido creado.
    /** Slug del método de envío (`metodos_envio.slug`). */
    envioMetodo: text("envio_metodo"),
    /** Nombre de la zona de tarifa que resolvió la dirección. */
    envioZona: text("envio_zona"),
    /** Promesa de entrega mostrada al comprador al pedir (estimación, no compromiso). */
    envioPromesa: text("envio_promesa"),
    /** Fecha estimada de entrega al crear el pedido (fecha civil argentina). */
    envioEntregaEstimada: date("envio_entrega_estimada", { mode: "string" }),
    /** Cuándo se confirmó el pedido (primer evento entre pago aprobado, pago manual y paso a confirmado). */
    envioConfirmadoEn: timestamp("envio_confirmado_en", { withTimezone: true }),
    /** Fecha de entrega calculada con el instante de confirmación y el horario congelado. */
    envioEntregaConfirmada: date("envio_entrega_confirmada", { mode: "string" }),
    /** Foto completa del envío (ver `EnvioDetalle` en lib/envio-snapshot.ts). Coordenadas = dato personal. */
    envioDetalle: jsonb("envio_detalle").$type<EnvioDetalle | EnvioDetalleTransporte>(),
    /**
     * La regla de envío gratis que dio el gratis, congelada al crear el pedido (migración 0053, change
     * `envio-gratis-por-zona`). NULL = retiro, envío sin gratis por regla (o gratis sólo por cupón), o
     * pedido anterior. Cambiar el medio de pago no la toca.
     */
    envioGratisRegla: jsonb("envio_gratis_regla").$type<ReglaGratisSnapshot>(),
    /**
     * A dónde va el envío, en datos separados (migración 0054, change `envios-multiproveedor`): así los pide un
     * transportista. `entregaCp` = 4 dígitos. NULL = retiro, dato no cargado o pedido anterior.
     */
    entregaCp: text("entrega_cp"),
    /** Nombre canónico de la provincia (`PROVINCIAS_AR`). */
    entregaProvincia: text("entrega_provincia"),
    entregaPiso: text("entrega_piso"),
    entregaDepto: text("entrega_depto"),
    /**
     * Pedido hecho como invitado, sin cuenta (migración 0045, change `compra-como-invitado`). El
     * invitado se autoriza con un token firmado (`lib/pedido-token.ts`), no con una sesión. Un pedido
     * de invitado tiene `clerk_user_id` y `cliente_codigo` NULL; al crear la cuenta con el mismo email
     * verificado se reclama poniendo `clerk_user_id` (la fila conserva `compra_invitado = true` y sale
     * del índice parcial `orders_invitado_email_idx`). false = pedido con cuenta o anterior.
     */
    compraInvitado: boolean("compra_invitado").notNull().default(false),
    /**
     * Cuándo salió el aviso único «Su pedido está pendiente de pago» a un invitado con pago en línea
     * que no lo completó (cron `pagos-reconciliar`, a los 30 minutos). null = todavía no salió.
     */
    avisoPagoPendienteEn: timestamp("aviso_pago_pendiente_en", { withTimezone: true }),
    /**
     * Cuándo salieron los avisos "Recibimos su pedido" (comprador) y "Nuevo pedido" (local) de un
     * pedido sin cobro en línea. Con transferencia no salen al crearlo: salen al irse de la pantalla
     * de transferencia, al informar el comprobante o, como respaldo, desde el cron a los 15 minutos
     * (`avisarPedidoSiFalta`), con el medio que tenga el pedido en ese momento. null = todavía no.
     * Con cobro en línea no se usa: los avisos salen al aprobarse el pago.
     */
    avisosEnviadosEn: timestamp("avisos_enviados_en", { withTimezone: true }),
    /** Cuotas reales que informó el proveedor al confirmar el pago. */
    pagoCuotas: integer("pago_cuotas"),
    /** Total pagado real (con interés) según el proveedor. `total` no cambia. */
    pagoTotalPagado: numeric("pago_total_pagado", { precision: 14, scale: 2 }),
    /** Medio con el que se cobró (marca, tipo, últimos 4…), del intento que decide el estado. */
    pagoInfo: jsonb("pago_info").$type<PagoInfoOrden>(),
    /**
     * Foto del cupón de descuento con el que se cotizó el pedido (migración 0042; NULL = sin cupón).
     * El descuento ya está dentro de `order_items.precio_unitario`; esto es para mostrar la línea
     * del cupón y recotizar. El canje vive en `shop.cupon_canjes`.
     */
    cupon: jsonb("cupon").$type<CuponPedido | null>(),
    /**
     * Pago que un operador tiene que revisar, o null si está todo en orden:
     * - `cobro_duplicado`: más de un intento aprobado; hay que devolver el
     *   excedente.
     * - `pagado_cancelado`: se aprobó un pago de un pedido ya cancelado; hay que
     *   devolverlo o reactivar el pedido.
     * Lo recalcula `registrarCobro` en cada evento: al procesarse la devolución
     * en Mercado Pago, la marca se va sola. Lo lee el CRM.
     * - `sin_stock` (migración 0052, change `pedidos-abandonados`): se aprobó el pago de un pedido
     *   pendiente que ya no reservaba y el stock no alcanza. Queda mientras siga pagado; la limpia el
     *   CRM al confirmar el pedido.
     */
    pagoRevision: text("pago_revision"),
    /**
     * Cuándo se inició el último cobro en línea (migración 0052, change `pedidos-abandonados`): lo
     * toca `reservarIntento` al abrir un intento y `iniciarPagoPreferencia` al crear la preferencia de
     * Checkout Pro. null = nunca se inició (la gracia de pago se cuenta desde `created_at`).
     */
    pagoIniciadoEn: timestamp("pago_iniciado_en", { withTimezone: true }),
    /**
     * El pedido lo canceló el sistema (pago en línea sin completar en 24 h; migración 0052). Lo usa el
     * CRM para filtrar los «cancelados por el sistema». false = cancelado por comprador u operador, o
     * no cancelado.
     */
    cancelacionAutomatica: boolean("cancelacion_automatica").notNull().default(false),

    // --- Facturado en Alegra (migración 0011) ---
    /**
     * Cuándo un operador del CRM marcó el pedido como ya facturado en Alegra, y
     * quién. Independiente de `estado`: un pedido `en_camino` puede estar
     * facturado o no. Lo escribe el CRM ("Marcar como facturado"); el Shop sólo
     * lo lee a través de `shop.stock_reservado`: un pedido facturado deja de
     * reservar stock, porque desde ese momento la factura ya lo descontó en
     * Alegra. Mismo patrón de auditoría que `estadoActualizado*` (sin FK: el
     * operador vive en `public`).
     */
    facturadoEn: timestamp("facturado_en", { withTimezone: true }),
    facturadoPor: uuid("facturado_por"),
    facturadoPorNombre: text("facturado_por_nombre"),
    // --- Factura de Alegra vinculada (migración 0013) ---
    /**
     * La factura de Alegra que un operador del CRM vinculó al pedido ("Vincular
     * factura": la hizo por fuera y la busca por número). Al vincularla el CRM
     * también completa `facturado*` (libera la reserva); al desvincularla borra
     * las siete columnas juntas. Número, fecha y total son una copia de lo que
     * Alegra devolvió en ese momento, para mostrarla sin volver a consultarla.
     * Las escribe SÓLO el CRM; el Shop hoy no las lee.
     */
    facturaAlegraId: text("factura_alegra_id"),
    facturaNumero: text("factura_numero"),
    facturaFecha: date("factura_fecha", { mode: "string" }),
    facturaTotal: numeric("factura_total", { precision: 14, scale: 2 }),

    // --- Sucursal asignada (migración 0023, change `sucursales-igz-mdp`) ---
    /**
     * Slug de la sucursal (`public.sucursales.slug` del CRM) que atiende el pedido. Sin FK: es otro
     * esquema y `shop_app` no tiene REFERENCES sobre `public` (mismo criterio que `tenantId`).
     * NULL = pedido anterior a las sucursales, o creado con el flag `sucursales` apagado.
     */
    sucursal: text("sucursal"),
    /**
     * Snapshot de la regla que asignó la sucursal (`ReglaAplicada` de `lib/sucursales.ts`),
     * congelado al crear el pedido: cambiar las zonas después no lo altera.
     */
    sucursalRegla: jsonb("sucursal_regla").$type<ReglaAplicada>(),
    sucursalAsignadaEn: timestamp("sucursal_asignada_en", { withTimezone: true }),

    // --- Reserva por sucursal (migración 0024, change `sucursales-igz-mdp`, rebanada B) ---
    /**
     * El pedido se factura por una cuenta distinta de la que despacha: la reserva se mantiene en la
     * sucursal que despacha hasta entregar o cancelar (facturar no la libera).
     */
    facturaCruzada: boolean("factura_cruzada").notNull().default(false),
    /**
     * Hasta cuándo reserva un pendiente sin pago (snapshot de `crearPedido`). NULL = sin vencimiento
     * (`infinity` si la regla es "nunca"); los pendientes anteriores a la 0024 se rellenaron con
     * `created_at + 24 h`.
     */
    reservaVenceEn: timestamp("reserva_vence_en", { withTimezone: true }),
    /** Cuándo un operador marcó el pedido como contactado (lo escribe el CRM). */
    contactadoEn: timestamp("contactado_en", { withTimezone: true }),
    contactadoPor: uuid("contactado_por"),
    contactadoPorNombre: text("contactado_por_nombre"),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("orders_numero").on(t.numero),
    // Parcial: los pedidos sin clave (históricos, o cargados por un operador) no
    // deben chocar entre sí por tener todos NULL.
    uniqueIndex("orders_idempotency")
      .on(t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    // Misma lógica de índice parcial: hace idempotente al webhook sin que los
    // pedidos offline (todos con referencia NULL) choquen entre sí.
    uniqueIndex("orders_pago_referencia")
      .on(t.pagoReferencia)
      .where(sql`${t.pagoReferencia} is not null`),
    index("orders_cliente_fecha").on(t.clienteCodigo, t.createdAt),
    // "Mis pedidos" busca por quien compró, no por la cuenta corriente: si
    // alguien compra sin vincular y vincula después, sus pedidos siguen siendo
    // suyos.
    index("orders_clerk_fecha").on(t.clerkUserId, t.createdAt),
    index("orders_estado").on(t.estado),
    // Tope de pedidos pendientes por email y reclamo al crear la cuenta (change `compra-como-invitado`):
    // sólo las filas de invitado sin dueño, que son pocas. Reclamado un pedido, sale del índice.
    index("orders_invitado_email_idx")
      .on(t.tenantId, sql`lower(${t.clienteEmail})`, t.createdAt)
      .where(
        sql`${t.compraInvitado} and ${t.clerkUserId} is null and ${t.clienteCodigo} is null`,
      ),
    // El listado de pedidos del CRM: siempre por tenant, del más nuevo al más viejo.
    index("orders_tenant_fecha").on(t.tenantId, t.createdAt),
    // Los pedidos que pueden estar reservando stock (ver `stockReservado`): la
    // vista los filtra con este mismo predicado, así que Postgres recorre sólo
    // los vivos y no el histórico entero.
    index("orders_reserva_activa")
      .on(t.tenantId, t.createdAt)
      .where(
        sql`${t.facturadoEn} is null and ${t.estado} in ('pendiente','confirmado','preparacion','en_camino')`,
      ),
    // Los 6 valores de `OrderEstado` (src/data/orders.ts). En la base y no solo
    // en el tipo porque ahora escriben dos apps sobre la misma tabla.
    check(
      "orders_estado_check",
      sql`${t.estado} in ('pendiente','confirmado','preparacion','en_camino','entregado','cancelado')`,
    ),
    check(
      "orders_pago_revision_check",
      sql`${t.pagoRevision} is null or ${t.pagoRevision} in ('cobro_duplicado','pagado_cancelado','cuotas_distintas','monto_distinto','forma_distinta','sin_stock')`,
    ),
    check(
      "orders_forma_cobro_check",
      sql`${t.formaCobro} is null or ${t.formaCobro} in ('credito','credito_1pago','debito','cuenta_mp')`,
    ),
    check(
      "orders_envio_gratis_regla_check",
      sql`${t.envioGratisRegla} is null or jsonb_typeof(${t.envioGratisRegla}) = 'object'`,
    ),
    check(
      "orders_sitio_origen_check",
      sql`${t.sitioOrigen} is null or ${t.sitioOrigen} ~ '^https?://[^/[:space:]]+$'`,
    ),
    check("orders_cliente_cuenta_check", sql`${t.clienteCuenta} ~ '^[a-z0-9][a-z0-9-]{0,39}$'`),
    check(
      "orders_envio_confirmado_check",
      sql`${t.envioEntregaConfirmada} is null or ${t.envioConfirmadoEn} is not null`,
    ),
    // Cancelado ⇒ motivo. Vale para el CRM y para el Shop por igual.
    check(
      "orders_cancelacion_motivo_check",
      sql`${t.estado} <> 'cancelado' or ${t.cancelacionMotivo} is not null`,
    ),
    // Factura vinculada ⇒ facturado (0013). Vincular y desvincular escriben las
    // columnas juntas en un mismo UPDATE; esto es la última red.
    check(
      "orders_factura_facturado_check",
      sql`${t.facturaAlegraId} is null or ${t.facturadoEn} is not null`,
    ),
  ],
);

/**
 * Historial de eventos de un pedido (migración `0020`, change `admin-pedidos-datos`).
 *
 * Hasta acá el detalle del pedido sólo conocía el ÚLTIMO cambio de estado
 * (`orders.estado_actualizado_*`), el último pago manual y la factura vinculada actual: no
 * había forma de reconstruir la secuencia completa. Esta tabla agrega esa fila por cada evento,
 * sin tocar las columnas "resumen" de `orders` (siguen existiendo, las sigue escribiendo el CRM
 * igual que antes; esta tabla es ADEMÁS, no en vez de).
 *
 * El evento "creado" NO se guarda acá: se deriva de `orders.created_at` al leer el historial, así
 * un pedido recién insertado por el Shop ya tiene su primer evento sin que el Shop tenga que
 * conocer esta tabla ni escribirle nada (evita un contrato nuevo entre las dos apps).
 *
 * `detalle` es informativo por tipo, sin forma fija en la base (motivo del `jsonb` suelto en vez
 * de columnas): `{desde,hacia}` para 'estado', `{motivo}` para 'cancelado', `{numero}` para
 * 'factura_vinculada' / 'factura_desvinculada' / 'factura_emitida', `{estado}` para 'pago'.
 *
 * `actorId`/`actorNombre` son el mismo patrón "congelado, sin FK" que `orders.estado_actualizado_*`:
 * quedan en null cuando el evento no tiene un operador humano detrás (p. ej. un pago online que
 * mueve el webhook del proveedor).
 *
 * Sólo el CRM la escribe hoy (dentro de la misma transacción que el UPDATE de `orders`); el Shop
 * no la lee ni la escribe, así que no hace falta GRANT a `shop_app`.
 */
export const orderEventos = shop.table(
  "order_eventos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    /**
     * 'estado' | 'pago' | 'factura_vinculada' | 'factura_desvinculada' | 'factura_emitida' |
     * 'cancelado' | 'remito_emitido' | 'remito_vinculado' | 'remito_desvinculado' (los tres
     * últimos, migración `0021`, change `admin-emitir-factura-pedido` rebanada D).
     */
    tipo: text("tipo").notNull(),
    detalle: jsonb("detalle").$type<Record<string, unknown>>().notNull().default({}),
    /** `admin_users.id` congelado como texto; null si el evento no lo hizo un operador. */
    actorId: text("actor_id"),
    actorNombre: text("actor_nombre"),
    creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("order_eventos_tenant_order_fecha").on(t.tenantId, t.orderId, t.creadoEn.desc()),
    check(
      "order_eventos_tipo_check",
      sql`${t.tipo} in ('estado','pago','factura_vinculada','factura_desvinculada','factura_emitida','cancelado','remito_emitido','remito_vinculado','remito_desvinculado')`,
    ),
  ],
);

export type OrderEventoRow = typeof orderEventos.$inferSelect;

/**
 * El envío de un pedido cargado en el transportista (migración 0054, change `envios-multiproveedor`). Lo escribe
 * sólo el Shop (`lib/envios/despacho.ts`), a pedido del CRM; el CRM lo lee.
 *
 * - La fila se reserva ANTES de llamar al transportista: `envios_vivo_uq` deja a lo sumo un envío vivo por
 *   pedido, así una carga doble choca en la base y no en el transportista.
 * - `estado`: `cargando` | `cargado` | `sin_confirmar` (no contestó: pudo haber entrado) | `error` (lo rechazó: no
 *   se creó nada) | `reemplazado` (se volvió a cargar con otra referencia).
 * - `datos` = lo que se mandó, para repetirlo idéntico ante `sin_confirmar`. Dato personal, igual que el pedido.
 */
export const envios = shop.table(
  "envios",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    intento: integer("intento").notNull(),
    proveedor: text("proveedor").notNull(),
    /** Sucursal cuya cuenta del transportista lo cargó. */
    cuenta: text("cuenta").notNull(),
    /** Id externo que se le manda: el número de pedido y, si se vuelve a cargar, `-2`, `-3`… */
    referencia: text("referencia").notNull(),
    estado: text("estado").notNull().default("cargando"),
    datos: jsonb("datos").$type<DatosDespacho>().notNull(),
    tracking: text("tracking"),
    /** Eventos tal como los informa el transportista, sin traducir. */
    eventos: jsonb("eventos").$type<EventoEnvio[]>().notNull().default([]),
    error: text("error"),
    /** Operador del CRM que lo cargó, congelado como texto. */
    cargadoPor: text("cargado_por"),
    cargadoEn: timestamp("cargado_en", { withTimezone: true }),
    /** Última consulta de seguimiento (cron `envios-seguimiento`). */
    consultadoEn: timestamp("consultado_en", { withTimezone: true }),
    /** Cuándo salió el mail con el número de seguimiento; null = todavía no. */
    avisadoEn: timestamp("avisado_en", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("envios_vivo_uq").on(t.orderId).where(sql`${t.estado} <> 'reemplazado'`),
    uniqueIndex("envios_referencia_uq").on(t.proveedor, t.cuenta, t.referencia),
    index("envios_seguimiento_idx")
      .on(t.tenantId, t.consultadoEn)
      .where(sql`${t.estado} = 'cargado' and ${t.tracking} is not null`),
    check("envios_estado_check", sql`${t.estado} in ('cargando','cargado','sin_confirmar','error','reemplazado')`),
    check("envios_intento_check", sql`${t.intento} >= 1`),
  ],
);

/**
 * Pagos registrados a mano por el CRM en un pedido offline (migración `0030`, change
 * `pago-transferencia-comprobante`, rebanada D): monto, fecha, referencia y, si hay, el
 * comprobante (`payment_receipts.id`, SIN FK: es del esquema `public`, dueño el CRM).
 *
 * Anular un pago es BAJA LÓGICA (`anulado_en`): la fila queda para auditoría. A lo sumo hay un
 * pago activo por pedido en la práctica (el `UPDATE ... pago_estado = 'pendiente'` del CRM impide
 * registrar otro mientras el pedido figura pagado), pero la tabla no lo impone con un índice
 * único: queda abierta a pagos parciales.
 *
 * Sólo el CRM la escribe y la lee (rol dueño, igual que `order_eventos`): el Shop no la usa,
 * así que no hace falta GRANT a `shop_app`.
 */
export const orderPayments = shop.table(
  "order_payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
    paidOn: date("paid_on", { mode: "string" }).notNull(),
    referencia: text("referencia"),
    /** `public.payment_receipts.id`; sin FK entre esquemas. NULL = pago sin comprobante. */
    receiptId: uuid("receipt_id"),
    registradoPor: uuid("registrado_por"),
    registradoPorNombre: text("registrado_por_nombre"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    anuladoEn: timestamp("anulado_en", { withTimezone: true }),
    anuladoPor: uuid("anulado_por"),
    anuladoPorNombre: text("anulado_por_nombre"),
  },
  (t) => [
    index("order_payments_tenant_order").on(t.tenantId, t.orderId),
    check("order_payments_amount_check", sql`${t.amount} > 0`),
    check(
      "order_payments_referencia_check",
      sql`${t.referencia} is null or char_length(${t.referencia}) <= 100`,
    ),
  ],
);

export type OrderPaymentRow = typeof orderPayments.$inferSelect;

/**
 * Remito único por pedido (migración `0021`, change `admin-emitir-factura-pedido` rebanada D).
 *
 * DECISIÓN DE LA USUARIA: un remito único e íntegro por pedido, sin entregas parciales por
 * línea — por eso NO hay una tabla de líneas de remito (a diferencia de `order_items`): el
 * papel dice "salió todo el pedido", nunca una cantidad parcial.
 *
 * Confirmado contra la ayuda de Alegra Argentina (2026-09-27): la remisión/remito "no genera
 * movimientos de inventario... es simplemente un documento informativo" — sólo la factura
 * descuenta stock en Alegra. Por eso emitir un remito acá es seguro (no hay riesgo de
 * descontar inventario dos veces entre remito y factura, que son documentos independientes sin
 * campo nativo que los asocie: ver el comentario de `createRemission` en `lib/alegra.ts`).
 *
 * TABLA APARTE y no columnas en `orders` (a diferencia de `factura_*`): así el error de
 * unicidad de Postgres (`orders_remitos_order_id_key`) alcanza para bloquear un segundo remito
 * sin necesitar el mecanismo de reserva atómica con sentinel que sí hace falta para "Emitir
 * factura" (rebanada C) — ahí la reserva evita descontar stock dos veces si dos POST llegan casi
 * juntos; acá, al no haber ningún efecto de stock/dinero en juego (documento puramente
 * informativo), el peor caso de una carrera es sólo un remito huérfano en Alegra sin vincular
 * localmente, aceptable y de mucha menor severidad.
 *
 * `tenant_id` va DUPLICADO acá (no sólo alcanzable via join a `orders`) siguiendo el mismo
 * patrón que `order_eventos`: toda consulta de este archivo filtra por tenant sin depender de
 * un join.
 */
export const orderRemitos = shop.table(
  "order_remitos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    remitoAlegraId: text("remito_alegra_id").notNull(),
    remitoNumero: text("remito_numero"),
    remitoFecha: date("remito_fecha", { mode: "string" }),
    remitidoEn: timestamp("remitido_en", { withTimezone: true }).notNull().defaultNow(),
    /** `admin_users.id` congelado como texto, sin FK (mismo patrón que `order_eventos.actor_id`). */
    remitidoPor: text("remitido_por"),
    remitidoPorNombre: text("remitido_por_nombre"),
  },
  (t) => [
    // Remito único por pedido: la restricción vive en el esquema, no sólo en código (ver el
    // comentario de la tabla). `registrarRemito`/`vincularRemito` atrapan el error 23505 de
    // Postgres y lo traducen a un conflicto de negocio propio.
    uniqueIndex("order_remitos_order_id").on(t.orderId),
    index("order_remitos_tenant_order").on(t.tenantId, t.orderId),
  ],
);

export type OrderRemitoRow = typeof orderRemitos.$inferSelect;

/**
 * Líneas del pedido. Snapshot puro: no hay FK viva al catálogo a
 * propósito — se guarda el `alegraItemId` como referencia informativa, pero el
 * nombre y el precio que se muestran salen de acá, no de un join.
 */
export const orderItems = shop.table(
  "order_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    /** Id del ítem en Alegra. Referencia, no FK: el ítem puede desaparecer. */
    alegraItemId: text("alegra_item_id").notNull(),
    code: text("code"),
    name: text("name").notNull(),
    brand: text("brand"),
    qty: numeric("qty", { precision: 14, scale: 3 }).notNull(),
    /** Precio unitario SIN IVA, ya resuelto contra la lista del cliente. */
    precioUnitario: numeric("precio_unitario", { precision: 14, scale: 2 }).notNull(),
    /** Alícuota aplicada (21.00, 10.50, 0.00…). Sale del `tax` del ítem. */
    ivaPorcentaje: numeric("iva_porcentaje", { precision: 5, scale: 2 }).notNull(),
    subtotal: numeric("subtotal", { precision: 14, scale: 2 }).notNull(),
    iva: numeric("iva", { precision: 14, scale: 2 }).notNull(),
    total: numeric("total", { precision: 14, scale: 2 }).notNull(),
    /**
     * Slug de la sucursal de la que se TRAE esta línea cuando no sale de la que despacha el pedido
     * (línea "a traer"; migración 0024). Sin FK. NULL = sale de `orders.sucursal`.
     */
    aTraerDe: text("a_traer_de"),
    /**
     * Snapshot de la modalidad de venta sin stock con la que se vendió la línea (migración 0039).
     * NULL = línea normal.
     */
    ventaSinStock: jsonb("venta_sin_stock").$type<SnapshotVentaSinStock | null>(),
    /**
     * Campaña de precios con la que se cotizó la línea (migración 0040 del Shop; id de
     * `public.campanias`, CRM 0095; sin FK: es otro esquema y la campaña puede borrarse). NULL = precio normal. Con
     * `campania_regla_id` se cuentan las unidades vendidas de una regla con límite.
     */
    campaniaId: uuid("campania_id"),
    campaniaReglaId: uuid("campania_regla_id"),
    /** Unitario NORMAL sin IVA (el que se tachó) cuando la línea va con campaña; NULL sin campaña. */
    precioNormal: numeric("precio_normal", { precision: 14, scale: 2 }),
    /** Unitario sin IVA ANTES del cupón (migración 0042) en las líneas que alcanzó; NULL = sin cupón. */
    precioSinCupon: numeric("precio_sin_cupon", { precision: 14, scale: 2 }),
  },
  (t) => [index("order_items_order").on(t.orderId)],
);

/**
 * Unidades reservadas por ítem (vista `shop.stock_reservado`, migración 0012; recreada por la 0028).
 *
 * Suma de `qty` de las líneas de los pedidos del Shop que todavía apartan
 * stock: no facturados y en `confirmado`, `preparacion` o `en_camino`, o
 * `pendiente` mientras `coalesce(reserva_vence_en, created_at + 24 h) > now()` (los
 * `reserva_dias` de las reglas de venta; 24 h = `VENTANA_PAGO_MS` con Mercado Pago o sin dato) o
 * ya pagado online. Cancelar, entregar, marcar facturado o
 * dejar vencer un pendiente libera la reserva sin escribir nada: se calcula al
 * leer. El disponible que ve y valida el Shop es `stock − qty` (ver
 * `src/lib/stock-disponible.ts`); el espejo del stock nunca se toca.
 *
 * `.existing()`: la vista la crea la migración 0012 a mano (drizzle-kit no la
 * genera ni la compara).
 */
export const stockReservado = shop
  .view("stock_reservado", {
    tenantId: text("tenant_id").notNull(),
    alegraItemId: text("alegra_item_id").notNull(),
    qty: numeric("qty").notNull(),
  })
  .existing();

/**
 * Unidades reservadas por (tenant, sucursal, ítem) (vista `shop.stock_reservado_sucursal`,
 * migración 0024). Vive AL LADO de `stockReservado`, que no cambia. Ver el header de la migración
 * para las reglas. `.existing()`: la vista la crea la migración a mano.
 */
export const stockReservadoSucursal = shop
  .view("stock_reservado_sucursal", {
    tenantId: text("tenant_id").notNull(),
    sucursal: text("sucursal").notNull(),
    alegraItemId: text("alegra_item_id").notNull(),
    qty: numeric("qty").notNull(),
  })
  .existing();

/**
 * Un intento de cobro por fila. Un pedido puede tener varios: el comprador
 * reintenta con otra tarjeta, abandona un 3DS, etc.
 *
 * Existe porque `orders.pago_referencia` guarda UNA sola referencia y cada
 * intento la pisaba: si el primer pago quedaba pendiente y se aprobaba después
 * del segundo intento, el webhook ya no lo reconocía y la plata cobrada no
 * llegaba al pedido. Las columnas `pago_*` de `orders` siguen existiendo como
 * RESUMEN (las lee el CRM); la verdad de cada intento vive acá.
 *
 * `referencia` es null mientras el intento está reservado y todavía no volvió
 * la respuesta del proveedor.
 */
export const pagoIntentos = shop.table(
  "pago_intentos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    proveedor: text("proveedor").notNull(),
    /** Id del pago en el proveedor. null = reservado, sin respuesta todavía. */
    referencia: text("referencia"),
    /** 'pendiente' | 'pagado' | 'fallido', igual que `orders.pago_estado`. */
    estado: text("estado").notNull().default("pendiente"),
    detalle: text("detalle"),
    medio: text("medio"),
    cuotas: integer("cuotas"),
    totalPagado: numeric("total_pagado", { precision: 14, scale: 2 }),
    /** Medio con el que se cobró, según el proveedor (ver `InfoPago`). */
    info: jsonb("info").$type<InfoPago>(),
    /**
     * Intención del cobro, escrita al reservar el intento (ver `IntencionCobro`): cuotas que se pidieron
     * al procesador, monto que se le mandó y si son cuotas con interés del procesador. La reconciliación
     * la usa para no marcar como discrepancia un cobro con interés que el comprador eligió. NULL = intento
     * anterior a la migración 0034 o recuperado por el webhook sin reserva: rigen las reglas de antes.
     */
    cuotasSolicitadas: integer("cuotas_solicitadas"),
    totalEsperado: numeric("total_esperado", { precision: 14, scale: 2 }),
    conInteres: boolean("con_interes"),
    /**
     * Cuenta de cobro (slug de la sucursal) con la que se cobró este intento, y la que le correspondía
     * al pedido (`cuentaDeCobro`). Distintas = cobro con otra cuenta (la prevista no estaba configurada o
     * el procesador rechazó sus credenciales). La reconciliación, la cancelación y la consulta usan
     * `cuenta`. NULL en ambas = intento anterior a la migración 0035: se deriva del pedido.
     */
    cuenta: text("cuenta"),
    cuentaPrevista: text("cuenta_prevista"),
    /**
     * Diagnóstico del último fallo del proveedor en este intento (migración 0041): texto SANEADO por lista
     * blanca (`lib/pagos/detalle-proveedor.ts`), <= 500 caracteres, sin PII ni credenciales; y el HTTP del
     * proveedor (NULL = sin respuesta/otro). Es independiente de `estado` y `detalle`: sobrevive a
     * `descartarReserva` ('reserva_abandonada'). NULL = sin error registrado (incluye todo intento anterior).
     */
    errorProveedor: text("error_proveedor"),
    errorStatus: integer("error_status"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Idempotencia del webhook: el mismo pago nunca genera dos filas.
    uniqueIndex("pago_intentos_referencia")
      .on(t.proveedor, t.referencia)
      .where(sql`${t.referencia} is not null`),
    // "Un solo intento abierto por pedido" NO va como índice único: el webhook
    // puede recuperar un intento viejo que sigue pendiente, y ese insert
    // chocaría. La exclusión la da `reservarIntento`, que bloquea la fila del
    // pedido antes de mirar los intentos abiertos.
    index("pago_intentos_order").on(t.orderId),
    index("pago_intentos_tenant_estado").on(t.tenantId, t.estado),
    check(
      "pago_intentos_estado_check",
      sql`${t.estado} in ('pendiente','pagado','fallido')`,
    ),
    // Red de seguridad del saneo (`sanearDetalleProveedor` ya trunca a 500).
    check("pago_intentos_error_proveedor_largo_check", sql`char_length(${t.errorProveedor}) <= 500`),
  ],
);

/**
 * Última copia BUENA de los planes de cuotas de un proveedor para un medio
 * (tasas reales, CFT, TEA). Se reemplaza sólo si la respuesta es válida: un
 * fallo deja `planes` y `fetchedAt` como estaban y anota `lastError`.
 */
export const paymentPlanSnapshots = shop.table(
  "payment_plan_snapshots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    proveedor: text("proveedor").notNull(), // 'mercadopago'
    medio: text("medio").notNull(), // 'visa' | 'master'
    planes: jsonb("planes").$type<PlanDeCuotas[]>().notNull().default([]),
    /** null = nunca hubo una copia buena. */
    fetchedAt: timestamp("fetched_at", { withTimezone: true }),
    /** Lock optimista: evita dos sync simultáneas (cron + lazy). */
    lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
    lastError: text("last_error"),
  },
  (t) => [uniqueIndex("pps_proveedor_medio").on(t.proveedor, t.medio)],
);

/**
 * Caché de la configuración de cuotas del CRM (contrato v2) por tenant. Un
 * payload válido sin proveedores se guarda igual: vacío válido no es un fallo.
 */
export const paymentConfigCache = shop.table("payment_config_cache", {
  tenant: text("tenant").primaryKey(), // SHOP_TENANT_ID
  payload: jsonb("payload"),
  version: text("version"),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }),
  lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
  lastError: text("last_error"),
});

/** Contenido administrable de la home. Una fila por sección y por tienda; la
 *  escriben las server actions de src/lib/home-acciones.ts (usuario admin) y la
 *  home la mergea con defaults en código. navBadge apagado = jsonb 'null'.
 *
 *  `tenant_id` (migraciones 0037 y 0038, change `shop-para-avantec`): la base
 *  es compartida y toda lectura/escritura filtra por `shopTenantId()`. La PK es
 *  (tenant_id, key) y `tenant_id` no tiene default: toda escritura lo indica. */
export const homeContent = shop.table(
  "home_content",
  {
    key: text("key").notNull(),
    tenantId: text("tenant_id").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ name: "home_content_pkey", columns: [t.tenantId, t.key] })],
);

/**
 * Favoritos de Mi cuenta: qué productos guardó cada usuario de Clerk.
 *
 * - `tenant_id` obligatorio y sin default, por la misma razón que en `orders`:
 *   la base es compartida y toda lectura/escritura filtra por el tenant del
 *   entorno (`shopTenantId()`, ver src/lib/favoritos.ts).
 * - El ancla es `clerk_user_id`, como en `billing_profiles`: un visitante con la
 *   cookie del CRM y sin Clerk no tiene dónde guardar favoritos.
 * - Sin FK al catálogo (vive en el CRM, `catalog_products_shop`): un ítem puede
 *   desaparecer; el favorito queda y la lista simplemente lo omite.
 * - El unique por (tenant, usuario, ítem) hace idempotente el alta
 *   (`on conflict do nothing`); el índice por fecha sirve al "más nuevo primero".
 */
export const favorites = shop.table(
  "favorites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull(),
    clerkUserId: text("clerk_user_id").notNull(),
    /** Id del ítem en Alegra (el mismo que usa `/producto/[id]`). */
    alegraItemId: text("alegra_item_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("fav_tenant_usuario_item").on(t.tenantId, t.clerkUserId, t.alegraItemId),
    index("fav_tenant_usuario_fecha").on(t.tenantId, t.clerkUserId, t.createdAt),
  ],
);

/**
 * Direcciones de envío guardadas en Mi cuenta (migración `0003`).
 *
 * Por usuario de Clerk y tenant, como `favorites`: toda consulta filtra por los
 * dos (`src/lib/direcciones-envio-db.ts`). Hasta 10 por usuario (lo controla el
 * código) y exactamente UNA predeterminada: el índice único PARCIAL lo
 * garantiza en la base, así que marcar otra obliga a desmarcar primero (en la
 * misma transacción). `provincia` y `cp` quedan nullable en la base aunque la
 * API los exige: la regla vive en `src/lib/direcciones-envio.ts`.
 * Cualquier localidad del país es válida; la zona de envío la decide
 * `src/lib/envio.ts` al usarla, no al guardarla.
 */
export const direccionesEnvio = shop.table(
  "direcciones_envio",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull(),
    clerkUserId: text("clerk_user_id").notNull(),
    /** Nombre corto opcional ("Casa", "Obra"). */
    etiqueta: text("etiqueta"),
    calle: text("calle").notNull(),
    ciudad: text("ciudad").notNull(),
    provincia: text("provincia"),
    cp: text("cp"),
    /** Indicaciones para quien entrega. */
    referencias: text("referencias"),
    predeterminada: boolean("predeterminada").notNull().default(false),
    /**
     * Ubicación verificada de la dirección (migración 0046, change `envio-por-zona-con-tarifa`):
     * sólo se escribe a partir de un `geoToken` firmado por el servidor (`lib/geo-token.ts`), nunca de
     * coordenadas crudas. Ambas o ninguna. Dato personal: nunca en logs, URLs ni analytics.
     */
    lat: numeric("lat", { precision: 9, scale: 6 }),
    lon: numeric("lon", { precision: 9, scale: 6 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "dir_envio_lat_lon_check",
      sql`(${t.lat} is null and ${t.lon} is null) or (${t.lat} is not null and ${t.lon} is not null and ${t.lat} between -56 and -21 and ${t.lon} between -74 and -53)`,
    ),
    index("dir_envio_tenant_usuario").on(t.tenantId, t.clerkUserId),
    uniqueIndex("dir_envio_una_predeterminada")
      .on(t.tenantId, t.clerkUserId)
      .where(sql`${t.predeterminada}`),
  ],
);

/**
 * Carrito del usuario de Clerk (migración `0008`), para que lo siga entre
 * dispositivos.
 *
 * - UNA fila por (tenant, usuario): el unique la garantiza y hace posible el
 *   `on conflict do nothing` del primer guardado y del merge.
 * - `items` guarda sólo `{ id, qty }` (id de Alegra y cantidad) en el orden del
 *   carrito: nombre, marca y precio envejecen, se toman del espejo al leer
 *   (`src/lib/carrito-db.ts`). Sin FK al catálogo, como `favorites`.
 * - `version` es monotónica: cada escritura la sube en 1 y el PUT sólo aplica
 *   si el cliente trae la vigente (concurrencia optimista entre dispositivos).
 *   Crear un pedido VACÍA la fila (items `[]`, version + 1) en vez de borrarla,
 *   para que un dispositivo con una versión vieja reciba conflicto.
 * - Un visitante con la cookie del CRM sin Clerk no tiene carrito en la base.
 */
export const carts = shop.table(
  "carts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull(),
    clerkUserId: text("clerk_user_id").notNull(),
    items: jsonb("items").$type<{ id: string; qty: number }[]>().notNull().default([]),
    version: integer("version").notNull().default(0),
    /** Código de cupón guardado (migración 0042), tal como se ingresó; NULL = sin cupón. */
    cupon: text("cupon"),
    /**
     * Desde cuándo el carrito tiene ítems (migración 0041): se fija al pasar de vacío a con ítems, se
     * conserva al editar y vuelve a NULL al vaciarse. Lo mantiene `carrito-db.ts` en SQL. Lo lee el CRM
     * (carritos abandonados). NULL con ítems = fila anterior a la migración sin backfill.
     */
    conItemsDesde: timestamp("con_items_desde", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("cart_tenant_usuario").on(t.tenantId, t.clerkUserId),
    check("carts_version_check", sql`${t.version} >= 0`),
  ],
);

/**
 * Canjes de cupones (migración 0042): una fila por pedido con cupón. SIN columna de estado: vivo,
 * usado o liberado se calcula desde el pedido con el mismo criterio que la reserva de stock
 * (`pedidoVivoSql` / `pedidoCompradoSql`, `src/lib/pedido-vivo.ts`). `codigo_id` y `promocion_id`
 * son ids de `public.cupon_codigos` / `public.cupon_promociones` (CRM 0097), sin FK: otro esquema.
 * `descuento_total` con IVA, para reportes.
 */
export const cuponCanjes = shop.table(
  "cupon_canjes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull(),
    codigoId: uuid("codigo_id").notNull(),
    promocionId: uuid("promocion_id").notNull(),
    orderId: uuid("order_id")
      .notNull()
      .unique("cupon_canjes_order_id_unique")
      .references(() => orders.id, { onDelete: "cascade" }),
    clerkUserId: text("clerk_user_id"),
    email: text("email"),
    descuentoTotal: numeric("descuento_total", { precision: 14, scale: 2 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("cupon_canjes_tenant_codigo").on(t.tenantId, t.codigoId),
    index("cupon_canjes_tenant_promocion").on(t.tenantId, t.promocionId),
  ],
);

/**
 * Solicitudes del Botón de arrepentimiento (`/arrepentimiento`, migración
 * `0016`). Res. 424/2020: el consumidor revoca la compra desde el sitio y
 * recibe un código en pantalla (ARR-000001, del `numero`).
 *
 * - Datos personales MÍNIMOS: los que tipea la persona. Sin IP ni user agent
 *   (el anti-spam por IP vive en memoria, `src/lib/rate-limit.ts`).
 * - El email se guarda ya normalizado (trim + minúsculas, lo hace la app): el
 *   tope por email del índice `sa_tenant_email_fecha` compara igualdad simple.
 * - `email_*`: resultado de los avisos (cliente y comercio). Un mail que no sale
 *   no invalida la solicitud: la fila se guarda antes de enviar.
 * - Los topes de largo están también en la base (`sa_largos`): el form es
 *   público, sin sesión.
 */
export const solicitudesArrepentimiento = shop.table(
  "solicitudes_arrepentimiento",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Correlativo del código visible (ARR-000001). Identity, como `orders.numero`. */
    numero: integer("numero").generatedAlwaysAsIdentity().notNull(),
    /**
     * Tenant de la tienda (slug de `public.tenants.id`). Obligatorio y sin
     * default, por lo mismo que `orders.tenant_id`: un default lo asignaría en
     * silencio al tenant equivocado.
     */
    tenantId: text("tenant_id").notNull(),
    nombre: text("nombre").notNull(),
    email: text("email").notNull(),
    telefono: text("telefono").notNull(),
    /** Texto libre: la persona puede no tener el número a mano. */
    pedidoNumero: text("pedido_numero"),
    motivo: text("motivo"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    emailClienteEnviadoEn: timestamp("email_cliente_enviado_en", { withTimezone: true }),
    emailComercioEnviadoEn: timestamp("email_comercio_enviado_en", { withTimezone: true }),
    emailError: text("email_error"),
  },
  (t) => [
    uniqueIndex("sa_numero").on(t.numero),
    index("sa_tenant_email_fecha").on(t.tenantId, t.email, t.createdAt),
    check(
      "sa_largos",
      sql`char_length(${t.nombre}) <= 120 and char_length(${t.email}) <= 254 and char_length(${t.telefono}) <= 40 and char_length(coalesce(${t.pedidoNumero}, '')) <= 40 and char_length(coalesce(${t.motivo}, '')) <= 1000`,
    ),
  ],
);

/**
 * Avisos de reingreso (change `aviso-reingreso`, migración `0043`): una persona deja su email en un
 * producto/variante agotado y el cron le manda UN mail cuando el disponible pasa a ser mayor que 0.
 *
 * - `alegra_id` es el de la variante elegida (la que lleva stock) o la representante; nunca el padre.
 * - `email` se guarda normalizado (trim + minúsculas). Un aviso está PENDIENTE mientras `avisado_at` y
 *   `unsubscribed_at` sean NULL; el único parcial `avisos_pendiente_uq` impide dos pendientes del mismo
 *   (tenant, producto, email). Tras avisar o dar de baja, la misma persona puede pedir de nuevo.
 * - `avisando_en` es el claim del cron (anti doble envío); `intentos` y `email_error` llevan los reintentos.
 * - `whatsapp` solo con `consentimiento_contacto` (CHECK `avisos_whatsapp_consentimiento`).
 * - `token_baja` aleatorio y único: baja sin sesión desde el mail. Sin IP ni user agent.
 * - `sitio_origen` (0055): tienda donde se pidió, normalizada como `orders.sitio_origen`. Cada tienda avisa
 *   sólo lo suyo; NULL = pedido anterior a 0055, lo avisa la tienda de la cuenta `principal`.
 * - `tenant_id` obligatorio y sin default, como en `orders`.
 */
export const avisosReingreso = shop.table(
  "avisos_reingreso",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull(),
    alegraId: text("alegra_id").notNull(),
    email: text("email").notNull(),
    whatsapp: text("whatsapp"),
    cantidad: integer("cantidad").notNull().default(1),
    quiereEncargar: boolean("quiere_encargar").notNull().default(false),
    consentimientoContacto: boolean("consentimiento_contacto").notNull().default(false),
    clerkUserId: text("clerk_user_id"),
    tokenBaja: text("token_baja").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    avisandoEn: timestamp("avisando_en", { withTimezone: true }),
    intentos: integer("intentos").notNull().default(0),
    avisadoAt: timestamp("avisado_at", { withTimezone: true }),
    unsubscribedAt: timestamp("unsubscribed_at", { withTimezone: true }),
    emailError: text("email_error"),
    sitioOrigen: text("sitio_origen"),
  },
  (t) => [
    uniqueIndex("avisos_token_baja_uq").on(t.tokenBaja),
    uniqueIndex("avisos_pendiente_uq")
      .on(t.tenantId, t.alegraId, sql`lower(${t.email})`)
      .where(sql`${t.avisadoAt} is null and ${t.unsubscribedAt} is null`),
    index("avisos_pendientes_idx")
      .on(t.tenantId, t.alegraId)
      .where(sql`${t.avisadoAt} is null and ${t.unsubscribedAt} is null`),
    index("avisos_email_pendientes_idx")
      .on(t.tenantId, sql`lower(${t.email})`)
      .where(sql`${t.avisadoAt} is null and ${t.unsubscribedAt} is null`),
    check("avisos_cantidad", sql`${t.cantidad} between 1 and 999`),
    check(
      "avisos_largos",
      sql`char_length(${t.email}) <= 254 and char_length(coalesce(${t.whatsapp}, '')) <= 40 and char_length(${t.alegraId}) <= 64`,
    ),
    check("avisos_whatsapp_consentimiento", sql`${t.whatsapp} is null or ${t.consentimientoContacto}`),
    check("avisos_sitio_origen", sql`${t.sitioOrigen} is null or ${t.sitioOrigen} ~ '^https?://[^/[:space:]]+$'`),
  ],
);

/**
 * Espejo de los usuarios de Clerk de la tienda (migración 0018).
 *
 * El CRM no tiene clave de Clerk: sabe quién se registró en la tienda leyendo
 * esta tabla. La alimentan el webhook `/api/webhooks/clerk` (user.created,
 * user.updated, user.deleted) y el backfill `npm run clientes:backfill`, los dos
 * a través de las funciones SQL `shop.clientes_upsert_clerk` y
 * `shop.clientes_eliminar_clerk` (definidas a mano en la 0018: drift que vive
 * sólo en SQL). Nunca se escribe con el query builder.
 *
 * - Una fila por (tenant, usuario de Clerk): el mismo usuario en dos tiendas
 *   son dos filas.
 * - `actualizado_en_clerk` es el `updated_at` del usuario en Clerk: un evento
 *   más viejo que lo guardado se ignora (los webhooks pueden llegar
 *   desordenados o repetidos).
 * - Baja (`user.deleted`): la fila queda con `eliminado_en` y SIN email ni
 *   nombre (CHECK `sc_eliminado_sin_datos`); nada la resucita después.
 */
export const clientes = shop.table(
  "clientes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Tenant del deploy (SHOP_TENANT_ID), nunca uno que venga en el payload. */
    tenantId: text("tenant_id").notNull(),
    clerkUserId: text("clerk_user_id").notNull(),
    /** Email principal tal cual en Clerk; null si no tiene (p. ej. sólo teléfono). */
    email: text("email"),
    /** El mismo email en minúsculas y sin espacios, para buscar. */
    emailNorm: text("email_norm"),
    nombre: text("nombre"),
    /**
     * Tienda donde se registró (0050): origen del despliegue (`NEXT_PUBLIC_SITE_URL`
     * normalizada, como `orders.sitio_origen`). Cada dominio tiene su instancia de Clerk, así
     * que el usuario es de un solo sitio. null = fila anterior a 0050 sin backfill.
     */
    sitioOrigen: text("sitio_origen"),
    creadoEnClerk: timestamp("creado_en_clerk", { withTimezone: true }),
    actualizadoEnClerk: timestamp("actualizado_en_clerk", { withTimezone: true }).notNull(),
    eliminadoEn: timestamp("eliminado_en", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("sc_tenant_usuario").on(t.tenantId, t.clerkUserId),
    index("sc_tenant_alta").on(t.tenantId, t.creadoEnClerk),
    check(
      "sc_largos",
      sql`char_length(coalesce(${t.email}, '')) <= 254 and char_length(coalesce(${t.nombre}, '')) <= 200`,
    ),
    check(
      "sc_eliminado_sin_datos",
      sql`${t.eliminadoEn} IS NULL OR (${t.email} IS NULL AND ${t.emailNorm} IS NULL AND ${t.nombre} IS NULL)`,
    ),
    check("sc_sitio_origen", sql`${t.sitioOrigen} is null or ${t.sitioOrigen} ~ '^https?://[^/[:space:]]+$'`),
  ],
);

/**
 * Caché de la búsqueda inteligente (flag `busqueda-ia`, migración `0025`): qué
 * se entendió de una consulta del buscador (categorías y atributos a aplicar o
 * sugerir, ver src/lib/busqueda-inteligente/). Evita volver a llamar a Jev por
 * la misma consulta y alimenta las "Búsquedas frecuentes" del buscador.
 *
 * - Clave `(tenant_id, consulta_norm, arbol_hash)`: la consulta normalizada
 *   (minúsculas, sin tildes, espacios colapsados, hasta 120 caracteres) y un
 *   hash de los ids y nombres del árbol de categorías activo. Si el tenant
 *   cambia su árbol, las interpretaciones viejas dejan de coincidir solas.
 * - Nunca se guardan consultas que parecen email o teléfono (se descartan
 *   antes de interpretar).
 * - `resultado` = `{ aplicar, sugerir }` tal como lo devuelve `interpretar`.
 * - Toda lectura y escritura va envuelta: si la tabla no existe o falla, la
 *   búsqueda sigue sin caché (src/lib/busqueda-inteligente/cache.ts).
 */
export const busquedaInterpretaciones = shop.table(
  "busqueda_interpretaciones",
  {
    tenantId: text("tenant_id").notNull(),
    consultaNorm: text("consulta_norm").notNull(),
    arbolHash: text("arbol_hash").notNull(),
    resultado: jsonb("resultado").$type<Record<string, unknown>>().notNull(),
    /** `deterministico` | `jev`. */
    fuente: text("fuente").notNull(),
    hits: integer("hits").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "bi_pk", columns: [t.tenantId, t.consultaNorm, t.arbolHash] }),
    // Búsquedas frecuentes: por tenant, las usadas en los últimos 30 días.
    index("bi_tenant_uso").on(t.tenantId, t.lastUsedAt),
    check("bi_largos", sql`char_length(${t.consultaNorm}) <= 120 and char_length(${t.arbolHash}) <= 64`),
  ],
);
