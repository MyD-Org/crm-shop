# Funcionalidades del sistema — Portal CRM

> Estado al día de la última actualización. Portal B2B de autogestión para clientes
> de cuenta corriente, con datos del ERP **Alegra** y chat de soporte con IA.

## Índice

1. [Stack y arquitectura](#stack-y-arquitectura)
2. [Multitenant](#multitenant)
3. [Autenticación (OTP)](#autenticación-otp)
4. [Portal del cliente](#portal-del-cliente)
5. [Comprobantes de pago](#comprobantes-de-pago)
6. [Notificaciones](#notificaciones)
7. [Chat de soporte con IA](#chat-de-soporte-con-ia)
8. [Integración con Alegra (ERP)](#integración-con-alegra-erp)
9. [Espejo de contactos de Alegra](#espejo-de-contactos-de-alegra)
10. [Stock casi en tiempo real (webhooks de Alegra)](#stock-casi-en-tiempo-real-webhooks-de-alegra)
11. [Cuenta que factura cada pedido (multicuenta)](#cuenta-que-factura-cada-pedido-multicuenta)
12. [Pedidos del Shop: vincular factura](#pedidos-del-shop-vincular-factura)
13. [Clientes de la tienda](#clientes-de-la-tienda)
14. [Horarios por sucursal](#horarios-por-sucursal)
15. [Base de datos](#base-de-datos)
16. [Feature flags](#feature-flags)
17. [Referencia de endpoints](#referencia-de-endpoints)
18. [Variables de entorno](#variables-de-entorno)
19. [Comandos](#comandos)

---

## Stack y arquitectura

- **Next.js 16** (App Router, server components, route handlers, middleware)
- **TypeScript** strict
- **Drizzle ORM** + driver `postgres` sobre **PostgreSQL** (local vía brew, Neon en prod)
- **iron-session** (sesiones por cookie)
- **Resend** (envío de emails)
- **Tailwind CSS**
- **Vercel Flags** (feature flags) y **Vercel Cron** (tareas programadas)

Flujo general: el navegador entra al portal → el middleware resuelve el tenant →
las páginas (server components) leen datos de Alegra y de la DB propia → el cliente
se autentica por OTP → opera sobre su cuenta corriente.

---

## Multitenant

Un mismo deploy sirve a múltiples clientes (tenants), cada uno con su config aislada
(Alegra, branding, WhatsApp, chat IA) y su propio dominio.

### El Host es la fuente de verdad

`x-tenant-id` es un valor **derivado** del host, no una entrada. El proxy lo calcula y lo
propaga haciendo `.set()` sobre un clon de los headers entrantes — **esa sobrescritura, y
solo esa, es lo que lo hace confiable downstream**. Un `.append()` en un refactor futuro
reabriría el bypass en silencio, porque `headers.get()` devuelve el primero de la lista.

- **`src/proxy.ts`** — resuelve el tenant y lo inyecta como header de **request** con
  `NextResponse.next({ request: { headers } })`. Corre en Edge: solo valida que el id
  exista (`isKnownTenantId`), sin tocar la DB. Usa `tenantOverride()`, no la env cruda.
- **`src/lib/tenants.ts`** — `resolveTenantIdFromHost()` mapea host → tenant (dominio
  propio vía `{PREFIX}_DOMAINS`, o primer label del host). Normaliza adentro, así que
  proxy y guard no pueden desincronizarse. `tenantOverride()` ignora `TENANT_OVERRIDE`
  cuando `VERCEL_ENV === "production"`.
- **`src/lib/tenant-context.ts`** — `resolveRequestTenantId()` para decisiones de
  **seguridad**: Host → header → override (no-prod) → `null`. Ante discrepancia gana el
  host. `null` significa fallar cerrado. `getTenantConfig()` es para **branding**, no
  para autorizar.

### Aislamiento del backoffice

Una cuenta pertenece a **un** tenant y sus credenciales no sirven en otro.

- **Login** (`/api/admin/auth/login`) — busca por `(email, tenant del host)`. Timing
  parejo con un hash dummy: sin él, la existencia de la cuenta se filtra por latencia.
  Rate limit por `${tenantId}:${email}`, no por email solo.
- **Guard** (`admin/(protected)/layout.tsx`) — verifica contra la DB, no contra la
  cookie: una membresía revocada moriría recién al expirar la sesión. Si el host no
  coincide con el tenant de la sesión, redirige a `/api/admin/auth/expire`, que destruye
  la cookie (el layout no puede: `cookies()` es read-only fuera de Server Actions y
  Route Handlers).
- **`assign`** — el `operatorId` explícito se valida por forma de UUID, tenant y cuenta
  activa. Mismo 404 en los tres casos, para no dar oráculo.

Contención adicional: la cookie `admin-session` es **host-only** (no setea `domain`), así
que un navegador nunca la manda al dominio de otro tenant.

### Dar de alta un tenant

1. Fila en la tabla `tenants` — `npm run db:seed-tenant -- --id <id> ...` (también siembra la fila
   fija `mercadopago` inactiva de Medios de pago del checkout; es idempotente, ver
   `src/db/medios-pago-semilla.ts`). Si el tenant se creó con un INSERT manual, sembrarla con
   `INSERT INTO medios_pago_shop (tenant_id, slug, nombre, activo, aplica_retiro, aplica_envio, cobro_online, orden) VALUES ('<id>', 'mercadopago', 'Mercado Pago', false, true, true, true, 0) ON CONFLICT (tenant_id, slug) DO NOTHING;`
2. Dominio agregado en Vercel.
3. `TENANT_IDS` con el id, y `{PREFIX}_DOMAINS` con los hosts **completos**
   (ej. `TEVRO_DOMAINS=www.plataforma.example,plataforma.example`).
4. **Redeploy** — las env vars se hornean en build.

Sin el paso 3 el host cae al fallback por primer label: `www.plataforma.example` resuelve a
`www` y responde `404 Tenant "www" not found`.

> **Pendiente**: nada impide hoy que `www`, `api`, `admin` o `app` se interpreten como
> ids de tenant vía ese fallback. Hay que blindarlo antes de dar de alta clientes como
> subdominios wildcard.

---

## Autenticación (OTP)

Login sin contraseña, por código de un solo uso (6 dígitos).

- **`POST /api/auth/send-code`** — recibe un identificador (ej. CUIT/email), genera un
  OTP de 6 dígitos válido **10 minutos** y lo guarda en una cookie de sesión OTP
  separada. *(Hoy el código se loguea por consola; falta cablear el envío real por email/SMS.)*
- **`POST /api/auth/verify-code`** — valida el código; si es correcto, busca el cliente
  en Alegra (contacto, por email/CUIT) y crea la sesión (`isLoggedIn`, `codigocliente`,
  `razonsocial`, `cuit`, `email`). El `codigocliente` es el id del contacto en Alegra.
- **`POST /api/auth/logout`** — destruye la sesión.

Dos cookies: `portal-session` (sesión principal) y `portal-otp` (verificación, TTL 10 min).
UI en **`LoginPage.tsx`** / ruta `/portal`.

---

## Portal del cliente

Ruta protegida `/portal/dashboard` (redirige a `/portal` si no hay sesión).

### Dashboard (`DashboardClient.tsx`)

- **Tarjetas resumen**: deuda total (con barra de uso de crédito), saldo vencido,
  saldo a vencer, con detalle de las principales facturas de cada grupo.
- **Tabs**: Facturas / Pagos / Presupuestos.
- **Facturas**: filtros por estado (todos/pendientes/vencidas/pagadas), búsqueda,
  filtro por fecha (emisión o vencimiento), ordenamiento por columnas, selección
  múltiple para descargar o consultar por WhatsApp. Soporta **pagos parciales**
  (muestra saldo restante).
- **Pagos**: recibos con sus facturas imputadas (un recibo puede cancelar varias
  facturas, total o parcialmente), búsqueda, filtro por fecha, ordenamiento.
- **Presupuestos**: estado (vigente/vencido/aceptado), búsqueda, filtro por fecha.
- **Navegación por URL**: acepta `?tab=&q=` para abrir una tab ya filtrada por
  comprobante (usado por las notificaciones).

### Condiciones comerciales (`/portal/condiciones`)

Vista de solo lectura con: condición de pago y crédito (barra de uso, roja >85%),
lista de precios y descuentos, vendedor asignado (con tel/mail), transporte y entregas.
Los datos viven en la **DB propia** (el ERP no las almacena).

### Header (`PortalHeader.tsx`)

Logo + subtítulo del tenant, chip "Tienda · Pronto" (deshabilitado), **campanita de
notificaciones** y menú de usuario (condiciones comerciales, salir).

---

## Comprobantes de pago

El cliente informa un pago desde **Pagos → "Informar pago"** (`InformarPagoModal.tsx`):
monto, fecha, medio (transferencia/cheque/efectivo/otro), notas y el archivo (PDF, JPG,
PNG o WebP, máx. **20 MB**; un HEIC de iPhone que se cuela por Mac/Files/AirDrop se
**convierte a JPEG en el server**, con resize a 2560 px y tope de 50 MP antes de
decodificar). El archivo sube **directo a un bucket R2** con URL prefirmada (PUT firmado
10 min, con Content-Type y tamaño firmados): los bytes nunca pasan por el servidor del
CRM. El `POST …/comprobantes/{id}/confirm` verifica leyendo desde R2 (magic bytes,
tamaño declarado, sha256 de los bytes publicados) y publica; metadatos y estado viven en
`payment_receipts`, el archivo queda en `receipts/{tenant}/AAAA-MM/…` del bucket. Las
imágenes (JPG/PNG/WebP/HEIC) se publican **sin EXIF/GPS** y con la orientación ya
aplicada; los PDF no se modifican.

**Estados** (máquina de estados con UPDATEs condicionales, sin read-then-write):
`uploading` (subiendo, invisible) → `processing` (verificando, invisible) → `pending`
(aviso en casilla, espera carga en el ERP) → `loaded` (cargado; se puede deshacer solo
mientras no tenga pago creado en Alegra).
`rejected` (invisible) guarda el motivo (tipo inválido, tamaño, mismatch) y no se
resucita. Límites anti-abuso: **20 informes por día** (filas no-`uploading` en 24 h) y
**10 inits por hora**; los `uploading` huérfanos (>24 h) se limpian al informar.

**Mail de aviso** al backoffice: sale a la casilla configurada en Configuración →
Comprobantes del tenant (`tenants.receipts_email`), con remitente de plataforma
(`RECEIPTS_EMAIL_FROM`) y asunto `[Comprobante de pago] …`. Hasta **10 MB** el archivo
va adjunto; más grande va con link al backoffice. El envío es best-effort: nunca cambia
el resultado del informe y se puede reenviar desde el admin (lease de 60 s, idempotency
key por intento).

**Backoffice** (`/admin/comprobantes`, rol admin+): tabs Pendientes/Cargados con
paginación, detalle, ver/descargar el archivo (redirect 302 a URL firmada de 5 min,
sin bytes en el body) y reenviar el aviso. El item del nav lo ve solo admin+.

**Cargar en Alegra** (botón del diálogo): crea el pago REAL en Alegra desde el
backoffice. El admin elige medio (transferencia/efectivo/depósito/cheque/tarjetas), cuenta
bancaria destino (requerida para transferencia/depósito/cheque) y a qué facturas abiertas
del cliente se imputa, con montos por factura y un helper "Repartir" (llena de la más vieja
a la más nueva hasta cubrir el monto); la suma tiene que ser exacta y ninguna imputación
puede superar el saldo de su factura. Monto y fecha son corregibles (el comprobante manda):
si difieren de lo informado, lo declarado queda guardado en `declared_amount` /
`declared_paid_on` (auditoría) y el diálogo lo avisa. El comprobante se adjunta al pago de
Alegra (best-effort: tope de 2 MB del adjunto; si falla, el pago queda cargado igual). Con
`alegra_payment_id` la fila muestra el número del pago en Alegra y no admite deshacer ni
re-carga — la guarda anti-duplicados es el UPDATE condicional `alegra_payment_id IS NULL`
(Alegra no tiene idempotency-key). "Ya lo cargué a mano" queda para los pagos cargados en
Alegra por fuera (solo cambia el status, como antes); los comprobantes marcados así antes
también ofrecen "Cargar en Alegra" después.

**Comprobante por pedido, sin cuenta corriente** (migración 0056, change
`pago-transferencia-comprobante`): un comprador de la tienda sin cuenta corriente vinculada también
puede subir el comprobante de su transferencia desde su pedido en Mi cuenta del Shop.
`payment_receipts.codigocliente` admite NULL y la fila lleva `shop_order_id` (pedido de
`shop.orders`, sin FK entre esquemas) y `clerk_user_id` (quién lo subió); un CHECK exige
`codigocliente` o ambos. El backoffice lo lista como "Sin cuenta vinculada" con el número del
pedido, el mail de aviso dice "Sin cuenta corriente · Pedido PED-…" y "Cargar en Alegra" no se
ofrece: `load-context` y `load-to-alegra` responden 409 en usted (Alegra necesita un contacto).
"Ya lo cargué a mano" sigue disponible. `shop_app` ya tenía SELECT/INSERT de tabla (0032): no hay
GRANT nuevo y el UPDATE no incluye las columnas nuevas.

**Registrar pago de un pedido con respaldo** (migración 0030 del Shop, change
`pago-transferencia-comprobante`, rebanada D): en el detalle del pedido, "Registrar pago" abre un
formulario con monto (precargado), fecha, referencia opcional y comprobante opcional (precargado
con el último que subió el comprador, `payment_receipts.shop_order_id`). `POST
/api/admin/pedidos/[id]/pago` con `{ monto, fecha, referencia?, receiptId? }` inserta una fila en
`shop.order_payments`, marca el pedido pagado, deja el evento 'pago' del historial y pasa el
comprobante a `loaded`, todo en la misma transacción (un comprobante que no es de ese pedido y
tenant responde 422 y no guarda nada); el mail "pago recibido" es el de siempre. Registrar sobre un
pedido ya pagado responde 409. `DELETE` anula: baja lógica (`anulado_en`, la fila queda) y el pedido
vuelve a pendiente; el comprobante queda `loaded`. El detalle muestra la cuenta congelada
(`pago_cuenta`), los comprobantes (enlace firmado por
`GET /api/admin/pedidos/[id]/comprobantes/[receiptId]/file`, rol operador o más) y los pagos,
anulados incluidos. `shop.order_payments` la escribe y la lee sólo el CRM (rol dueño): sin GRANT a
`shop_app`.

**Historial del cliente**: el historial de comprobantes informados vive dentro del modal
"Informar pago": la sección "Últimos comprobantes enviados" muestra los últimos 5 (fecha,
monto y estado Pendiente/Cargado) contra `GET /api/portal/comprobantes`, para frenar
duplicados en el momento de informar. El dashboard no lo trae server-side: lo pide el
modal al abrir. Si el cliente sube un archivo que ya había informado (mismo sha256), el
informe se recibe igual pero se avisa: banner en el modal y *"Posible duplicado…"* en el
mail al backoffice.

Requiere el set completo de env vars `R2_*`; sin ellas el botón no aparece en el
portal (degradación) y las rutas nuevas responden 503 — el resto del portal sigue igual.

---

## Notificaciones

### Gestor de cobranza (generación automática)

**`src/lib/notifications.ts` → `runNotifications()`**. Recorre las facturas impagas de
cada cliente, las cruza con las reglas del tenant (`notification_rules`) y envía
recordatorios por email (Resend). Deduplicación garantizada por unique index en
`notification_log`. Tipos generados:

- **`before_due_N`** — recordatorio N días **antes** del vencimiento (default: 3 y 1)
- **`after_due_N`** — aviso de mora N días **después** del vencimiento (default: 1, 7, 15)

Disparadores:
- **`POST /api/cron/notifications`** — corrida automática (Vercel Cron). Requiere `CRON_SECRET`.
- **`POST /api/notifications/send`** — disparo manual con filtros opcionales
  (`{ tenantId, codigocliente }`). Requiere `CRON_SECRET`.

Si no hay `RESEND_API_KEY`, hace **dry-run** (loguea sin enviar).

### Campanita en el portal

- **Badge** con la cantidad de **no leídas**.
- **Dropdown** con el historial (últimas 50), con **severidad visual**:
  por vencer (info/ámbar, ícono reloj) vs. vencida (rojo, ícono alerta).
- **Navegación**: cada notificación con destino lleva una flecha → que navega por URL
  (factura/pago/presupuesto → dashboard filtrado; condiciones → su página). Funciona
  desde cualquier página del portal.
- **Marcar como leída**: clic en la notificación (persistido en `read_at`, optimista) +
  botón **"Marcar todas como leídas"**.
- **`GET /api/notifications/log`** — historial del cliente logueado.
- **`PATCH /api/notifications/log`** — marca leídas (`{ ids }` o `{ all: true }`),
  siempre acotado al cliente de la sesión.

Tipo `conditions_changed` ("se modificaron tus condiciones") ya soportado en la UI.

> **Pendiente**: que `conditions_changed` se genere solo al editar una condición, y
> notificaciones de nuevo pago / nuevo presupuesto (a definir al conectar Alegra real).

---

## Chat de soporte con IA

Widget de chat embebido (proyecto `ai-widget`) conectado a `ai-api` (ambos de MyD-Org),
con las tools del agente consultando los datos reales del CRM.

- **`AiChat.tsx`** — monta el `ChatDrawer` con branding del tenant. Visible solo si el
  feature flag `ai-chat-enabled` está activo.
- **`POST /api/ai-token`** — crea una sesión de end-user en `ai-api` e incluye un
  `crm_token` (HMAC) en los claims, para que las tools del agente llamen al CRM como
  el usuario logueado.
- **Endpoints para el agente** (`/api/agent/*`), protegidos por Bearer token
  (`agent-auth.ts` + `agent-token.ts`, HMAC-SHA256, TTL 1h):
  - `GET /api/agent/invoices` — facturas (filtro `?status=paid|pending`)
  - `GET /api/agent/payments` — pagos
  - `GET /api/agent/account-balance` — saldo
  - El `crm_token` vuelve al navegador dentro del JWT de sesión del widget (ai-api lo firma,
    no lo cifra), así que sólo abre datos del propio cliente o datos públicos del tenant
    (catálogo, precios, condiciones). `/api/agent/contacts` y `/api/agent/quotes` operan
    sobre cualquier contacto, y `/api/agent/sales-config` expone vendedores, listas e
    impuestos de la cuenta de Alegra: los tres exigen `INTERNAL_SECRET` (tools de ai-api con
    `{{auth.internal_secret}}`).
- **CORS**: rewrite `/ai-api/*` → `ai-api` (configurado en `next.config.ts`).
- **Badges de novedades** — los ítems del sidebar del backoffice llevan contador de items
  nuevos desde la última visita a la sección (modelo last-visit en localStorage, por
  dispositivo): "Mensajes" cuenta conversaciones activas con `awaiting_reply` (las cerradas
  quedan con ese flag en la ai-api y no cuentan) y "Comprobantes" los `payment_receipts`
  pending (admin+; null para operadores). Entrar a la sección limpia su badge; lo que llega
  después vuelve a contar. Los sirve `GET /api/admin/pending-counts` (cache del raw 15 s; el
  cliente pollea cada 30 s, también con la pestaña oculta — avisar desde otra pestaña es el
  caso de uso).

---

## Integración con Alegra (ERP)

Alegra es el **ERP** del portal: reemplazó a Flexxus. Dos capas:

**`src/lib/alegra.ts`** — cliente de la API de Alegra (auth HTTP Basic `email:token`).
Credenciales por tenant (`{PREFIX}_ALEGRA_EMAIL/TOKEN`); sin credenciales corre en
**mock** (`mock-alegra.ts`). El mock se apaga solo al setear el token.

- **Catálogo**: `listAllCategories`, `listAllItems` — sync a cache local
  (`alegra-sync.ts`, programada en el runner de GitHub Actions, con [guarda](#sync-incompleta)) — y
  `getItemsLive` (precio/stock al momento).
  `getItemParaEspejo` lee UN ítem para el espejo distinguiendo 404 / 429 / error (lo usan los
  [avisos de stock](#stock-casi-en-tiempo-real-webhooks-de-alegra)).
- **Contactos (clientes)**: nadie del CRM los lee de acá directo: se leen del
  [espejo](#espejo-de-contactos-de-alegra) con `src/lib/contactos.ts`, que usa las versiones
  crudas (`getContactRaw`, `findContactRawByIdentifier`, `searchContactsRaw`,
  `createContactRaw`) solo como fallback acotado. `paginaDeContactos` (una página por llamada)
  es lo único que recorre el padrón entero, de a tramos, y solo desde la sync. Suscripciones de
  webhooks: `listWebhookSubscriptions` / `createWebhookSubscription` /
  `deleteWebhookSubscription`.
- **Cuenta corriente**: `listInvoicesByContact`, `listPaymentsByContact`, `getContactBalance`
  (deuda total / vencido / a vencer, derivado de las facturas abiertas).
- **Config de venta**: `listPriceLists`, `listPaymentTerms` (`/terms`), `listSellers`,
  `listTaxes`, `listCurrencies`.
- **Cotizaciones (estimates)**: `createEstimate`, `getEstimate`, `listEstimatesByContact`,
  `deleteEstimate`. Es la **única escritura** permitida contra Alegra: una cotización no es
  documento fiscal y se puede borrar por API. No exponer creación de facturas/pagos.

**`src/lib/erp.ts`** — adaptador que traduce Alegra a los tipos de dominio del portal
(`Cliente`, `Factura`, `Pago`, `Presupuesto`). Es lo que consumen el portal (dashboard,
login, condiciones), los endpoints `/api/agent/*` y el gestor de cobranza. En modo
`alegraMock` devuelve los fixtures de `mock-data.ts` — el portal funciona en dev sin
credenciales. Fechas normalizadas a `DD/MM/YYYY`; estados de Alegra mapeados a
`FacturaEstado`/`PresupuestoEstado`.

- `getCliente`, `getClienteByIdentifier` (login por CUIT/CUIL/DNI), `getClientes`,
  `getFacturas`, `getPagos`, `getPresupuestos`. Los **contactos** (cliente, login, lista de
  clientes, condiciones) salen del espejo de contactos (ver abajo), no de Alegra en vivo.
- `getCondiciones` — **excepción**: las condiciones comerciales NO están en Alegra,
  se leen de la DB propia (con fallback a mock).

> ⚠ Las cuentas de Alegra son **reales** (no hay sandbox). Smoke test contra una cuenta:
> `npm run alegra:smoke -- --tenant new-avantec` (solo lecturas) o con `--write-test`
> (crea una cotización marcada TEST y la **borra en el mismo run**).
>
> **Límite de crédito**: Alegra no expone un límite de crédito por contacto, así que hoy
> `Cliente.limitecredito` es 0 (la barra de uso de crédito del portal no muestra tope).
> A resolver desde la DB propia si se necesita.

### Sync del catálogo programada (runner de Actions)

La sync **programada** (workflow `admin-alegra-sync`, diaria y a mano) corre COMPLETA dentro del
runner de GitHub Actions, no en una función de Vercel: `apps/admin/scripts/alegra-sync.ts`
(`npx tsx`, lógica en `src/lib/alegra-sync-runner.ts`) conecta con `DATABASE_URL`
(secret `ADMIN_DATABASE_URL`) y por cada tenant con Alegra sincroniza la cuenta principal y las
secundarias en un solo proceso, sin presupuesto de tiempo (reutiliza `syncTenant`). Args:
`--tenant <id>` y `--aceptar-baja` (requiere tenant). Imprime un JSON por tenant con conteos y
estado (nunca credenciales, host ni el detalle crudo de errores de Alegra) y sale con código 1 si
algún tenant falló o quedó parcial. Respeta la guarda de concurrencia y las corridas colgadas de
abajo. El runner no avisa al Shop (no tiene sus credenciales ni el caché de Next): al terminar el
workflow llama a `POST /api/cron/alegra-sync/post-sync?tenant=<id>` (`CRON_SECRET`) por cada
tenant sincronizado, que sólo hace el ping de revalidación al Shop y registra la frescura.

### Sync del catálogo por tramos (botón del admin)

Es lo que usa el botón "Sincronizar con Alegra" (y `curl` a mano); el workflow programado ya no
pasa por acá. Alegra entrega 30 ítems por página y 150 requests por minuto: la cuenta principal de un tenant de
~18 000 ítems tarda ~5 min y no entra en una invocación (`maxDuration = 300`). La sync es
**reanudable** (`syncTenant`, `src/lib/alegra-sync-tenant.ts`):

- Cada invocación procesa con un presupuesto de ~220 s (`PRESUPUESTO_TRAMO_MS`). Si no terminó,
  guarda el cursor en `catalog_sync_cursor` (una fila por tenant: cuenta actual, offset de
  lectura de la principal, resultados ya cerrados) y responde `{ ok: true, continuar: true,
  progreso }`; la siguiente llamada retoma desde ahí.
- El stale, las bajas, la absorción y el resumen de una cuenta corren **solo** cuando su pasada
  completa terminó, nunca con una pasada parcial. La principal se reanuda a mitad de la lectura;
  una secundaria es un solo tramo (necesita todos sus ítems para el pareo). Cada cuenta es al
  menos un tramo propio: si tras cerrar una queda menos de la mitad del presupuesto, la siguiente
  va en el tramo que sigue.
- Quien dispara vuelve a llamar mientras venga `continuar: true`: el botón "Sincronizar con
  Alegra" del Catálogo (`POST /api/admin/catalog/sync`, admin+) o quien use la ruta cron por
  tramos a mano (`?listar=1` para obtener los ids y después `?tenant=<id>` en bucle).
- Un tramo en ejecución retiene el cursor 330 s (`lock_hasta`); dos llamadas simultáneas no lo
  toman a la vez.
- **Corridas colgadas**: una fila `catalog_sync_log` en `running` sin actividad (`actividad_at`,
  o `started_at`) hace más de 15 min está abandonada: no bloquea y la siguiente sync la marca
  `error` con "Corrida interrumpida." Un cursor abandonado se descarta y se empieza de cero.

### Sync incompleta

La sync del catálogo (`syncCatalog`, `src/lib/alegra-sync.ts`) es la única fuente del catálogo
del Shop, así que tiene una **guarda** (`src/lib/alegra-sync-guarda.ts`): si una corrida lee
sensiblemente menos que la **última corrida `ok` del mismo tenant**, se asume que Alegra la
cortó a mitad y no se da de baja nada.

- Es **parcial** si lee 0 ítems (siempre), o si cae más de `max(10, 5 %)` respecto de la base
  (con 11 795 ítems, más de 590 menos). Las categorías se evalúan aparte: 0 categorías cuando
  la base tenía alguna, o la misma caída. Las corridas `parcial` y `error` nunca son base.
- En una corrida parcial se upsertea lo leído (el dato es bueno), pero **no** se marca stale (lo
  no visto sigue `active`) ni se empuja el overlay. Si sólo las categorías vinieron mal, el
  stale de productos sí corre, y viceversa.
- Queda en `catalog_sync_log` con `status = 'parcial'` y el motivo (sólo números) en `error`,
  p. ej. `items 5400 < base 11795 (umbral 95 %)`, más un `console.warn` `[alegra-sync] …
  corrida=parcial …`. El workflow `admin-alegra-sync` falla (y GitHub avisa por mail) y el
  admin muestra "incompleta: no se dieron de baja productos". El indicador de frescura
  (`ultimaSyncAlegra`) sigue contando sólo las `ok`.

Consulta de guardia:

```sql
SELECT tenant_id, status, items_synced, categories_synced, error, started_at
FROM catalog_sync_log ORDER BY started_at DESC LIMIT 10;
```

**Aceptar una baja masiva legítima** (se borraron muchos ítems en Alegra de verdad): GitHub →
Actions → *admin · Sync catálogo Alegra* → **Run workflow**, con `tenant` = el id del tenant y
`aceptar_baja` tildado. Corre `scripts/alegra-sync.ts --tenant <id> --aceptar-baja` en el runner: esa corrida
no aplica la guarda y da de baja lo no visto. `aceptar_baja` sin `tenant` falla el workflow; un tenant
inexistente o sin Alegra también. El botón del admin nunca acepta bajas: si da parcial, hay que
reintentar más tarde o pasar por Actions.

---

## Espejo de contactos de Alegra

Copia del padrón de contactos de cada cuenta de Alegra en la base del CRM, para que nada
tenga que bajar el padrón en vivo (buscar por teléfono o listar clientes costaba ~200
requests contra una cuota de 150 req/min que comparten el CRM, el bot y el checkout del Shop).

**Tabla `alegra_contacts`** (migración 0030). Una fila por
`(tenant_id, alegra_account, alegra_id)`; `alegra_account` es `'principal'` mientras cada
tenant tenga una sola cuenta de Alegra, y todo lector filtra por esa constante
(`CUENTA_ALEGRA_PRINCIPAL`). Columnas normalizadas para buscar: `identification_norm` (solo
dígitos), `emails_norm` y `phones_norm` (arrays con índice GIN), `types` (`client`/`provider`).
Guarda también el contacto crudo en `raw`.

- `tipo_cuenta` es una **columna generada**: `'corriente'` si el plazo tiene días > 0 o hay
  límite de crédito > 0, si no `'contado'`. Es la regla canónica; los lectores leen la
  columna en vez de recalcularla.
- `status` NO es el estado de Alegra: es "visto en la última corrida OK" (`active` /
  `inactive`). El estado real de Alegra está en `alegra_status`.
- `origen`: quién escribió la fila por última vez (`sync`, `fallback`, `write_through`,
  `webhook`).
- Datos de facturación (migración 0034, change `contacto-fuente-unica`): siete **columnas
  generadas** desde `raw`, sin backfill ni requests a Alegra: `iva_condition`
  (`ivaCondition`), `identification_type` / `identification_number` (`identificationObject`),
  `address_street`, `address_city`, `address_province` y `address_postal_code` (`address`).
  Vacío, espacios, clave ausente o forma inesperada ⇒ NULL. Se recalculan solas con cada
  escritura de `raw`. No hay columna de país: Alegra no la manda.

**Vista `alegra_contacts_shop`** (migraciones 0031, 0032, 0034, 0036 y 0039, vive solo en SQL). Es lo
único del espejo que lee el Shop, con el rol `shop_app` (`GRANT SELECT` sobre la vista, nada
sobre la tabla). Expone 31 columnas: las 16 de 0031, más `seller_name`, `payment_term_name`,
`payment_term_days` y `credit_limit` (0032, para Condiciones y la barra de límite de crédito
de "Mi cuenta" del Shop), más las 7 de facturación de 0034, más `phone_primary`,
`phone_secondary` y `mobile` (0036, para que el checkout no pida un teléfono que el espejo ya
tiene), más `acceso_facturacion` (0039: cuenta corriente O excepción vigente en
`contactos_acceso_facturacion`, ver [Clientes de la tienda](#clientes-de-la-tienda)) al final.
Nunca `raw`, `phones_norm` ni `seller_id`. Si se cambia o borra una columna expuesta, la vista se recrea **en la misma
migración** (DROP + CREATE + GRANT).

**Función `shop_contacto_write_through(tenant, cuenta, alegra_id, raw jsonb) → text`**
(0034, vive solo en SQL, `SECURITY DEFINER`). Cuando el Shop completa un dato vacío de un
contacto en Alegra (PUT), le pasa la respuesta a esta función para que el espejo quede al
día sin esperar al webhook ni a la sync. Devuelve:

- `'ok'`: actualizó `raw`, `name`, `identification`, `identification_norm` (misma lógica que
  la sync), `origen = 'write_through'` y `synced_at`; las columnas generadas se recalculan.
- `'sin_fila'`: no hay fila para ese tenant + cuenta + id. **Nunca inserta**.
- `'rechazado'`: entrada inválida (id del contacto distinto del pedido, sin nombre, raw que
  no es objeto) o el contacto nuevo **pisa o borra** un dato de facturación presente
  (nombre, identificación, tipo y número de documento, condición de IVA, calle, ciudad,
  provincia, CP). No toca nada: la regla "el Shop sólo completa vacíos" se cumple también en
  la base.

`EXECUTE` sólo para `shop_app` (PUBLIC revocado); `shop_app` sigue sin UPDATE sobre la tabla.

**Permisos de `shop_app` sobre `public`** (0031–0038 y los que sumaron migraciones posteriores, ver la
tabla), mínimos y por columna; sin DELETE en
ninguna tabla. Es TODO lo que el Shop lee o escribe de `public` (lo declara
`apps/clientes/src/db/crm.ts` y lo congela `apps/clientes/src/db/__fixtures__/crm-contrato.json`);
cualquier otro objeto de `public` le da 42501:

| Objeto | Tipo | Permiso | Migración |
|---|---|---|---|
| esquema `public` | esquema | USAGE | 0031 (repetido en cada bloque) |
| `alegra_contacts_shop` | vista del espejo de contactos | SELECT (31 columnas desde 0039; sin `raw`, `phones_norm` ni `seller_id`) | 0031, re-concedido en 0032/0034/0036/0039 al recrear la vista |
| `shop_contacto_write_through(text, text, text, jsonb)` | función `SECURITY DEFINER` | EXECUTE (PUBLIC revocado) | 0034 |
| `catalog_products_shop` | vista del espejo de productos | SELECT (12 columnas; ver [Vista de catálogo para el Shop](#vista-de-catálogo-para-el-shop)) | 0035, re-concedido en 0037 y 0065 |
| `lista_precio_condiciones` | tabla (qué lista online rige para un medio de pago y cuotas) | SELECT | 0065 |
| `catalog_categories_shop` | vista del espejo de categorías de Alegra | SELECT (5 columnas) | 0037 |
| `catalog_overlay` | tabla (overlay comercial por producto) | SELECT; 0094 suma el SELECT por columna de `modalidad_sin_stock_id` (redundante con el de tabla; explícito para no depender del de 0038) | 0038 (en prod estaba dado a mano), 0094 |
| `shop_categories` | tabla (árbol de categorías de la tienda) | SELECT | 0038 (en prod estaba dado a mano) |
| `tenants` | tabla | SELECT sólo `id, name, whatsapp_number, receipts_email` | 0032 |
| `client_commercial_conditions` | tabla | SELECT | 0032 |
| `notification_log` | tabla | SELECT, UPDATE sólo `read_at` | 0032 |
| `payment_receipts` | tabla | SELECT, INSERT, UPDATE sólo las columnas del flujo de informar pago (`status`, `processing_started_at`, `reject_reason`, `file_*`, `converted_from`, `email_*`, `submitted_at`, `updated_at`); nunca `loaded_*`, `alegra_payment_*`, `declared_*`, `amount`, `codigocliente` | 0032 |
| `catalog_atributos` | tabla (atributos técnicos estructurados por producto) | SELECT sólo `tenant_id, alegra_id, clave, valor_num, valor_texto` (sin `fuente` ni `updated_at`) | 0048 |
| `sucursales` | tabla | SELECT por columna: las de 0041 (`tenant_id, slug, nombre, direccion, ciudad, provincia, whatsapp, horario, acepta_retiro, acepta_envio, envio_ciudades, orden, activa, predeterminada`) más `schedule, schedule_exceptions` (0051). Siguen afuera `id`, `deposito_alegra_id`, `cuenta_alegra_id` y los timestamps | 0041, 0051 |
| `cuentas_bancarias_shop` | tabla (cuentas a las que el Shop pide transferir) | SELECT por columna: `id, tenant_id, alias, cbu, banco, titular, cuit, todas_las_sucursales, sucursal_slugs, monto_min, monto_max, activa, predeterminada, orden`. Sin `created_at` ni `updated_at`; sin escritura | 0055 |
| `modalidades_sin_stock` | tabla (modalidades de venta sin stock por tenant) | SELECT; sin escritura. El Shop lee las activas (`apps/clientes/src/lib/venta-sin-stock-repo.ts`) y, sin el permiso, se comporta como si no hubiera ninguna | 0094 |
| `sucursales_cuenta_shop` | vista (sucursal → slug de su cuenta de Alegra: `principal` o el de la secundaria activa; sin cuenta asignada, sin fila) | SELECT. El Shop la usa sólo para ordenar el catálogo (con stock en las sucursales de su cuenta primero); sin el permiso o sin la vista, el orden es el de siempre. `cuenta_alegra_id` y `alegra_cuentas` siguen cerradas | 0115 |

Sin permiso, a propósito: las tablas base `catalog_products`, `catalog_categories` y
`alegra_contacts` (el Shop las ve sólo por sus vistas), `contactos_acceso_facturacion` (guarda
quién otorgó cada excepción; el Shop ve sólo la columna calculada de la vista) y la función
`alegra_suma_impuestos`.

Los GRANTs de las migraciones son condicionales: si el rol `shop_app` se creó después de
migrar, correr como owner, en orden, el bloque `DO $$ … $$` del final de
`drizzle/0032_shop_cuenta_corriente.sql` (incluye el de 0031), el de
`drizzle/0034_contacto_fuente_unica.sql` (SELECT de la vista recreada y EXECUTE de la
función), el de `drizzle/0035_catalog_products_shop.sql`, el de
`drizzle/0036_alegra_contacts_shop_telefonos.sql` (SELECT de la vista recreada con teléfonos),
el de `drizzle/0037_catalogo_shop_desde_crm.sql` (las dos vistas de catálogo) y el de
`drizzle/0038_grants_overlay_shop.sql` (overlay y categorías de la tienda) y el de
`drizzle/0039_contactos_acceso_facturacion.sql` (SELECT de la vista recreada con
`acceso_facturacion`) y el de `drizzle/0049_catalog_atributos.sql` (SELECT por columna de
`catalog_atributos`; lo verifica `test/integration/catalog-atributos.integration.test.ts`) y el de
`drizzle/0051_sucursales_horario.sql` (SELECT por columna de `sucursales.schedule` y
`schedule_exceptions`: el de 0041 es por columna y NO se hereda; lo verifica
`test/integration/horarios-sucursal-0051.integration.test.ts`) y el de
`drizzle/0055_cuentas_bancarias_shop.sql` (SELECT por columna de `cuentas_bancarias_shop`; lo
verifica `test/integration/cuentas-bancarias-shop.integration.test.ts`) y el de
`drizzle/0094_modalidades_sin_stock.sql` (SELECT de `modalidades_sin_stock` y por columna de
`catalog_overlay.modalidad_sin_stock_id`; lo verifica
`test/integration/modalidades-sin-stock-0094.integration.test.ts`). Todos son
idempotentes. Las reversas están en el encabezado de cada archivo. Los tests
`test/integration/shop-cuenta-corriente-grants.integration.test.ts`,
`test/integration/shop-contacto-write-through.integration.test.ts`,
`test/integration/shop-contactos-telefonos.integration.test.ts` y
`test/integration/catalog-products-shop-grants.integration.test.ts` corren esos mismos bloques
y verifican cada permiso como `shop_app`.

**Sync por tramos** (`src/lib/alegra-contacts-sync.ts`, ruta `/api/cron/alegra-contactos-sync`,
workflow `admin-alegra-contactos-sync`):

- Límite que manda: `/contacts` de Alegra admite **~5 requests por minuto por cuenta**
  (probado el 2026-09-23; la 6ª en la misma ventana recibe un 400 con `{"code":429}` en el
  body, que `alegraFetch` trata como 429). `/items` no tiene ese tope. El login del portal y el
  bot comparten ese cupo, así que la sync usa **3 páginas por minuto** y les deja ~2.
- Cada invocación de la ruta corre **un tramo por tenant**: a lo sumo `PAGINAS_POR_TRAMO` (3)
  páginas de 30, cada una upserteada en el momento, y deja el cursor en la bitácora. Si
  Alegra responde 429 a mitad de tramo, **no reintenta**: guarda lo leído y corta
  (`cortado: "alegra_429"`); la próxima invocación sigue desde ahí.
- Una **pasada** = de `start=0` hasta la página corta o vacía; la retoma la invocación
  siguiente. Central LED (~6000 contactos, ~200 páginas) tarda ~70 min; Avantec, 2 tramos.
- La respuesta dice por tenant `done` (la pasada cerró, bien o mal: no hace falta volver a
  llamar), `contactsSynced` (leídos en este tramo), `totalPasada` (leídos en la pasada),
  `markedInactive` y `requests` (de este tramo). Nunca datos de contactos ni mensajes de
  Alegra.
- Workflow: **una vez por semana**, domingo 03:15 UTC (00:15 en Argentina), lejos de las 06:00
  y 07:00 UTC (catálogos). Entre corridas el espejo lo mantienen los webhooks (ver abajo); la
  pasada semanal es el control: corrige avisos perdidos y da de baja lo que ya no está. Llama a la ruta, y cada ~60 s vuelve a llamar con `?tenant=` por cada
  tenant con `done: false`, hasta que todos terminen o se cumpla el tope (80 min;
  `timeout-minutes: 90`). Grupo de concurrencia `alegra-cuenta`. Un tenant que falla sale del
  loop, los demás siguen y el job termina en error. Si se llega al tope, deja un aviso y la
  pasada queda abierta: **la retoma la corrida siguiente** (la de la semana próxima, o un
  disparo a mano antes).
- Pasada abandonada: si una pasada lleva más de 8 días sin avanzar (`PASADA_VENCE_MS`), se
  cierra con `error = 'pasada_abandonada'` (sin bajas) y se arranca otra desde cero. Es más de
  una semana a propósito, para que una pasada cortada por el tope se retome y no se reinicie.
- Un error que no es 429 (Alegra 5xx, base) cierra la pasada en `error` sin bajas; la próxima
  arranca desde cero.
- Bajas soft: **solo al cerrar la pasada entera**. Lo que no se escribió desde el inicio de la
  pasada (`synced_at` anterior a `started_at`) pasa a `inactive`, **solo si** la pasada vio al
  menos el 80 % del padrón (vistos ≥ 80 % de vistos + activos no vistos); si no, queda en
  error `corrida_sospechosa` y no se da de baja nada.
- Candado por tenant (`pg_try_advisory_xact_lock`) durante el tramo (unos segundos): si otra
  invocación del mismo tenant está en medio de un tramo, se saltea (`skipped`, `done: false`).
- Con los webhooks activos, el espejo se entera de altas, ediciones y bajas en segundos. Sin
  ellos (o si un aviso se pierde) puede quedar hasta una semana atrás. Para reflejar algo ya:
  disparo a mano del workflow, o el fallback en vivo por id/documento.

**Bitácora `alegra_contacts_sync_log`**: una fila por **pasada** y tenant (no por tramo),
sin columnas propias para el cursor:

- `status`: `running` (pasada en curso) / `ok` / `error` / `skipped` (invocación que no hizo
  nada: `sin_credenciales` o `corrida_en_curso`).
- `contacts_synced`: contactos leídos en la pasada. Mientras está `running` **es el cursor**
  (el próximo `start`): toda página que no es la última trae exactamente 30.
- `requests`: cuota consumida en la pasada, reintentos incluidos.
- `finished_at`: fin del último tramo mientras está `running`; fin de la pasada al cerrarla.
- `error`: motivo técnico (`alegra_429`, `alegra_http_<status>`, `corrida_sospechosa`,
  `pasada_abandonada`, `corrida_en_curso`, `sin_credenciales`, `db_<código>`,
  `error_interno`). Nunca guarda nombres, emails ni documentos.

**Disparo a mano**: Actions → *admin · Sync contactos Alegra* → *Run workflow*, con `tenant`
vacío (todos) o un id de tenant. El workflow hace el loop; un tramo suelto equivale a:

```bash
curl -X POST -H "Authorization: Bearer $CRON_SECRET" \
  "https://crm.plataforma.example/api/cron/alegra-contactos-sync?tenant=<TENANT_ID>"
```

**Si el padrón crece**: por corrida entran ~240 páginas (80 min × 3/min ≈ 7200 contactos).
Central LED (~6000) entra con poco margen. Un padrón más grande igual termina: la pasada se
retoma en la corrida siguiente (o con un disparo a mano), con las bajas demoradas hasta que
cierre. Si
eso molesta, subir el tope del loop y `timeout-minutes`, o `PAGINAS_POR_TRAMO` sabiendo que
come cupo del portal y del bot.

**Quién lee el espejo** (`src/lib/contactos.ts`, la única puerta del CRM a los contactos). Regla:
espejo primero; si no hay fila **activa**, una consulta en vivo acotada (nunca el padrón) y
upsert de lo que trajo (`origen = 'fallback'`). Una fila `inactive` cuenta como "no está".

| Lectura | Quién la usa | Espejo | Sin fila activa |
|---|---|---|---|
| `contactoPorId` | portal (`getCliente`, `getCuenta`, `getCondiciones`), verify-code | por `alegra_id` | `GET /contacts/{id}` (1 request); 404 → no existe |
| `contactoPorDocumento` | login del portal (send-code) | `identification_norm` = dígitos; si hay varios, gana el `client` y luego el id menor | las consultas de siempre por documento (≤ 4 requests, un 429 corta) |
| `buscarPorTexto` | bot, `GET /api/agent/contacts?q=` | nombre sin tildes (`unaccent ILIKE`) o documento exacto si `q` tiene ≥ 6 dígitos; 20 por nombre | `?query=` (1 request), solo si el espejo no encontró nada |
| `buscarPorTelefono` | bot, `GET /api/agent/contacts?phone=` | `phones_norm` contiene el teléfono normalizado; sin cuentas internas | **ninguno** (Alegra no filtra por teléfono: sería el padrón) |
| `clientesActivos` | gestor de cobranza / cron de notificaciones (`getClientes`) | `status` y `alegra_status` activos | **ninguno**: espejo vacío → no notifica y deja `espejo_vacio` en el log |
| `crearContacto` | bot, `POST /api/agent/contacts` | — | `POST /contacts` (1 request) y write-through al espejo; si la base falla, devuelve el contacto igual |

`tipoCuenta` sale siempre de la columna generada `tipo_cuenta`. Ninguna lectura de usuario
recorre `/contacts`: solo la sync, con `paginaDeContactos`. Lo vigila
`src/lib/alegra-exports.test.ts` (falla si vuelve un `listAllContacts`, un `fetchAllPages`
sobre `/contacts` o un uso de `paginaDeContactos` fuera de la sync).

**Webhooks de Alegra** (`src/lib/alegra-contacts-webhook.ts`, ruta
`POST /api/webhooks/alegra/contactos/<tenant>/<evento>/<token>`): Alegra avisa altas
(`new-client`), ediciones (`edit-client`) y bajas (`delete-client`) de contactos, una
suscripción por evento.

- Auth: `token` = HMAC-SHA256 de `alegra-contactos:<tenant>` con `ALEGRA_WEBHOOK_SECRET`
  (base64url), comparado en tiempo constante. Sin tabla ni migración: la ruta y el script lo
  recalculan igual. Rotar el secreto invalida todas las URLs (hay que recrear las
  suscripciones). Token inválido, evento o tenant desconocido → 404 (mismo 404 para todo).
- Responde 200 enseguida y aplica el aviso después (`after`): si el cuerpo trae el contacto
  completo (con `id`, `name`, `type` y `status`), upsert directo (0 requests); si trae solo el
  id o una forma que no se reconoce, lo lee por id (1 request) y upsert; `delete-client` →
  baja soft (`status = 'inactive'`) sin request, salvo que el id no sea inequívocamente el del
  contacto (un `id` suelto en la raíz): ahí se confirma leyéndolo. Si Alegra dice 404, baja.
- El formato del cuerpo y si Alegra firma los avisos **no están documentados**. La primera vez
  por (tenant, evento) y por instancia se loguean solo las **claves** del cuerpo (sin valores):
  `[webhooks/alegra] tenant=… evento=… claves=…`. Cada aviso deja
  `[webhooks/alegra] tenant=… evento=… accion=… id=… requests=…`. Nunca el cuerpo.
- Si algo falla (429, base), queda `accion=error` en el log y lo corrige la sync semanal o el
  fallback por id.
- Suscripciones: `scripts/alegra-webhooks-contactos.ts` (crear / listar / borrar las tres de
  un tenant; pide confirmación; cambia la configuración de la cuenta real de Alegra):

```bash
CRM_DATABASE_URL="<conexión de prod>" ALEGRA_WEBHOOK_SECRET="<el mismo de Vercel>" \
  npx tsx --env-file-if-exists=.env.local scripts/alegra-webhooks-contactos.ts \
  --tenant <TENANT_ID> --base-url https://<tenant>.plataforma.example crear
```

**Espejo por cuenta (cuentas secundarias, p. ej. Mar del Plata)** (change
`espejo-contactos-por-cuenta`, rebanada A). El espejo ya distinguía la cuenta
(`alegra_account`); ahora la sync y los webhooks también llenan las filas de las cuentas
secundarias (`alegra_cuentas` con `activa = true` y `principal = false`; para Central Led,
slug `mdp`). **En esta rebanada ningún lector lee esas filas**: el buscador del admin, el
portal, el bot y el Shop siguen viendo solo `'principal'`, igual que antes. La unión de
clientes por documento llega en rebanadas posteriores, detrás de un flag.

- Sync: `syncContacts(config, trigger, { cuenta })` corre con las credenciales de la cuenta
  (`configParaCuenta`) y escribe, da de baja y cuenta con `alegra_account = <slug>`. Cada cuenta
  tiene su propia pasada en la bitácora, su guarda del 80 % y su candado: `alegra_contacts:<tenant>`
  para la principal (clave de siempre) y `alegra_contacts:<tenant>:<slug>` para las demás, así dos
  cuentas del mismo tenant avanzan a la vez. El resultado trae `cuenta`.
- Cron `/api/cron/alegra-contactos-sync`: por tenant itera la principal y cada cuenta secundaria
  activa; filtra con `?tenant=` y `?cuenta=<slug>`. Una cuenta activa sin credenciales queda
  como salteo `sin_credenciales` en su bitácora y no frena a las demás. La respuesta
  (`{ tenants: [...] }`, nombre conservado) lleva `cuenta` en cada item. Armado de objetivos en
  `src/lib/alegra-contacts-objetivos.ts`.
- Workflow `admin-alegra-contactos-sync`: resume, reintenta y marca fallidas las claves
  `tenant:cuenta` (una cuenta salteada no es una falla); input opcional `cuenta` en el disparo a
  mano.
- Webhooks por cuenta: `POST /api/webhooks/alegra/contactos-cuenta/<cuentaId>/<evento>/<token>`.
  Token = HMAC del **uuid de la cuenta** con el dominio `alegra-contactos-cuenta` (no abre ni la
  ruta de contactos de la principal ni la de stock). 404 uniforme ante cuenta inexistente,
  inactiva, principal, sin credenciales, evento inválido o token de otra cuenta. Aplica el aviso
  con las credenciales de esa cuenta y escribe solo su fila. Log:
  `[alegra-contactos-cuenta] tenant=… cuenta=… evento=… accion=… id=…` (nunca el cuerpo). La ruta
  vieja `/contactos/<tenant>/` sigue afectando solo a la principal.
- Script: `scripts/alegra-webhooks-contactos.ts --tenant <id> --cuenta <slug> --base-url … crear|listar|borrar`
  opera solo las suscripciones de esa cuenta (no toca las de la principal, ni al revés).
- Procedimiento tras el deploy (paso manual, una vez por cuenta): **la ruta tiene que estar
  desplegada ANTES de crear los webhooks**: Alegra valida la URL al registrarla y rechaza las que
  dan 404. `ALEGRA_WEBHOOK_SECRET` es Sensitive en Vercel (no sale con `vercel env pull`): se pasa
  por el entorno al correr el script, con el mismo valor de producción. Después `listar --cuenta
  <slug>` (deben verse los tres eventos y los de la principal intactos) y disparar la sync de la
  cuenta (`workflow_dispatch` con `cuenta`, o `?tenant=<id>&cuenta=<slug>`); verificar filas con
  `alegra_account = '<slug>'`.
- Carga inicial: el padrón de la cuenta se baja con el mismo ritmo que el de la principal
  (`PAGINAS_POR_TRAMO` = 3 páginas por invocación; ~5 req/min por cuenta). No se midió el padrón de
  MDP: si resultara muy grande, la pasada se retoma en varias corridas (vence a los 8 días) y no se
  da de baja nada hasta cerrar una pasada completa.
- Rollback: desactivar la cuenta (`activa = false`) o borrar los webhooks con el script
  (`borrar --cuenta`); el espejo se limpia con `DELETE FROM alegra_contacts WHERE
  alegra_account = '<slug>'` (nadie lo lee en esta rebanada).

---

## Stock casi en tiempo real (webhooks de Alegra)

El espejo de productos (`catalog_products`) se entera de una venta, una compra o una edición de
ítem en Alegra en minutos, sin esperar la sync diaria. Change `webhooks-stock-alegra`.

**El aviso es sólo un disparador.** Alegra avisa por POST (`{"subject","message":{"invoice"|
"bill"|"item":{…}}}`, sin firma) y del aviso se toman únicamente los **ids de los ítems**
tocados. El stock se re-lee con `GET /items/{id}` y se guarda el valor **absoluto** (total de
todos los depósitos): nunca se suman ni restan cantidades del aviso.

**Eventos** (`EVENTOS_STOCK`, 9 suscripciones por tenant): `new-invoice`, `edit-invoice`,
`delete-invoice`, `new-bill`, `edit-bill`, `delete-bill`, `new-item`, `edit-item`,
`delete-item`. Movimientos que **no avisan** (ajustes de inventario, traslados, remitos, notas
de crédito): los corrige la sync diaria, que sigue siendo obligatoria.

**Ruta** `POST /api/webhooks/alegra/stock/<tenant>/<evento>/<token>`
(`src/lib/alegra-stock-webhook.ts`):

- Auth: `token` = HMAC-SHA256 de `alegra-stock:<tenant>` con `ALEGRA_WEBHOOK_SECRET` (hex, 32
  caracteres; distinto del de contactos: uno no abre la ruta del otro). Token inválido, evento
  o tenant desconocido → el mismo 404.
- **Antes de responder** registra el aviso en una transacción: índice documento→ítems, cola
  de re-lectura y contador del día. Si la base falla → 500. El POST de verificación `{}` que
  manda Alegra al crear la suscripción → 200 sin tocar nada.
- Reglas: una factura en borrador (`draft`) no encola (sólo actualiza el índice); anulada
  (`void`) sí; `edit-*` re-lee la unión de los ítems que el documento tenía y los que tiene
  ahora; `delete-invoice` llega con `items: []` y usa el índice (sin índice →
  `accion=sin_indice`, lo corrige la sync diaria); los avisos de ítems encolan ese id.
- **Después** (`after`): lee **al instante** los ítems de este aviso (`leerAlInstante`, hasta 20,
  1 por segundo) y los saca de la cola: un cambio en Alegra se ve en segundos. Si la cola tiene
  más de 50 filas (ráfaga de una carga masiva) no lee nada al instante, para no agotar el cupo
  que comparten el portal y el bot. Después espera 5 s y drena el resto de la cola (hasta 45 s
  en total).
- Log por aviso: `[alegra-stock] tenant=… evento=… doc=… accion=… items=… encolados=…`. Nunca
  el cuerpo (las facturas traen datos de clientes), montos ni el token.

**Cola y drenador** (`src/lib/alegra-stock-cola.ts`):

- `alegra_item_refresh`: una fila por (tenant, ítem). Cinco avisos del mismo ítem = una
  lectura. Re-encolar actualiza `pedido_at` y resetea `intentos`.
- Un solo drenador por tenant a la vez (lease en `alegra_stock_drenaje`, se libera solo a los
  90 s si la función muere). Ritmo fijo: **1 request por segundo** (≤ 60/min de los 150/min
  que la cuenta comparte con la sync, el portal y el bot).
- **La sync diaria vacía la cola**: al terminar, por cada cuenta que leyó entera, bien y sin
  quedar parcial, borra los pedidos anteriores a su inicio (ya los cubrió). Una cuenta que
  venía terminada de un cursor anterior no se limpia. Log `[alegra-sync] tenant=… cola_limpiada=…`.
- 404 → el producto queda `status='inactive'` (la fila no se borra). 429 → corta y deja todo
  en la cola. Otro error → `ultimo_error` (`alegra_http_500`, `db_…`) y se reintenta en el
  próximo drenaje; a los 5 intentos se descarta (`accion=descartado`) y lo corrige la sync.
- Frescura por fila: `catalog_products.alegra_leido_at` (cuándo se le pidió el dato a
  Alegra) y `leido_por` (`sync` | `webhook`). La lectura más nueva gana: la sync de la mañana
  no pisa lo que un aviso leyó después, ni un aviso viejo pisa la sync
  (`src/lib/catalog-products-repo.ts`).
- Log: `[alegra-stock/drenar] tenant=… leidos=… inactivos=… errores=… requests=… pendientes=… corte=… ms=…`.

**Cron de red** `GET|POST /api/cron/alegra-stock-drenar` (Bearer `CRON_SECRET`, `?tenant=`
opcional; workflow `admin-alegra-stock-drenar`, **cada 15 min** en teoría (GitHub lo corre cada varias horas;
por eso cada corrida repite la invocación mientras quede cola, hasta 12 pasadas), grupo de concurrencia propio):
antes de drenar cada tenant encola los ítems de sus **ajustes de inventario** recientes (Alegra no
los avisa por webhook: un request por cuenta, últimos 30 ajustes de los últimos 2 días; los ya vistos
quedan en el índice con tipo `inventory-adjustment` y se re-encolan solo si se editan;
`src/lib/alegra-ajustes-inventario.ts`), drena lo que quedó (hasta 270 s), purga la cola de más de
48 h y el índice de más de 400 días, y devuelve por tenant `{ok, leidos, inactivos, errores,
requests, pendientes, corte, ultimoAvisoMin, ajustesEncolados}`. Si un tenant lleva más de un día sin avisos, el workflow deja un
`::warning::` (Alegra puede desactivar suscripciones sin avisar).

**Prender** (por tenant; cambia la configuración de la cuenta REAL de Alegra, pide "SI"):

```bash
CRM_DATABASE_URL="<conexión de prod>" ALEGRA_WEBHOOK_SECRET="<el mismo de Vercel>" \
  npx tsx --env-file-if-exists=.env.local scripts/alegra-webhooks-stock.ts \
  --tenant <TENANT_ID> --base-url https://empresa.plataforma.example crear
```

`listar` muestra las suscripciones (token enmascarado) y marca las desactualizadas; re-correr
`crear` no duplica; si Alegra rechaza un evento, lo informa y sigue con el resto.

**Apagar**: `… scripts/alegra-webhooks-stock.ts --tenant <TENANT_ID> borrar` (sólo borra las de
stock, nunca las de contactos) y deshabilitar el workflow *admin · Drenar cola de stock
Alegra*. El espejo vuelve a depender de la sync diaria. Con la cola vacía, ruta y cron son
inertes.

**Rotar `ALEGRA_WEBHOOK_SECRET`** invalida las URLs de contactos **y** de stock de TODAS las
cuentas (principal y secundarias). Orden seguro (aprendido en la rotación del 2026-10-05):

1. Generar el secreto nuevo en un archivo local y **guardarlo en el gestor de contraseñas**: en
   Vercel es *Sensitive* y `vercel env pull` lo devuelve vacío. Si se pierde la copia, hay que
   rotar de nuevo.
2. Reemplazarlo en Vercel (Production).
3. Desplegar con un commit que toque `apps/admin`: `vercel redeploy` del mismo commit lo cancela
   el `ignoreCommand` de `vercel.json`.
4. Con el deploy *Ready*, comprobar que una URL armada con el secreto nuevo NO dé 404 antes de
   borrar nada: Alegra rechaza crear una suscripción cuyo destino responde 404 ("La URL ingresada
   no es válida"). Borrar primero y crear después con el deploy viejo deja la cuenta sin webhooks.
5. Por cada cuenta (sin y con `--cuenta <slug>`), `borrar` y `crear` en los dos scripts, y
   verificar con `listar --todas` (12 suscripciones: 9 de stock y 3 de contactos).

Desde el `!` del chat no se puede tipear el `SI` de confirmación: pasarlo con `echo SI | …`.

**Cuentas secundarias (sucursal con cuenta de Alegra propia; change `sucursales-igz-mdp`, D2)**.
La cuenta de cada sucursal secundaria (p. ej. Mar del Plata) tiene su PROPIA ruta y su PROPIO
token, distinto del de la principal:

- Ruta `POST /api/webhooks/alegra/stock-cuenta/<cuentaId>/<evento>/<token>`; el token es el HMAC
  del id de la cuenta (dominio `alegra-stock-cuenta`, mismo `ALEGRA_WEBHOOK_SECRET`). Un token de
  otra cuenta o el de la principal dan 404.
- Los ítems de una secundaria entran a la MISMA cola con el id `<slug>:<id_en_cuenta>` (el formato
  del `alegra_id` sintético) y el drenador los lee de SU cuenta con SUS credenciales. Un id
  numérico sin ":" es siempre de la principal. Los avisos se cuentan como `<slug>:<evento>` en
  `alegra_webhook_avisos`.
- Qué actualiza un aviso de la secundaria: un ítem **pareado** con la principal, solo el stock de
  la sucursal en `catalog_stock_sucursal`; un ítem **solo-secundaria**, su fila propia de
  `catalog_products` y su stock (activo solo con stock > 0 si la principal lo tiene inactivo); un
  ítem **desconocido**, se lo empareja por código como la sync (par, fila nueva o se ignora si el
  código está repetido o falta). Un ítem borrado en Alegra queda en stock 0 (inactivo si era
  solo-secundaria). La categoría de una fila solo-secundaria no se recalcula por webhook: la
  corrige la sync diaria.
- **Paso manual de la usuaria (D.2.7)**: suscribir los avisos de la cuenta de MDP en Alegra, una
  vez por cuenta, con el mismo script y `--cuenta <slug>` (pide "SI"; las credenciales salen de
  `alegra_cuentas`):

  ```bash
  CRM_DATABASE_URL="<conexión de prod>" ALEGRA_WEBHOOK_SECRET="<el mismo de Vercel>" \
    npx tsx --env-file-if-exists=.env.local scripts/alegra-webhooks-stock.ts \
    --tenant <TENANT_ID> --cuenta mdp --base-url https://empresa.plataforma.example crear
  ```

  `listar` y `borrar` con `--cuenta` tocan solo las suscripciones de esa cuenta. Verificar con
  un movimiento de stock real en MDP (`[alegra-stock-cuenta]` en los logs) y con un producto
  nuevo cargado solo en MDP, que debe aparecer en la tienda. Sin este paso rige la sync diaria.

**Consultas de guardia** (solo lectura):

```sql
-- Backlog de la cola por tenant
SELECT tenant_id, count(*), min(pedido_at), max(intentos) FROM alegra_item_refresh GROUP BY 1;
-- Avisos recibidos hoy (hora de Buenos Aires)
SELECT tenant_id, evento, cantidad, ultimo_at FROM alegra_webhook_avisos
WHERE dia = (now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date ORDER BY 1, 2;
-- Productos re-leídos por aviso en la última hora
SELECT tenant_id, count(*) FROM catalog_products
WHERE leido_por = 'webhook' AND alegra_leido_at > now() - interval '1 hour' GROUP BY 1;
```

### Vista de catálogo para el Shop

**Vistas `catalog_products_shop` y `catalog_categories_shop`** (migraciones 0035 y 0037, viven
solo en SQL). Son lo único del espejo de Alegra que lee el Shop, con el rol `shop_app`
(`GRANT SELECT` sobre las vistas, nada sobre las tablas `catalog_products` ni
`catalog_categories`). Con ellas el Shop muestra el producto entero (nombre, descripción,
código, marca, categoría, IVA, stock, precio y estado) con el dato que el CRM mantiene al día
(sync diaria + webhooks). `catalog_products_shop` tiene doce columnas, en este orden (las seis de
0035 primero; 0037 sumó las otras seis al final):

| Columna | De dónde sale |
|---|---|
| `tenant_id`, `alegra_id` | igual que en la tabla |
| `stock` | `stock` (total de todos los depósitos; NULL = no inventariable) |
| `precios_alegra` | **desde 0065 son los precios ONLINE** (`catalog_products.precios_online`): `[{ idPriceList, name, price, main }]` con el uuid de cada lista online activa y `main` en la de referencia; `[]` si el producto no tiene costo. El nombre de la columna es histórico y se conserva para no romper el contrato (antes era `raw->'price'` de Alegra, que ya no sale hacia el Shop). El Shop lo mapea con su propio mapper |
| `activo` | `status = 'active'` (visto en la última sync) **y** `alegra_status` distinto de `'inactive'` |
| `alegra_leido_at` | cuándo se le pidió el dato a Alegra |
| `name`, `description`, `brand`, `category_alegra_id` | igual que en la tabla (la marca sale de los customFields) |
| `code` | referencia de Alegra: string tal cual, u objeto `{ reference }` → su valor; cualquier otra forma o un vacío → NULL |
| `iva_porcentaje` | **suma** de los impuestos del ítem (ver abajo) |

`catalog_categories_shop`: `tenant_id, alegra_id, name, parent_alegra_id, activo`
(`activo = status = 'active'`; la sync marca `inactive` lo que no vino).

Nunca `raw` completo ni imágenes. Si se cambia o borra en la tabla una de las columnas que usa
una vista, se recrea **en la misma migración** (DROP + CREATE + GRANT). Sólo se agregan columnas
al final (`CREATE OR REPLACE VIEW`): así el Shop que ya está en prod sigue andando.

**Regla de impuestos (IVA = suma).** `iva_porcentaje` es la SUMA de `percentage` de todos los
elementos de `raw.tax`, sin mirar qué impuesto es. Cuenta un número JSON o un string decimal
simple (sin exponentes; se quitan sólo espacios de los extremos); lo demás se ignora. Sin
elementos que cuenten → NULL; `[{percentage: 0}]` → 0 (exento). La escriben la sync y el
drenador de webhooks con `sumaImpuestos` (`src/lib/alegra-impuestos.ts`); su espejo SQL es
`public.alegra_suma_impuestos(jsonb)` (0037, sin permiso para PUBLIC ni `shop_app`), que usó el
backfill de 0037. Los ata el vector `src/lib/__fixtures__/impuestos-alegra.json`. Consulta de
salud (tiene que dar 0; si no, re-correr el UPDATE marcado `backfill-iva` de 0037):

```sql
SELECT count(*) FROM catalog_products
WHERE raw IS NOT NULL
  AND iva_porcentaje IS DISTINCT FROM alegra_suma_impuestos(raw->'tax')::numeric(5,2);
```

Los GRANTs son condicionales: si el rol `shop_app` se creó después de migrar, correr como owner
el bloque `DO $$ … $$` del final de `drizzle/0035_catalog_products_shop.sql` y **después** el de
`drizzle/0037_catalogo_shop_desde_crm.sql` (las dos vistas). Las reversas están en el encabezado
de cada archivo. El test `test/integration/catalog-products-shop-grants.integration.test.ts`
corre esos mismos bloques y verifica como `shop_app` que las vistas se leen (columnas exactas y
en orden) y que las tablas y las escrituras quedan cerradas;
`test/integration/catalogo-shop-0037.integration.test.ts` cubre la regla de impuestos (TS = SQL
= persistido), el backfill y la columna generada.

Verificación en prod (como `shop_app`, en la base que usa el Shop):

```sql
SET ROLE shop_app;
SELECT count(*) FROM public.catalog_products_shop;    -- debe funcionar
SELECT count(*) FROM public.catalog_categories_shop;  -- debe funcionar
SELECT 1 FROM public.catalog_products LIMIT 1;        -- debe fallar: permission denied
SELECT 1 FROM public.catalog_categories LIMIT 1;      -- debe fallar: permission denied
RESET ROLE;
```

---

### Datos técnicos estructurados (`catalog_atributos`, 0048)

Potencia, temperatura de color, tono, IP, lúmenes, tensión y zócalo por producto, para los
filtros y la tabla "Características" del Shop (catálogo asistido fase 2, subproyecto 5). Una fila
por (producto, clave), con su **fuente** y la precedencia **manual > pdf > nombre**: una fuente
nunca pisa a otra de mayor precedencia (lo aplica el upsert de `lib/catalogo-atributos-repo.ts`).

- **Nombre** (`lib/catalogo-atributos-extraccion.ts`): parser conservador sobre nombre +
  descripción de Alegra. Corre en la sync principal, en la de cuentas secundarias y en el
  drenador de webhooks, sobre los productos tocados; si falla (p. ej. la migración sin aplicar)
  loguea y la sync sigue igual. Backfill idempotente: `npm run catalogo:atributos-backfill --
  --tenant <id> [--aplicar]` (dry-run por defecto).
- **Ficha PDF**: botón **Leer ficha técnica** en el detalle del producto (admin+). Manda el PDF de
  `catalog_overlay.ficha_tecnica` a Claude Haiku (`claude-haiku-4-5`, `ANTHROPIC_API_KEY`) con
  un esquema de salida cerrado y guarda `fuente = 'pdf'`. Lote: `npm run catalogo:leer-fichas --
  --tenant <id>` sólo **estima** el costo; leer requiere `--ejecutar` (decisión explícita).
- **Manual**: en el mismo panel, los campos cambiados quedan `manual`; un campo vacío se quita.

Cada escritura desde el admin avisa al Shop (descarta su caché). El Shop lee las columnas
concedidas por la 0048 y, sin la tabla, sigue con los patrones sobre el nombre de la fase 1.

## Cuenta que factura cada pedido (multicuenta)

Change `sucursales-igz-mdp`, rebanada D, lote 3. Cada sucursal tiene su cuenta de Alegra; la
factura (y el remito) de un pedido se emiten con las credenciales de UNA cuenta:

- **Cuál**: el operador la elige en el pedido > la que fuerza la zona (`zonas.factura_sucursal`,
  p. ej. Misiones factura por Iguazú) > la cuenta de la sucursal que despacha (`orders.sucursal`).
  Un pedido sin sucursal usa la cuenta principal. Si la sucursal no tiene cuenta no se cae a otra
  en silencio: el diálogo pide elegir una. Puras: `resolverCuentaFactura` y `esFacturaCruzada`
  (`src/lib/sucursales-cuenta.ts`).
- **Dónde se guarda**: tabla del CRM `pedido_factura_cuenta` (migración 0044), una fila por
  pedido, SIN columnas nuevas en `shop.orders`: la cuenta elegida con su auditoría (quién, cuándo,
  cuenta anterior) y, al emitir, la cuenta con la que se facturó y `factura_cruzada`. El
  historial del pedido no admite tipos de evento nuevos (CHECK del Shop), por eso la auditoría
  vive ahí. Se limpia `factura_cuenta_id` al desvincular la factura.
- **Factura cruzada**: la cuenta que factura difiere de la de la sucursal que despacha (venta
  entre empresas). El stock lo sigue descontando la sucursal que despacha; el ajuste entre las
  dos empresas queda fuera del sistema. El detalle del pedido y el diálogo lo avisan.
- **Emitir** (`factura/emitir`): `GET ?cuenta=<slug>` previsualiza otra cuenta, `POST { cuenta }`
  la elige y la guarda. Numeraciones, impuestos, contacto, ítems y la factura salen de ESA cuenta.
  El `cliente_codigo` del pedido es un id de la cuenta del pedido (`orders.cliente_cuenta`, 0048
  del Shop; `src/lib/pedido-cliente-cuenta.ts`): sólo se reusa si se factura con esa misma cuenta;
  en otra cuenta el contacto se busca por
  documento o se crea (sin escribir el espejo de contactos). `GET .../factura/cuenta` (operator+)
  devuelve la cuenta, el motivo y la auditoría para el detalle.
- **Ítems**: nunca se manda a Alegra el `alegra_item_id` del pedido tal cual (puede ser el
  sintético `<slug>:<id>`). `asegurarItemsEnCuenta` (`src/lib/alegra-items-cuenta.ts`) resuelve el
  id real: fila del catálogo de esa cuenta, `catalog_stock_sucursal.item_id_cuenta`, búsqueda por
  código en Alegra y, si no existe, lo CREA (mismo código y nombre, IVA y precio del pedido, sin
  stock), guardando el pareo (`origen='factura'`). Serializado por (tenant, cuenta, código) con un
  lock advisory: dos emisiones simultáneas crean un solo ítem. Código repetido en la cuenta
  destino, o IVA sin impuesto equivalente, abortan con mensaje antes de emitir.
  Abierto O4: si Alegra AR rechaza crear un inventariable con stock 0, `createItem` reintenta como
  no inventariable (constante `CREAR_ITEM_INVENTARIABLE` en `alegra.ts`); confirmar con una
  factura real.
- **Remito**: sale por la cuenta de la factura (la registrada al emitirla; si todavía no se
  facturó, la que corresponde al pedido). Con la principal sigue exigiendo el cliente de Alegra.
- **Invariante y cobro en línea**: se asume una sucursal = una cuenta de Alegra = un CUIT. Si el
  pedido se cobró en línea, el CRM avisa (y pide confirmar) cuando se factura con una cuenta de Alegra
  distinta de la de la sucursal que cobró; dos sucursales con la misma cuenta de Alegra no se
  distinguen. Ver [Cuenta de cobro de cada pedido](#cuenta-de-cobro-de-cada-pedido-shop).

## Cuenta de cobro de cada pedido (Shop)

Change `cuentas-procesador-por-sucursal`. El cobro en línea (Mercado Pago, Payway) de un pedido del
Shop se hace con la cuenta del procesador **de la sucursal que lo factura**, con la misma regla que
la cuenta de Alegra de la sección anterior (la que fuerza la zona, si no la sucursal del pedido, si no
la predeterminada). Se asume una sucursal = una cuenta de Alegra = un CUIT = una cuenta en cada
procesador. Las credenciales viven en el entorno del Shop, con sufijo por sucursal; la operación está
en `apps/clientes/docs/pagos-cuentas-por-sucursal.md`.

- **Qué guarda el Shop**: `orders.pago_info.cuentaCobro` (slug de la sucursal que cobró) y
  `cuentaCobroPrevista` (la que correspondía, sólo si difiere). `parseInfoPago`
  (`src/lib/pago-en-linea.ts`) los valida (`/^[a-z0-9-]{2,20}$/`) y los expone como
  `PagoEnLineaDto.cuenta = { slug, prevista, fallback }`; un pago viejo no los trae y el resto
  queda igual.
- **Detalle del pedido, tarjeta Pago**: fila "Cuenta de cobro" y, si hubo fallback, la alerta "Cobro
  con otra cuenta" (el Shop cobró con otra sucursal porque la prevista no tenía credenciales cargadas
  o el procesador las rechazó; revisar las de la prevista). Los nombres salen de las sucursales; si el
  slug ya no existe se muestra el slug.
- **Aviso al facturar**: en Emitir factura, si el pedido está **pagado en línea** y la cuenta de Alegra
  elegida no es la de la sucursal que cobró, el diálogo muestra "Cuenta distinta de la que cobró"
  con una casilla de confirmación; el servidor exige `confirmarCuentaDistintaDeCobro: true`
  (`409 confirmar_cuenta_distinta_de_cobro` si falta, sin emitir ni guardar la cuenta elegida) y
  revalida: no confía en la vista previa. El aviso va aparte de `avisos[]` (`cuenta.avisoCobro`),
  porque los avisos de ese arreglo bloquean. En un fallback se compara contra la cuenta que
  efectivamente cobró.
- **Sin aviso ni bloqueo** cuando el pedido no tiene pago en línea, el pago es anterior al change (sin
  `cuentaCobro`), la sucursal de cobro no tiene cuenta de Alegra o ya está facturado.
- **Invariante y límite conocido**: una sucursal = una cuenta de Alegra = un CUIT. Si dos sucursales
  comparten la misma cuenta de Alegra pero tienen cuentas de cobro distintas, el aviso no las
  distingue y no se dispara. El CRM no lo impide: `cargarContextoCuentaFactura` registra un
  `console.error` si encuentra la misma cuenta de Alegra en más de una sucursal activa.
- **Textos de Sucursales** (Zonas de venta, "Sucursal que factura" y la cuenta de Alegra de cada
  sucursal) aclaran que esa misma regla decide con qué cuenta de Mercado Pago y de Payway cobra la
  tienda (`src/lib/sucursales-texto.ts`).

## Pedidos del Shop: vincular factura

Change `webhooks-stock-alegra`, PR-3b. El operador factura en Alegra por fuera y, en el
detalle del pedido (**Pedidos → pedido → "Factura de Alegra"**), ingresa el número tal como
lo muestra Alegra (`00201-00007040`; también sirve sin ceros, sin guiones, sólo la parte final
o el id de Alegra). El CRM la busca y muestra número, fecha, total y cliente; recién al
confirmar **Vincular** la guarda en el pedido y lo marca facturado, lo que **libera la reserva
de stock** (`shop.stock_reservado` excluye los pedidos con `facturado_en`). **Desvincular**
deshace las dos cosas; si el pedido sigue activo, vuelve a reservar. Ninguna de las dos cambia
el estado del pedido, y la factura en Alegra no se toca.

- **Mail "Su factura"** (`src/lib/pedido-factura-aviso.ts` + `pedido-factura-email.ts`): al
  vincular una factura nueva, el servidor le pide el PDF a Alegra (`getDocumentPdf`), lo baja
  (timeout 20 s, tope 10 MB, tiene que empezar con `%PDF-`) y se lo manda al email del pedido
  como adjunto `Factura-{número}.pdf`. La URL firmada de Alegra nunca se guarda ni va en el mail.
  Sin PDF o sin email no se manda nada; el vínculo queda igual. Se hace después de persistir
  y nunca tira; la respuesta del POST trae `avisoFactura: { resultado, destino }` (destino
  enmascarado) y el detalle lo muestra. Clave de idempotencia `pedido-factura/{pedido}/{factura}`:
  repetir el POST con la misma factura no reenvía. **Reenviar factura**
  (`POST …/factura/reenviar`) lo vuelve a mandar a pedido del operador. Para el cliente común
  de la tienda es la única vía para recibir la factura.

- **Validaciones** (`src/lib/factura-vincular.ts`): la factura tiene que existir y no estar en
  borrador ni anulada. Si el pedido tiene contacto de Alegra (`cliente_codigo`) de la MISMA cuenta
  con la que se busca la factura (`codigoClienteEnCuenta`; vale igual para remitos), la factura
  tiene que ser de ese contacto; si es consumidor final, se muestra el nombre del cliente de la
  factura para que el operador confirme. Si la factura ya está vinculada a otro pedido del
  tenant, se avisa (se permite: una factura puede cubrir dos pedidos). Al vincular, el servidor
  vuelve a leer la factura de Alegra (no confía en la búsqueda previa).
- **Búsqueda en Alegra** (`buscarFacturasPorNumero` / `getFacturaPorId` en `lib/alegra.ts`):
  como mucho 3 requests, con UN reintento por 429 (acción interactiva). Usa el filtro
  `numberTemplate_fullNumber` pero no confía en él: se queda sólo con las facturas cuyo número
  coincide con lo tipeado (si Alegra ignorara el filtro, devuelve las 30 más recientes). Si no
  encuentra y el pedido tiene contacto, prueba entre las 30 más recientes de ese contacto; si lo
  tipeado son sólo dígitos, prueba como id.
- **Datos** (`shop.orders`, migraciones 0011 y 0013 **del Shop**): `factura_alegra_id`,
  `factura_numero`, `factura_fecha`, `factura_total` (copia de ese momento) +
  `facturado_en/_por/_por_nombre`. Se escriben y se borran juntas; un CHECK
  (`orders_factura_facturado_check`) exige facturado si hay factura. El CRM escribe con el rol
  dueño, así que no hace falta ningún GRANT.
- **Auth**: `requireOperatorPlus` (igual que el cambio de estado); 404 uniforme para pedido
  ajeno/inexistente. Logs `shop_order_factura_vinculada` / `_desvinculada` sin datos del
  cliente.

---

## Clientes de la tienda

Sección del sidebar **"Clientes de la tienda"** (`/admin/clientes-tienda`), justo después de
Pedidos. Lista las personas registradas en la tienda del tenant con su vínculo a Alegra, su
acceso a Facturación de Mi cuenta y sus pedidos. Al tocar una fila se abre el detalle; ahí un
**admin o superadmin** puede vincular/desvincular la cuenta y dar/quitar el acceso a
Facturación (ver "Acciones" abajo). El operador ve el listado y el detalle sin acciones.

- **Fuente**: `shop.clientes` (espejo de los usuarios de Clerk, migración 0018 **del Shop**,
  alimentado por el webhook `/api/webhooks/clerk` del Shop y el backfill). Es el ancla del
  tenant: `shop.client_links` no tiene tenant, se une por `clerk_user_id`. Usuarios dados de
  baja en Clerk (`eliminado_en`) no aparecen.
- **Columnas**: Nombre, Email, Alta, Vínculo (razón social + estado "Sin vincular" / "Sin
  coincidencia" / "Ambiguo" / "Vinculado" / "Revocado" + método), Tipo de cuenta, Acceso a
  Facturación ("Por cuenta corriente" / "Por excepción" / "No"), Pedidos y Último pedido. Fechas en hora de
  Argentina.
- **Vínculo mostrado**: el activo si hay; si no, el más reciente (índice `cl_usuario_fecha`).
  `sin_coincidencia` con `alegra_contact_id` `'ambiguo'` ⇒ "Ambiguo"; vacío ⇒ "Sin coincidencia".
- **Cuenta de Alegra del vínculo** (`client_links.alegra_account`, 0047 del Shop; change
  `shop-contactos-alegra-mdp`): 'principal' o el slug de una cuenta secundaria. Cada despliegue
  del Shop sólo usa los vínculos de su cuenta (`SHOP_CUENTA_ALEGRA`). El listado une el espejo,
  la excepción y el nombre de la cuenta (`alegra_cuentas`) por la cuenta DEL VÍNCULO: el mismo id
  de contacto en dos cuentas son dos clientes. Con más de una cuenta en el tenant, el nombre de
  la cuenta se muestra bajo la razón social y en el detalle ("Cuenta de Alegra").
- **Acceso a Facturación**: la misma regla que el Shop: vínculo activo y contacto **activo** de
  la cuenta del vínculo con `acceso_facturacion` en la vista `alegra_contacts_shop`
  (0039: cuenta corriente O excepción vigente). Origen: `tipo_cuenta = 'corriente'` ⇒ "Por
  cuenta corriente"; si no, "Por excepción". Contacto ausente o inactivo ⇒ tipo de cuenta
  vacío, acceso "No" y la razón social del snapshot del vínculo (fail-closed), aunque tenga una
  excepción vigente (el detalle lo avisa).
- **Filtros**: búsqueda por nombre, email o razón social (sin distinguir mayúsculas; `%`, `_` y
  `\` literales), vínculo (todos / vinculados / sin vincular), acceso (con / sin) y "con
  pedidos". Orden por alta descendente, páginas de 25 (máximo 50).
- **Código**: `src/lib/clientes-tienda-repo.ts` (SQL crudo con LATERAL, `tenantId` primero),
  `src/app/api/admin/clientes-tienda/route.ts`, `src/components/admin/clientes-tienda/`.
  Declaración de `shop.clientes` / `shop.client_links` en `src/db/shop-schema.ts`, vigilada por
  `shop-schema-contrato.integration.test.ts`.
- **Auth**: `requireOperatorPlus` (operator, admin y superadmin). Errores `{error, code}` en
  usted; el log de una falla lleva sólo tenant, nombre y código del error.

### Acciones (admin y superadmin)

Todas piden confirmación explícita, dejan quién (id + nombre congelado del usuario del CRM) y
cuándo, y nunca borran filas. La página sólo esconde los botones al operador
(`puedeGestionar = roleRank(rol fresco) >= 1`); la autoridad es `requireAdminPlus` en cada API.
Un operador que llama a la API recibe el **mismo 404 `{error:"No encontrado", code:"not_found"}`**
que devuelve `requireAdminPlus` en todas las rutas admin nuevas (no un 403: así no se distingue
"no tengo permiso" de "no existe").

- **Excepción de acceso a Facturación** (por CONTACTO de Alegra, la empresa): tabla
  `contactos_acceso_facturacion` (0039). "Dar acceso a Facturación" inserta una vigente (a lo
  sumo una por tenant + cuenta + contacto: índice parcial `caf_vigente`; repetir ⇒ 200 sin
  cambios); sólo a clientes activos de contado (a un cuenta corriente ⇒ 422, ya tiene acceso).
  "Quitar acceso" hace UPDATE de `revocado_en/por/por_nombre` (el historial queda). El Shop ve el
  efecto en la próxima navegación del usuario, por `alegra_contacts_shop.acceso_facturacion`
  (el Shop empieza a leerla en el cambio siguiente, R4b).
- **Vincular**: con más de una cuenta de Alegra, selector "Cuenta de Alegra" (la principal y
  las secundarias activas del tenant; por defecto la del último vínculo del usuario, si no la
  principal) → buscador de clientes activos de esa cuenta (razón social, CUIT o cualquier email
  de `emails_norm`) → confirmación → fila en `shop.client_links` con `estado='activa'`,
  `metodo='operador'`, `alegra_account`, snapshot del contacto (razón social, CUIT, lista de
  precios usable, tipo de cuenta) y `vinculado_por/_nombre` (0019 del Shop). La cuenta del body
  se valida contra `alegra_cuentas` del tenant (inválida o ajena ⇒ 400). Si el usuario ya tiene
  un vínculo activo a otro contacto (de cualquier cuenta: el Shop conserva por ahora el índice
  `cl_user_activa`, un activo por usuario) ⇒ 409 (hay que desvincular primero); al mismo ⇒ 200
  sin cambios. Dos pedidos simultáneos quedan serializados (`FOR UPDATE` sobre `shop.clientes`)
  y los índices `cl_user_cuenta_activa` / `cl_user_activa` son la última red. Dar y quitar la
  excepción de acceso sólo se ofrece con un vínculo de la cuenta principal.
- **Desvincular**: el activo pasa a `estado='revocada'` con `revoked_at` y `revocado_por/_nombre`.
  Una fila previa (revocada o `sin_coincidencia`) impide que el auto-vínculo por email del Shop
  lo vuelva a vincular solo.
- **Logs**: una línea JSON por acción (`shop_cliente_vinculado`, `shop_cliente_desvinculado`,
  `acceso_facturacion_otorgado`, `acceso_facturacion_quitado`) con tenant, ids y actor; nunca
  emails ni razones sociales.
- **Código**: `src/lib/clientes-tienda-acciones.ts`, rutas
  `src/app/api/admin/contactos-alegra/route.ts`,
  `src/app/api/admin/contactos-alegra/[alegraId]/acceso-facturacion/route.ts` y
  `src/app/api/admin/clientes-tienda/[clerkUserId]/vinculo/route.ts`; UI
  `ClienteTiendaDetalle.tsx` y `VincularContacto.tsx`. Tests:
  `clientes-tienda-acciones.integration.test.ts` y `acceso-facturacion-0039.integration.test.ts`.

---

## Horarios por sucursal

Change `horarios-por-sucursal`, rebanada A (migración **0051**). Cada sucursal tiene su horario
semanal y sus excepciones (feriados, vacaciones, horario especial) propios; la empresa
(`tenants.schedule` / `tenants.schedule_exceptions`) sólo se edita y se usa cuando el tenant no
tiene sucursales activas.

- **Datos**: `sucursales.schedule jsonb NOT NULL DEFAULT '{}'` y `schedule_exceptions jsonb NOT NULL
  DEFAULT '[]'`, con el mismo shape que `tenants` (`src/lib/schedule.ts`). `'{}'` = sin horario
  configurado. La migración copió a cada sucursal existente el horario y las excepciones de su
  empresa; `sucursales.horario` (texto libre) queda **deprecado**: se conserva, ya no se edita en
  Sucursales y el Shop lo usa sólo de respaldo si la sucursal no tiene horario estructurado.
- **Permisos**: `shop_app` lee `schedule` y `schedule_exceptions` (GRANT por columna de 0051, ver
  la tabla «Permisos de `shop_app` sobre `public`»); nada más cambia.
- **Admin → Horarios**: con sucursales activas muestra un selector de sucursal (`?sucursal=<slug>`,
  por defecto la predeterminada; deshabilitado mientras se edita). Sin sucursales activas, edita
  la empresa como antes. **Copiar a las otras sucursales** (sólo con 2 o más activas): copia lo
  guardado de la sucursal actual (excepciones, horario semanal o ambos) a las elegidas y
  **reemplaza** lo cargado en el destino, en una transacción con el lock por tenant de
  `sucursales-repo`. Un destino que no es del tenant responde 404 y no escribe nada.
- **API**: `GET/PUT /api/admin/settings/schedule[?sucursal=<slug>]` (404 si el slug no es del
  tenant de la sesión) y `POST /api/admin/settings/schedule/copiar`
  (`{ desde, hacia: slug[] | "todas", que: "excepciones" | "horario" | "todo" }`). Admin y superadmin.
  Al guardar o copiar en sucursales se avisa al Shop (`pingShopRevalidarSucursales`, nunca tira).
- **Contrato con la ai-api** (`GET /api/internal/business-hours?tenantId=`), aditivo:
  `{ notes, schedule, sucursales: [{ slug, nombre, ciudad, predeterminada, schedule, notes }] }`.
  `notes` y `schedule` de la raíz son el legado: salen de la sucursal predeterminada activa (o la
  primera por `orden`) y, sin sucursales activas, de `tenants.*`. `sucursales` lista sólo las
  activas, ordenadas por `orden` y nombre. No trae `abierto_ahora`: lo calcula la ai-api con su
  reloj. `notes` es el texto de las excepciones (`exceptionsToNotes`).
- **Código**: `src/lib/horarios-repo.ts`, `src/lib/horarios-seleccion.ts`,
  `src/lib/business-hours.ts`, `src/components/admin/ScheduleForm.tsx`. Tests: unitarios de cada
  uno y `test/integration/horarios-sucursal-0051.integration.test.ts` (backfill, GRANT, repo,
  copiar, endpoint).
- **Migración**: se aplica a mano en prod ANTES de mergear (ver `apps/admin/AGENTS.md`).
  Reversa en el encabezado de `drizzle/0051_sucursales_horario.sql`.

---

## Medios de pago del checkout

Pagos y cuotas → **Medios de pago del checkout** (`public.medios_pago_shop`). Los medios que el
Shop ofrece salen de esta tabla; ya no existen los flags `pagos` ni `pedido-a-confirmar`.

- **Medios propios** (efectivo, transferencia, etc.): se crean, editan y eliminan desde el admin.
  Cada uno tiene nombre, instrucciones, orden, activo y si aplica a retiro y/o envío.
- **Mercado Pago es una fila fija** (`slug = mercadopago`, `cobro_online = true`): la siembra la
  migración 0057 (y `db:seed-tenant` en los tenants nuevos), nace **inactiva**. Se puede activar,
  ordenar y elegir a qué entrega aplica, pero no se crea, no se elimina (`409`) ni se le cambia el
  slug ni el cobro online. Un alta con ese identificador se rechaza.
- **Credenciales**: el Shop sólo ofrece Mercado Pago si al menos una sucursal tiene cargadas sus
  credenciales (`MP_ACCESS_TOKEN_<SLUG>` y `MP_PUBLIC_KEY_<SLUG>`, una cuenta por sucursal; ver
  [Cuenta de cobro de cada pedido](#cuenta-de-cobro-de-cada-pedido-shop)); con el medio activo y sin
  credenciales no se muestra ni se acepta.
- **Aviso de cuotas sin interés vs. Mercado Pago** (change `cuotas-en-el-formulario`, rebanada 6): con
  Mercado Pago activo y cuotas sin interés configuradas, la columna "Precio" del medio avisa (sin
  bloquear nada) si Mercado Pago cobra interés en esas cantidades con Visa, Mastercard, American
  Express, Naranja o Cabal; en ese caso hay que marcarlas "sin interés a cargo del vendedor" en el
  panel de Mercado Pago, o el cliente paga el interés encima. Consulta `/v1/payment_methods/installments`
  con `MP_PUBLIC_KEY` (clave pública, env del admin; ver `docs/DEPLOY.md`), timeout de 3 s y caché de
  5 min. Sin la variable, o si Mercado Pago no responde, no se muestra nada. Se compara a un monto de
  referencia (el mayor mínimo configurado, con piso de $100.000): si una cantidad no se ofrece a ese
  monto, tampoco se avisa. La cuenta sale de `clavesPublicasMP()` (hoy una sola), preparada para una
  cuenta por sucursal.
- **Modal Agregar / Editar medio** (change `modal-medios-pago`): título «Editar {nombre}» con el
  identificador debajo (solo editable al crear) y el interruptor «Activo» arriba a la derecha, visible
  en todas las pestañas. Pestañas del DS: **General** (nombre, instrucciones, etiquetas, retiro, envío
  y «Solo cuentas corrientes», este último solo en medios sin cobro en línea), **Precios** (solo al
  editar) y **Cuotas** (solo en medios con cobro en línea que no son Mercado Pago). Al guardar con
  errores salta a la pestaña del primer campo con error. En **Precios**, un medio común tiene un único
  selector «Lista de precios»; Mercado Pago y Payway con cobro en línea no tienen «lista del medio»:
  una fila por forma de pago con su casilla (ofrecerla) y su lista (obligatoria; la de referencia
  también se elige con su nombre). Al guardar, la lista del medio es la de crédito (si se ofrece) o la
  de la primera forma ofrecida (la de referencia = sin lista), y solo se guardan filas por forma para
  las formas ofrecidas cuya lista difiere de la del medio (`mapearListasDeFormas`). Luego «Mostrar el
  precio»: «Destacar en el catálogo» y «Destacar en la ficha», deshabilitados si todas las listas
  efectivas son la de referencia o el medio es solo para cuentas corrientes.
- **Medios del sistema** (migración `0077`): `mercadopago`, `payway`, `transferencia` y `efectivo`
  (`SLUGS_SISTEMA`) tienen identificador fijo: no se pueden crear con ese identificador («Ese
  identificador está reservado.», 400) ni eliminar (409; el botón Eliminar no se muestra), solo
  desactivar. La 0077 repone por tenant `transferencia` y `efectivo` si faltaban, **desactivados**
  (no aparecen solos en el checkout), sin tocar los existentes. Se aplica a mano antes del merge.
- **Sin medios aplicables** a la modalidad elegida, el pedido queda "a coordinar".
- **Solo cuentas corrientes** (change `listas-cuenta-corriente`, rebanada B, migración `0069`):
  `medios_pago_shop.audiencia` (`publico` por defecto, o `cuenta_corriente`). Al editar un medio, el
  switch "Solo cuentas corrientes" lo marca. A lo sumo UNO por tenant (índice único parcial), no
  puede ser de cobro en línea, ni destacado, ni ir en la ficha, y aplica a retiro y a envío (CHECK
  en la base y validación en usted en el admin). El público NO lo ve en el checkout, en "con medio"
  ni en la ficha, y `POST /api/pedidos` lo rechaza; lo usarán los clientes con cuenta corriente
  (rebanada D). El medio se identifica por esa columna, nunca por su nombre ni su slug. Con el medio
  inactivo, el pedido de una cuenta corriente queda "a coordinar". Drift solo en SQL: los dos CHECK
  (`medios_pago_shop_audiencia_chk`, `_audiencia_cc_chk`). Tras aplicar la migración, marcar el
  medio en esta pantalla (el "Mayorista" actual, renombrado "Efectivo o cheque").
- **Etiquetas** (change `chips-medios-pago`, migración `0071`): `medios_pago_shop.chips` (jsonb,
  `[]` por defecto, CHECK de array). Al agregar o editar un medio, el editor "Etiquetas" permite
  hasta 3, cada una con texto (1 a 30 caracteres, sin HTML) y tono (Destacado, Éxito, Informativo),
  con vista previa y orden. Se guardan junto con el medio y el Shop las muestra resaltadas sobre la
  opción de ese medio en el checkout (mismo aviso/revalidación que el resto de los datos del medio).
  La validación fina vive en `medios-pago-shop-chips.ts`; el Shop lee de forma tolerante.

## Cuentas bancarias del Shop

Pagos y cuotas → **Cuentas bancarias para transferencias** (admin o superadmin; un operador recibe
404). ABM de `public.cuentas_bancarias_shop` (migración 0055, change
`pago-transferencia-comprobante`, rebanada A). Las cuentas reales se cargan por esta pantalla:
nunca en el repo.

- **Campos**: alias, CBU (22 dígitos), banco, titular, CUIT (11 dígitos u omitido), sucursales,
  rango de monto, orden, activa y predeterminada. Único por tenant: el CBU.
- **Sucursales**: `todas_las_sucursales` es una elección EXPLÍCITA ("Todas las sucursales" o
  "Elegir sucursales"), nunca "lista vacía = todas". Con `true` aplica a cualquier pedido, también
  sin sucursal resoluble; con `false` exige al menos una sucursal de `sucursales` del tenant
  (`sucursal_slugs`, validadas al guardar; una sucursal dada de baja después simplemente no matchea).
  Lo hacen cumplir la validación (`cuentas-bancarias-shop-validacion.ts`) y dos CHECK.
- **Monto**: `monto_min` / `monto_max` inclusivos sobre el total con impuestos; vacío = sin límite;
  se rechaza min > max.
- **Resolución (la hace el Shop, rebanada B)**: entre las cuentas activas que cumplen sucursal y
  monto gana la de menor `orden`; la predeterminada compite como cualquiera y además es respaldo si
  ninguna cumple. A lo sumo UNA predeterminada por tenant (índice único parcial); marcar otra
  desmarca la anterior en la misma transacción; no se puede desactivar la predeterminada.
- **Aviso al Shop**: cada escritura llama a `pingShopRevalidarSucursales()` (best-effort).
- **Permisos**: `shop_app` solo lee, por columna (sin `created_at` ni `updated_at`); ver la tabla de
  [Permisos de `shop_app` sobre `public`](#espejo-de-contactos-de-alegra).
- **Migración**: se aplica a mano en prod ANTES de mergear. Reversa en el encabezado de
  `drizzle/0055_cuentas_bancarias_shop.sql`.

---

## Chat de la tienda (textos del asistente del Shop)

`/admin/chat-tienda` (grupo Datos, admin+): el texto del chat vacío y hasta 4 preguntas sugeridas
del asistente del Shop. Se guardan en `tenants.chat_empty_state` y `tenants.chat_suggestions`
(0078, `GET/PUT /api/admin/settings/chat-tienda`, validación en `src/lib/chat-tienda.ts`).

- **Vacíos = textos por defecto del Shop** (`apps/clientes/src/lib/chat-ia-textos.ts`), campo por campo.
- **Registro neutro**: se muestran en la UI del chat, que no usa usted ni vos (CLAUDE.md, excepción
  del asistente). La pantalla lo indica; no se valida.
- **Lectura del Shop**: `shop_app` tiene `SELECT` sólo de esas dos columnas (GRANT de la 0078) y las
  lee por request en `propsChatIa`: lo guardado se ve en la próxima página, sin avisarle al Shop.
  Contrato: `platform/contracts/crm-shop-base/v1/README.md`.

---

## Correo compartido (lectura)

Detrás del flag `correo` (Vercel Flags). Las casillas de Resend Inboxes son **solapas dentro de Mensajes** (`/admin/inbox`), junto a las de canal; `/admin/correo` solo redirige. Con el flag apagado Mensajes queda idéntico.

- **Acceso**: admin y superadmin ven todas las casillas activas; un operador, solo las que se le tildaron en "Administrar casillas" (botón junto a las solapas, solo admin+). Sin acceso, 404 idéntico al de una casilla inexistente.
- **Lectura**: carpetas Recibidos/Archivados/Spam/Enviados/Papelera, búsqueda por asunto, "Cargar más" por cursor. Cada cuerpo se pide al abrir el mensaje. Marcar leído/no leído y mover de carpeta (PATCH a Resend + espejo `correo_hilos`); "Eliminar" solo manda a la papelera.
- **HTML**: saneado en el servidor (`sanitize-html`) y mostrado en un iframe sandbox sin scripts, con CSP que bloquea imágenes remotas hasta "Mostrar imágenes".
- **Adjuntos**: `GET /api/admin/correo/adjuntos/[eid]/[aid]?casilla=&hilo=` verifica acceso y que el mensaje sea de esa casilla, y responde 302 a la URL firmada de Resend (no se persiste ni viaja en JSON). Tope 40 MB.
- **Badge**: `pending-counts` devuelve `correo` (no leídos de Recibidos de las casillas accesibles) y se suma al badge de Mensajes.

### Envío

Botones **Responder / Responder a todos / Reenviar** en la conversación y **Redactar** en la barra de la casilla (Dialog `Composer`). Texto plano (se envía también como html escapado), Para/CC/CCO, asunto y adjuntos.

- **Un solo camino**: `POST /api/admin/correo/enviar` arma todo con `src/lib/correo-compose.ts` (puro) y manda `POST https://api.resend.com/emails` con `from` forzado a la casilla autorizada (el del cliente se ignora). Responder agrega `In-Reply-To` y `References` = `message_id` del mensaje respondido (Resend lo suma al thread, Gmail lo hila); sin `message_id` se envía igual y se avisa. No se usa `/reply` ni drafts: descartan los adjuntos.
- **Destinatarios**: responder = `reply_to` o remitente; responder a todos = remitente + to + cc menos la propia casilla, sin duplicados (case-insensitive), máx. 50. Reenviar = vacío, con cabecera de cita y, si se tilda, los adjuntos originales (`download_url` firmada resuelta en el momento).
- **Adjuntos nuevos**: el navegador pide `POST /api/admin/correo/adjuntos/subida` y sube directo a R2 (`correo/tmp/{tenant}/{uuid}/{nombre}`, PUT prefirmado con tipo y tamaño en la firma); al enviar, el servidor verifica la key del tenant y el tamaño real (`head`) y pasa una URL GET de 15 min como `path`. Nada pasa por la función (límite de 4,5 MB de Vercel). Tope 40 MB por mail contando el base64 (x1,37); tipos ejecutables bloqueados. Los temporales caducan por la regla de ciclo de vida de 1 día del prefijo `correo/tmp/` del bucket.
- **Sin doble envío**: botón deshabilitado y envío único en el cliente + `Idempotency-Key` (estable por contenido) en Resend. Ante error, el borrador y los adjuntos se conservan.

## Precios online (listas por coeficiente)

Change `listas-precio-online`, rebanada B (migración `0064`). **Precio = costo sin IVA × coeficiente**, definido en el admin: Catálogo → solapa **Precios online**. Las listas de precio de Alegra nunca participan del cálculo (solo se muestran como referencia informativa, por cuenta, en la grilla). Desde la rebanada C (migración `0065`) el Shop SÍ los lee: la vista `catalog_products_shop` emite los precios online en la columna `precios_alegra`, y la tabla `lista_precio_condiciones` dice qué lista rige para cada medio de pago (y, desde la rebanada D, cada cantidad de cuotas). El enlace se cambia desde **Configuración → Medios de pago** y pasa por la vista previa y el historial de Precios online (tipo `condicion`, se puede revertir). Una lista enlazada a un medio no se puede eliminar. Un medio sin enlace usa la lista de referencia. Desde la migración `0076` (change `listas-por-forma-de-pago`) la condición de pago único tiene además `forma` (`credito`, `debito` o `cuenta_mp`; NULL = todas las formas): sirve para que Mercado Pago y Payway (este solo crédito y débito) tengan una lista distinta por forma de pago. Una fila con forma exige `cuotas` NULL (CHECK) y no es la lista del medio: las lecturas de pago único del admin filtran `forma IS NULL`. Se carga desde **Configuración → Medios de pago**, al editar Mercado Pago o Payway: la pestaña Precios muestra una fila por forma de pago (Payway nunca ofrece cuenta de Mercado Pago) con su casilla «ofrecer» y su selector de lista, siempre obligatorio. La lista del medio se deriva al guardar (la de crédito, o la de la primera forma ofrecida) y solo las formas ofrecidas con otra lista llevan fila propia; las demás filas se borran. Los cambios van en el mismo cambio de precios que la lista y las cuotas (vista previa, aplicar, historial); la clave del historial lleva la forma (`condicion:mercadopago:0:debito`) y revertir restaura solo esa fila. Asignar una lista a una forma no habilitada se rechaza («Habilite esa forma de pago en el medio antes de asignarle una lista.»); quitarla siempre se permite. **Advertencia de promoción:** este selector es el único modo de crear filas por forma, así que el PR de esta pantalla se promueve a `main` al final, después de las guardas de cobro y la exhibición del Shop; antes de eso, con filas cargadas habría un hueco de control. Desde la migración `0118` (change `credito-un-pago`) `forma` admite también `credito_1pago`: la lista del **crédito en 1 pago** de Mercado Pago, distinta de la de `credito`, que pasa a leerse como crédito en cuotas (y sigue siendo la base del medio). Sin fila `credito_1pago`, el 1 pago usa la lista de `credito` (como antes). Solo Mercado Pago («La forma Tarjeta de crédito en 1 pago solo aplica a Mercado Pago.») y solo con el crédito habilitado; al guardar el medio, la fila existe solo si su lista difiere de la de crédito en cuotas. Clave de historial `condicion:mercadopago:0:credito_1pago`. El detalle del pedido muestra la forma elegida «Tarjeta de crédito en 1 pago» (y «Tarjeta de crédito en cuotas» para `credito` cobrado en 2 o más cuotas); la revisión `forma_distinta` cubre también el desajuste de cuotas. En **Editar Mercado Pago → Precios**, la casilla «Tarjeta de crédito» habilita dos selectores: «Tarjeta de crédito en 1 pago» (con la opción «Igual que crédito en cuotas», que no deja fila propia) y «Tarjeta de crédito en cuotas» (también rige las cuotas sin interés que se muestran en el catálogo); Payway sigue con un solo selector de crédito. El editor carga la fila de 1 pago guardada, así que guardar el medio no la borra. La línea «En la tienda» del listado de medios espeja las cards del Shop (débito, crédito en 1 pago, crédito en cuotas, Mercado Pago). Esa rebanada (D) se promueve a `main` al final.

- **Cálculo en SQL**: `calcular_precios_online(tenant, ids)` (no escribe) y `aplicar_precios_online(tenant, ids, modo)` (escribe solo lo que difiere; modo `config` o `costo`). Neto, `round` half-up a 2 decimales sobre `costo_aplicado`. Precedencia: override de marca > override de categoría (la más profunda entre la categoría del producto y sus ancestros; empate = mayor coeficiente) > general de la lista. Sin costo no hay precio (nunca 0). El oráculo en TypeScript (`lib/precios-online-oraculo.ts`) solo lo usan los tests.
- **Listas y ajustes**: tablas `listas_precio_online` (coeficiente ≥ 1; una sola referencia activa por tenant) y `lista_precio_overrides`. Resultado materializado en `catalog_products.precios_online` (+ `precio_online_ref`).
- **Selección masiva de productos y porcentajes por lista** (change `listas-alegra-desde-costo`, R5; migración `0103`, que sólo amplía el CHECK de tipos del historial con `ajuste_lote`): en la solapa **Productos** cada fila tiene una casilla; «Seleccionar esta página» marca la página y «Seleccionar los N resultados» trae los ids de todo el filtro (marca, categoría, estado, texto; `GET /api/admin/catalogo/precios-online?modo=ids`, tope 2000 con el total real). La barra «N seleccionados» abre **Ajustar porcentajes**: una fila por lista activa con el coeficiente nuevo (vacío = sin cambio, mayor o igual a 1, hasta 4 decimales) o «Volver al porcentaje de la marca» (borra el ajuste por producto). Es la op `ajusteProductos` (hasta 2000 productos y 12 listas), que escribe overrides de producto en bloque, pasa por la vista previa de siempre y deja UNA sola entrada de historial `ajuste_lote` (`lote:<uuid>`) que se revierte en un paso (`restaurarAjustes`); si algún override del lote cambió después, revertir da 409 `choque` con el detalle. Productos o listas de otro tenant se rechazan. El ajuste por producto del «Nuevo ajuste» de Listas queda para pocos productos.
- **Cambios controlados**: todo cambio pasa por `POST /api/admin/precios-online/previsualizar` (transacción + ROLLBACK) y `.../aplicar` (versión + huella; 409 si la previa quedó vieja). Si alguna variación entre el precio online anterior y el nuevo SUPERA el umbral de confirmación (20 %, configurable) se exige `confirmaExtra`. Historial inmutable y revertir (solo la última entrada vigente de cada objeto).
- **Retención por costo**: la sync y el webhook (`catalog-products-repo`) recalculan por ítem; si el costo varía más que el umbral de retención (10 %, configurable) el precio vigente se mantiene y el cambio queda en `precios_online_retenciones` hasta que un admin lo apruebe o rechace. Ambos umbrales actúan solo al SUPERAR el número.
- **Alertas**: sin costo, sin precio online, nuevos sin revisar (sin overlay = ocultos) y retenidos.
- **Script**: `npx tsx scripts/recalcular-precios-online.ts --tenant <id>` es un ensayo (se deshace) que mide el UPDATE masivo; `--ejecutar` escribe.
- Las rutas son `requireAdminPlus` (operator → 404) y filtran por el tenant del guard.
- **Listas privadas y enlace con la lista de Alegra** (change `listas-cuenta-corriente`, rebanada A, migración `0068`): una lista puede marcarse **privada** (Listas → Hacer privada, o al crearla). Una privada no puede ser la referencia ni tener condiciones de medio de pago (CHECK + trigger; el admin lo avisa en usted), y no se ofrece en Medios de pago. Sus precios se materializan SOLO en `catalog_products.precios_online_privados`; `precios_online` (y por lo tanto la vista pública `catalog_products_shop`) nunca los contiene. El Shop los lee únicamente por la vista `catalog_products_shop_privados` (tenant, ítem activo, lista, precio) y el enlace por `lista_precio_alegra_mapeo_shop`; `shop_app` no tiene SELECT sobre `catalog_products`, `listas_precio_online` ni el enlace crudo (tests de GRANTs anti-fuga). El enlace "Corresponde a la lista de Alegra" (`lista_precio_alegra_mapeo`) es por cuenta de Alegra, único por (tenant, cuenta, lista de Alegra) y solo admite listas privadas; pasa por la vista previa y el historial (tipo `mapeo`, revertible). Volver pública una lista, o eliminarla, quita sus enlaces (quedan auditados). **Fuente de las listas de Alegra**: no hay una tabla de listas de Alegra (`price_lists` es de las planillas Excel y no es por cuenta), así que el selector sale de los valores distintos de `alegra_contacts.price_list_id` de los contactos activos de cada cuenta (más los enlaces ya cargados). Un enlace no cambia ningún precio; marcar una lista privada o pública reescribe `precios_online` y `precios_online_privados` en el mismo recálculo. Tras desplegar la 0068 hay que correr un recálculo masivo (`aplicar_precios_online(<tenant>, NULL, 'config')`, o aplicar cualquier cambio de Listas) para poblar los precios privados.

## Campañas de precios

Spec `docs/superpowers/specs/2026-10-28-campanias-precios-design.md` (migración `0095`). Catálogo → solapa **Campañas**. Una campaña es un **% de descuento con nombre y ventana horaria** (hora de Argentina, fin exclusivo) que se aplica ENCIMA del precio online normal, sin modificarlo: se activa y termina sola por fecha y no hay nada que deshacer. Reemplaza el uso de los ajustes de Precios online para promociones (los ajustes quedan para márgenes permanentes).

- **Reglas**: por producto (alcanza a todo el modelo, `coalesce(grupo_id, alegra_id)`), marca (normalizada) o categoría (la del overlay del ancla del modelo y sus ancestros; la más profunda gana). Precedencia producto > marca > categoría; un % de 0 excluye. `pct` entero 0..90, el mismo para todas las listas públicas. Una regla de producto puede llevar un **límite de unidades** (lo cuenta y lo aplica el Shop por `campania_regla_id`; el id de la regla se conserva entre ediciones).
- **Cálculo en SQL**: `calcular_campanias_online(tenant, ids)` (qué regla alcanza a cada producto; oráculo en `src/lib/campanias-oraculo.ts`) y `aplicar_campanias_online(tenant, ids)`, que materializa `catalog_products.campanias_online`: `[{id, reglaId, inicio, fin, pct, unidades, minimo, precios:[{idPriceList, price}]}]` con el precio de campaña de cada lista PÚBLICA (neto, `round` al centavo). `aplicar_precios_online` la llama al final (sync de costos y ajustes la mantienen al día); también la recalculan el cambio de categoría (ficha y masiva) y el de grupo de variantes.
- **Estados** (derivados de las fechas): Programada → Activa → Terminada. Editar: programada o activa (una activa no mueve su inicio). Terminar ahora: activa (fin = ahora). Eliminar: programada. Dos campañas del mismo tenant no pueden superponerse (contiguas sí). Las terminadas hace menos de 24 h siguen materializadas (ventana de pago de un pedido pendiente).
- **Vista previa obligatoria**: `POST /api/admin/campanias/previsualizar` (transacción + ROLLBACK) da los productos alcanzados, una muestra normal → campaña por lista, cuántos quedarían **por debajo del costo** (avisa y pide confirmar, no bloquea) y el choque de fechas (bloquea).
- **Descuento por cantidad** (migración `0109`): cada regla, de cualquier tipo, puede llevar **A partir de N** unidades (`campania_reglas.minimo_unidades`, entero de 2 a 999; nunca junto con el límite de unidades). Viaja como `minimo` en `campanias_online`. El Shop lo aplica sólo en el carrito y el pedido: rige cuando la suma de las unidades del carrito alcanzadas por esa regla (las variantes del modelo y los productos de la marca o la categoría) llega a N, y entonces se aplica a todas esas unidades. Con menos unidades se cobra el precio normal y la línea avisa cuántas faltan. Catálogo y ficha muestran el precio de 1 unidad con el aviso «−X % llevando N». El producto aparece en «Solo ofertas», pero no se ordena ni se filtra por precio de campaña. Si el mínimo se alcanza, le gana a una campaña anterior de menor %. No se le anuncia a una cuenta con lista privada. Los cupones se aplican debajo del mínimo y no se suman una vez que se alcanza. El precio web del carrito guardado del CRM (`carritos-repo`) muestra el de 1 unidad.
- **Historial**: cada guardado deja una entrada `tipo = 'campania'` en `precios_online_cambios` (no se revierte desde Precios online). La grilla de Precios online marca "En campaña: <etiqueta>" en los productos con una campaña activa.
- **Shop**: lee `campanias_online` por `catalog_products_shop` (última columna) y las ventanas por la vista `campanias_shop`. Cada guardado avisa al Shop (`avisarShop`).
- Rutas `requireAdminPlus` (operator → 404) filtradas por el tenant del guard: `GET|POST /api/admin/campanias`, `GET|PUT|DELETE /api/admin/campanias/[id]`, `POST /api/admin/campanias/[id]/terminar`, `POST /api/admin/campanias/previsualizar`.

## Cupones de descuento

Spec `docs/superpowers/specs/2026-11-01-cupones-design.md` (migración `0097` del CRM y `0042` del Shop). Catálogo → solapa **Cupones**, mismo permiso que Campañas (`requireAdminPlus`). Pensado para la pauta de Instagram: descuento en la primera compra a cambio de seguir la cuenta, con un código único que emite un bot de DM.

- **Promoción y código**: la promoción es la regla (`cupon_promociones`); el código es lo que tipea el comprador (`cupon_codigos`, `codigo_norm` = mayúsculas y sólo `[A-Z0-9]`, único por tenant: "luz 7kq2m" y "LUZ-7KQ2M" son el mismo). **Genérica**: un código elegido a mano para muchos (1 uso por cuenta). **Códigos únicos**: `<PREFIJO>-` + 5 caracteres sin ambiguos, de un solo uso, por lote (CSV, hasta 500) o por el bot; pueden vencer a los N días de emitidos.
- **Beneficio**: % entero 1..50 y/o envío gratis (opcionalmente sólo en algunas provincias, claves de `claveProvincia`). El % se aplica sobre el unitario de la lista que rija la elección del comprador y no se suma a líneas con precio de campaña; el envío gratis es independiente.
- **Condiciones**: vigencia (hora de Argentina, fin exclusivo), sólo primera compra (por defecto; pedidos de la tienda pagados o avanzados, por cuenta o email), compra mínima con IVA sobre todo el carrito a la lista general, límite total de canjes, y restricción por medios (slugs de `medios_pago_shop` públicos, más la casilla fija **A coordinar** = `a_coordinar`, que no es una fila), formas (crédito, débito, cuenta de Mercado Pago) y cuotas sin interés (por defecto sólo 1 pago).
- **Estados**: Programada / Activa / Pausada / Terminada (fechas y `activa`). Con canjes no se cambia el tipo ni el % ni se elimina; sí el fin, el límite, las condiciones y la pausa. Pausar afecta canjes nuevos: los pedidos ya creados conservan su descuento.
- **Canjes** (`shop.cupon_canjes`, del Shop): una fila por pedido con cupón, sin columna de estado. El estado se calcula desde el pedido con el mismo criterio que la reserva de stock: **Canjeado** (pagado o avanzado), **Reservado** (pendiente con la reserva vigente), **Liberado** (cancelado o vencido: el código vuelve a servir). "Canje duplicado" = dos pedidos canjeados con el mismo código único (pago tardío de un pedido liberado). El listado muestra canjes canjeados y el descuento otorgado; el botón **Canjes** de cada fila abre el detalle con link al pedido.
- **Detalle del pedido**: la línea "Cupón LUZ-7KQ2M (10 %) (incluido)" con el descuento (ya dentro de los unitarios: factura y cobro no cambian) y "Envío gratis por cupón" en el costo de envío.
- **Historial**: cada alta, edición, pausa, baja, lote y token deja una entrada `tipo = 'cupon'` en `precios_online_cambios`.
- **Rutas** `requireAdminPlus` (operator → 404): `GET|POST /api/admin/cupones`, `GET|PUT|PATCH|DELETE /api/admin/cupones/[id]` (el GET suma los canjes), `POST /api/admin/cupones/[id]/lote` (CSV), `POST|DELETE /api/admin/cupones/[id]/token`.

### Endpoint del bot de Instagram

`POST /api/integraciones/cupones/emitir` — lo llama el bot de DM (ManyChat u otro) DESPUÉS de verificar que la persona sigue la cuenta; la plataforma no verifica el seguimiento.

- **Token**: en la solapa Cupones, sobre una promoción de códigos únicos → **Generar token**. Se muestra una sola vez (cópielo en la configuración del bot); la base guarda sólo su sha256. **Regenerar** lo reemplaza y **Revocar** lo anula. El token identifica tenant y promoción: el bot no elige la promoción, y el host del pedido tiene que ser el del tenant.
- **Pedido**: `Authorization: Bearer <token>`, body `{ "referencia": "<id del contacto en el bot>" }` (1..128). **Respuesta 200**: `{ codigo, link, venceEn, nuevo }`; `link` = URL pública de la tienda del tenant con `?cupon=`. La misma referencia recibe siempre el mismo código (`nuevo: false`), aunque ya esté usado o la promoción esté pausada.
- **Errores**: 401 token inválido o revocado; 400 sin referencia; 409 `promocion_inactiva` (pausada, vencida o sin empezar) o `limite_alcanzado` (con límite de canjes, se emiten hasta límite × 3 códigos); 429 (60 por minuto por token). Log de una línea sin la referencia.

## Envío en el día (zonas con tarifa)

Change `envio-por-zona-con-tarifa`, rebanada A (migración `0101` del CRM). Admin → **Envíos** → tarjeta **Envío en el día**. Rige para los pedidos NUEVOS; el Shop lo ofrece cuando el método está activo y el flag `envio-por-zona` del Shop está encendido (las rebanadas del Shop llegan después: hoy sólo se configura).

- **Zonas dibujadas en un mapa** (Leaflet + Geoman, mosaicos de OpenStreetMap): cada zona tiene nombre, precio FINAL con IVA, orden y estado, y un `MultiPolygon` GeoJSON `[lon, lat]` guardado como `jsonb` (sin PostGIS). Límites: 20 polígonos y 1000 vértices por zona, dentro de la caja de Argentina, sin autointersección. Si dos zonas se pisan, gana la de menor `orden` y el guardado avisa. Se puede importar/exportar GeoJSON.
- **Respaldo opcional** por localidad (Georef, por id) o código postal, para zonas que son una localidad entera. Prioridad al resolver: polígono (con coordenadas verificadas) > código postal > localidad. Sin zona = "costo a coordinar".
- **Datos del método**: provincia, sucursal de origen (sólo aplica si todos los productos salen de ella), días lun–vie, hora de corte y margen (estricto: se entrega el mismo día si la confirmación es anterior a `corte − margen`), promesa, aviso de feriados, "el envío gratis aplica a este método" (por defecto NO: ni la regla de la tienda ni un cupón de envío gratis anulan la tarifa) e ítem de Alegra + IVA del servicio "Envío" (obligatorio para activar: CHECK en la base).
- **Localidades que atiende**: abreviaturas ("mdp") para el buscador de la tienda; el servidor completa el centro (Georef) y el rectángulo (Nominatim, best-effort) al guardar, para anticipar "desde $X".
- **Prueba de dirección**: busca una dirección (proxy `GET /api/admin/envios/direcciones`, Nominatim acotado a la localidad), la dibuja en el mapa y muestra zona, regla, precio, promesa y fecha con las MISMAS funciones del Shop (`resolverZona`, `estimarPorLocalidad`, `fechaEntrega`); también modo "solo localidad". `POST /api/admin/envios/probar` prueba el método guardado o el borrador del formulario.
- **Módulos puros duplicados** en las dos apps (`geo-poligono`, `envio-zona`, `entrega-fecha`, `texto-clave`) con el mismo fixture `src/lib/__fixtures__/envio-zona-casos.json` (idéntico en `apps/clientes`).
- **Rutas** (`requireSeccion(req, "envios")`, sección Envíos; tenant del guard): `GET|POST /api/admin/metodos-envio`, `PUT|DELETE /api/admin/metodos-envio/[id]` (PUT guarda el método COMPLETO en una transacción; DELETE sólo si está inactivo). Cada guardado avisa al Shop (`pingShopRevalidarSucursales`).
- **Contrato con el Shop**: `shop_app` sólo LEE `metodos_envio`, `metodos_envio_zonas`, `metodos_envio_zona_entradas` y `metodos_envio_localidades` (GRANT en la 0101); el Shop las declara en `apps/clientes/src/db/crm.ts` y `__fixtures__/crm-contrato.json`.
- **CSP**: `/admin/envios` admite `img-src https://tile.openstreetmap.org` (la CSP sigue en Report-Only).

## Mostrador (consulta en el local)

`/admin/mostrador`: precio, stock y ficha de los productos de una sucursal, desde el celular o la
computadora, y pedidos para la caja. En Alegra sólo escribe códigos de barras y clientes nuevos; no emite
comprobantes.

- **Quién entra**: usuarios con la sección «Mostrador». Requiere una configuración
  activa en Sucursales (ahí se enciende y se apaga, sin deploy), donde se elige qué lista de Alegra es la de lista, la de
  transferencia o débito, la de efectivo y la mayorista.
- **Búsqueda**: nombre, marca, código, características y código de barras exacto; palabras en cualquier
  orden, sin tildes, con sinónimos del rubro (`lib/mostrador/busqueda.ts`). Enter con un solo resultado
  abre la ficha, como lo hace un lector USB.
- **Catálogo** (`?ver=catalogo`): para mostrarle opciones al cliente, con fotos. Lista los ítems vendibles de
  la cuenta de Alegra de la sucursal, **publicados o no** en la tienda online; las categorías son las de la
  tienda. Antes de escribir nada, Buscar muestra las principales y, de a una, sus subcategorías; «Sin
  categoría» reúne lo que todavía no se clasificó. Desde una búsqueda se pasa con «Ver con fotos y filtros».
  Filtra por tipo, stock, exterior, colocación, características (solar, con sensor, dimerizable, recargable,
  smart…; elegir dos pide las dos), precio de lista, luz, potencia, zócalo, tensión, protección, datos
  eléctricos, medidas, color y marca: sólo se ofrecen los que sirven para lo que se está viendo, y cada
  opción dice cuántos quedan (`lib/mostrador/catalogo.ts`, `catalogo-repo.ts`). Donde falta el dato, la
  colocación sale de la categoría y las características, del nombre; «Para exterior» es IP54 o más, una
  categoría de exterior o de faroles, o que lo diga el nombre. Se ordena por stock (primero lo que hay, y
  dentro de eso lo que tiene foto), precio o nombre. Los productos se cargan solos al desplazarse, hasta
  2.000; al volver de Pedido o Caja sigue en el mismo lugar. Los filtros viajan en la dirección.
- **Precios**: con IVA. A la vista, lista y transferencia o débito; las cuatro, en «Ver listas de precios».
- **Fotos y videos**: la ficha muestra todas las fotos del producto y después sus videos de YouTube (los que
  se cargan en Catálogo), con el dedo, las flechas o el teclado, y a pantalla completa para mostrárselos al
  cliente. El video se pide recién al tocarlo; la CSP de `/admin/mostrador` admite `youtube-nocookie.com`.
- **Ficha**: nombres y descripciones en MAYÚSCULAS se muestran en formato oración (`lib/formato-nombre.ts`,
  copia del Shop). La descripción se parte en párrafos, listas y filas «dato: valor», y las
  características llevan su unidad (`lib/mostrador/ficha-textos.ts`). Sólo cambia cómo se ve, no el dato.
- **Escanear** (celular y tablet): lee con la cámara códigos de barras y los QR de las etiquetas
  (`<tienda>/producto/<id>`), sólo lo que entra en el visor. `GET /api/admin/mostrador/codigo` busca
  coincidencias exactas: QR → código de barras de Alegra → referencia → referencia sin el sufijo de marca;
  con varios productos se elige uno. Usa el lector del navegador y, donde no hay (iPhone), zxing. La cámara
  está habilitada sólo en `/admin/mostrador` (`Permissions-Policy`): si se entró al CRM por otra sección, al
  tocar «Escanear» la página se vuelve a cargar una vez.
- **Asociar y corregir códigos**: un código que no abre ningún producto se puede asociar a uno, y la ficha
  abierta por un código permite corregirlo o quitárselo. Se guarda al instante en `mostrador_codigos`, con
  quién y cuándo; la fila vigente manda sobre Alegra y sobre la referencia, y un producto puede tener
  varios códigos. Después se lleva a Alegra (`lib/mostrador/codigos-alegra.ts`), sólo en producción y sólo
  en la cuenta secundaria de la sucursal: se saca del producto equivocado y se pone en el correcto si no
  tiene otro. No se cargan los de bultos ni los de variantes y kits; valen igual en el Mostrador. Si
  Alegra no responde, se reintenta con la próxima asociación.
- **Pedido** (`?v=pedido`): el cliente y el total van arriba y los productos abajo. Se arma en el dispositivo (`localStorage`, uno por sucursal) y se guarda solo en
  el servidor un momento después de cada cambio (tabla `mostrador_pedidos`), con número desde el primer
  producto y los precios que lee el servidor. Sin conexión se sigue armando y se guarda al volver. Se puede compartir como texto por WhatsApp u otra app: nunca lleva el precio
  mayorista. Sin cliente, en la caja se identifica por el número. Efectivo y mayorista se ven con «Ver
  listas de precios» y se vuelven a ocultar; si uno es el elegido, queda a la vista como total.
- **Pedidos compartidos**: todos los vendedores de la sucursal ven los pedidos abiertos en la solapa Pedido,
  con quién los empezó y quién los tiene. «Dejar en espera» lo libera para que lo siga cualquiera; también
  se puede seguir uno que tiene otro, confirmándolo. Lo arma un solo dispositivo por vez (`toma`): el
  anterior deja de poder cambiarlo y avisa quién lo tiene. Al seguir otro, el que se estaba armando queda en
  espera. La caja no ve los abiertos; «Modificar» desde la caja lo saca de ahí hasta que se lo envíe de
  nuevo, y conserva su lugar en la fila. Uno sin cambios por 7 días deja de listarse. La sincronización
  está en `components/admin/mostrador/sesion.ts`.
- **Detalle desde el pedido y la caja**: tocar el nombre de un producto abre su ficha encima (`?p=<id>`);
  «Atrás» vuelve al mismo renglón, sin perder lo elegido.
- **Cliente** (opcional, `?cliente=1`): lo pone el vendedor en el pedido o el cajero en la caja. Una sola
  casilla busca por nombre, CUIT, DNI, teléfono o correo entre los clientes activos de la cuenta de Alegra
  de la sucursal (espejo `alegra_contacts`) y los creados en el Mostrador; vacía, muestra los últimos
  usados. «Buscar en Alegra» consulta en vivo y suma lo que encuentre al espejo. Para crear uno alcanza con
  el nombre; con CUIT se pide además la condición frente al IVA, y un documento repetido ofrece el cliente
  que ya existe. Se guarda al instante en `mostrador_clientes` y después se lleva a Alegra
  (`lib/mostrador/clientes-alegra.ts`), sólo en producción y sólo en la cuenta secundaria: si Alegra no
  responde se reintenta con la próxima búsqueda o alta, y si lo rechaza queda avisado en el pedido. Nada
  de esto frena la venta. El pedido guarda una copia de los datos del cliente.
- **Caja** (`?v=caja`): los pedidos por cobrar, con el código de cada producto para copiar o leer de la
  pantalla (Code128), y el total de cada lista. «Marcar como cobrado» sólo lo saca de la lista: el cobro
  y la factura se hacen en Alegra. Un pedido que cambió no se puede cobrar sin volver a verlo (`version`).
- **Catálogo por líneas** (Led Premium, Skyline…): a pantalla completa, para mostrárselo al cliente en
  una tablet (`?ver=linea&linea=<slug>`; `components/admin/mostrador/lineas/`). Muestra ambientes u obras
  con luces que se encienden, se atenúan y cambian de tono o de color, los productos con su ficha y,
  si la línea lo trae, un armador de rieles en 3D que calcula fuente, uniones y total. Sólo muestra el
  precio de lista y agrega al mismo pedido. Sin WebGL queda la foto; con «reducir movimiento» no hay
  animaciones.
  - Todo lo que se ve son datos (`Linea` en `lib/mostrador/lineas.ts`), guardados en `mostrador_lineas`;
    los medios van al bucket público con el hash en el nombre. Precio y stock se leen del catálogo.
  - **Sumar una línea**: una carpeta fuera del repo con `linea.json` y sus archivos, y
    `scripts/cargar-linea.ts --tenant <id> --carpeta <ruta>` (sin `--aplicar` sólo valida; `--orden` fija
    su lugar y `--apagada` la carga sin mostrarla). Los productos se nombran por código, porque el id
    cambia de una base a otra; si se unifican o se dan de baja productos, se vuelve a correr. Escenas, luces, opciones y armador son optativos: una
    línea de herramientas puede tener sólo portada, grupos y productos.
  - **Luces de una foto**: la foto encendida, la misma de noche y máscaras (un canal de color por zona,
    hasta 6). `lineas/motorLuz.ts` las suma en la placa de video.
  - **Ambientes**: la foto se ve entera (`lineas/encuadre.ts`), con el texto al costado o debajo según la
    pantalla; «Ver sólo la foto» esconde los detalles.
  - **Armador** (`lineas/riel/`): cada luz tiene su propio haz (`haces.ts`), sin juntar las parecidas, para
    que al inclinar una no se mueva la de al lado. El ambiente y el día o la noche se eligen fuera del
    panel del riel. Desde la lista se abre, se ajusta o se quita cada artefacto.
  - **Líneas y fuentes** (`lib/mostrador/riel.ts`): el tope de 200 W es del riel, no de la fuente. Al
    pasarlo no se suma otra fuente a la misma línea: se separa en líneas independientes, cada una con su
    fuente, y se marca dónde se corta.
  - **Modelo 3D en la ficha** (`riel/visor3d.ts`, `riel/Modelo3D.tsx`): las piezas que el armador sabe
    dibujar se pueden girar, encender e inclinar («3D») y ver aplicadas en un ambiente («En uso»). Las
    demás muestran sólo fotos.
  - **Foto del cliente** (`lib/mostrador/foto.ts`, `riel/escenaFoto.ts`, `riel/FotoAmbiente.tsx`): el riel se
    arma sobre una foto del ambiente. Se marcan las cuatro esquinas del fondo, un punto en cada borde del
    techo y la altura; de ahí se despeja desde dónde se sacó la foto y cuánto mide el ambiente, para que el
    riel, las piezas y la luz queden a escala. Tocar el riel suma una luz, arrastrarlo lo mueve por el techo
    y, con una luz elegida, tocar la foto la apunta ahí. Los muebles se rodean con el dedo para que la luz
    les caiga a su altura. Lista, precios y pedido son los del armador. La foto queda en la memoria del
    dispositivo: no se sube ni se guarda. Es una vista aproximada, no un cálculo de iluminación, y pide un
    ambiente rectangular con las dos esquinas del fondo a la vista.
- **Costos**: la API (`/api/admin/mostrador/*`) no los devuelve nunca, tampoco a un administrador.

## Etiquetas (impresión por USB)

`/admin/etiquetas` (grupo Datos, admin+; operador → 404) imprime etiquetas en la impresora térmica TSPL (VID `0x0416`, PID `0x5011`) **desde el navegador, por WebUSB**: el servidor sólo entrega datos y el TSPL se arma y se envía en el cliente (`src/lib/etiquetas/`). Change `etiquetas-desde-crm`; los scripts de `scripts/etiquetas/` siguen funcionando como alternativa.

- **Tipos**: código de barras 29x20 (rollo chico, 3 por fila, Code128 de la referencia con `BAR`/`TEXT`, tandas de 10 filas) y QR 6 por hoja (rollo grande 100x150, GAP 3 mm, DENSITY 10; hoja de 800x1200 dibujada en canvas y enviada como `BITMAP`, un trabajo por hoja). El QR lleva a `<URL pública del Shop>/producto/<alegraId>`; sin URL de Shop el tipo QR queda bloqueado.
- **Productos**: búsqueda por nombre o código y "Agregar todos los de la marca" (hasta 1000, con aviso) sobre `GET /api/admin/catalogo/productos` (`alegra=active`, `marca` sin distinguir mayúsculas). Un modelo se agrega por variante. Los productos sin referencia se omiten en el 29x20 y se listan al imprimir.
- **Cantidades**: a mano (1 a 999) o "Usar stock de sucursal" (stock redondeado; 0, negativo o sin dato cuenta 1 y se marca). Sólo se ofrecen las sucursales activas del tenant.
- **Vista previa** con las mismas funciones que arman lo que se envía; **confirmación obligatoria del rollo** antes de cada impresión.
- **Datos**: `GET /api/admin/etiquetas/contexto` (admin+, tenant del guard) → `{ tenant:{nombre, rubro, logoPath, shopUrl|null}, sucursales, marcas }`.
- **Requisitos del puesto**: Chrome o Edge de escritorio, conexión segura (HTTPS o `localhost`). En Windows la impresora necesita el controlador WinUSB (Zadig). En macOS, si aparece "No se pudo acceder a la impresora", quitarla de Ajustes → Impresoras y escáneres para que CUPS no la tenga tomada (en la prueba con Chrome de macOS no hizo falta).

## Base de datos

DB propia del CRM (Postgres). Schema en **`src/db/schema.ts`** (Drizzle):

| Tabla | Descripción |
|---|---|
| `tenants` | Config por tenant (reemplaza las env vars `{PREFIX}_*`) |
| `client_commercial_conditions` | Condiciones comerciales por cliente (unique en tenant+cliente) |
| `notification_rules` | Reglas de notificación por tenant (días antes/después, canales) |
| `notification_log` | Historial de notificaciones; dedup por unique index; columna `read_at` |
| `payment_receipts` | Comprobantes de pago informados desde el portal: metadatos, máquina de estados y resultado del mail (el archivo vive en R2) |
| `alegra_contacts` | Espejo de contactos de Alegra (ver [Espejo de contactos](#espejo-de-contactos-de-alegra)); el Shop lee la vista `alegra_contacts_shop` |
| `alegra_contacts_sync_log` | Bitácora de la sync de contactos (estado, conteos, requests) |
| `alegra_item_refresh` | Cola de ítems a re-leer de Alegra por avisos de stock (ver [Stock casi en tiempo real](#stock-casi-en-tiempo-real-webhooks-de-alegra)); los ítems de una cuenta secundaria llevan el id `<slug>:<id>` |
| `pedido_factura_cuenta` | Cuenta de Alegra elegida por el operador (con auditoría) y con la que se facturó cada pedido, y `factura_cruzada` (ver [Cuenta que factura](#cuenta-que-factura-cada-pedido-multicuenta)) |
| `mostrador_clientes` | Clientes creados desde el Mostrador, con su estado en Alegra (ver [Mostrador](#mostrador-consulta-en-el-local)) |
| `mostrador_codigos` | De qué producto es cada código de barras asociado desde el Mostrador, con su historia (ver [Mostrador](#mostrador-consulta-en-el-local)) |
| `mostrador_lineas` | Catálogos por línea del Mostrador: textos, medios, escenas y luces, sin precios (ver [Mostrador](#mostrador-consulta-en-el-local)) |
| `mostrador_pedidos` | Pedidos armados en el Mostrador para la caja, con foto de códigos y precios (ver [Mostrador](#mostrador-consulta-en-el-local)) |
| `alegra_documento_items` | Índice factura/compra → ids de ítems del último aviso (sin datos del documento) |
| `alegra_stock_drenaje` | Lease del drenador de stock por tenant y último drenaje |
| `alegra_webhook_avisos` | Avisos de stock recibidos por tenant, día y evento |

- **`src/db/index.ts`** — singleton de conexión (`prepare: false` para Neon/pgbouncer).
- **`src/db/migrate.ts`** — aplica migraciones de `drizzle/`.
- **`src/db/seed.ts`** — seed idempotente (tenant central-led, condiciones CLI001, reglas default).

---

## Feature flags

**`src/lib/flags.ts`** (Vercel Flags). Flag actual:

- **`ai-chat-enabled`** (default `false`) — muestra la burbuja del chat de soporte.
  En dev se controla por env `AI_CHAT_ENABLED=true`.

---

## Referencia de endpoints

| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| POST | `/api/auth/send-code` | — | Genera y "envía" el OTP |
| POST | `/api/auth/verify-code` | OTP cookie | Valida OTP y crea sesión |
| POST | `/api/auth/logout` | sesión | Cierra sesión |
| GET | `/api/notifications/log` | sesión | Historial de notificaciones |
| PATCH | `/api/notifications/log` | sesión | Marca leídas (`ids` o `all`) |
| POST | `/api/notifications/send` | `CRON_SECRET` | Disparo manual del gestor de cobranza |
| POST/GET | `/api/cron/notifications` | `CRON_SECRET` | Disparo automático (Vercel Cron) |
| POST/GET | `/api/cron/alegra-sync` | `CRON_SECRET` | Sync del catálogo por tramos (botón del admin / a mano; `?tenant=` opcional; `?aceptar_baja=1` sólo con tenant, ver [Sync incompleta](#sync-incompleta)) |
| POST | `/api/cron/alegra-sync/post-sync` | `CRON_SECRET` | Aviso al Shop tras la sync del runner (`?tenant=` obligatorio) |
| POST/GET | `/api/cron/alegra-contactos-sync` | `CRON_SECRET` | Sync del espejo de contactos (`?tenant=` y `?cuenta=<slug>` opcionales, `?trigger=manual`) |
| POST/GET | `/api/webhooks/alegra/contactos/<tenant>/<evento>/<token>` | token HMAC (`ALEGRA_WEBHOOK_SECRET`) | Avisos de contactos de Alegra → espejo (GET solo verifica la URL) |
| POST/GET | `/api/webhooks/alegra/contactos-cuenta/<cuentaId>/<evento>/<token>` | token HMAC del uuid de la cuenta | Avisos de contactos de una cuenta secundaria → su fila del espejo |
| POST/GET | `/api/cron/alegra-stock-drenar` | `CRON_SECRET` | Drena la cola de re-lectura de stock (`?tenant=` opcional) |
| POST/GET | `/api/webhooks/alegra/stock/<tenant>/<evento>/<token>` | token HMAC (`ALEGRA_WEBHOOK_SECRET`) | Avisos de facturas, compras e ítems → cola de re-lectura (GET solo verifica la URL) |
| POST | `/api/ai-token` | sesión | Token de sesión para el chat IA |
| GET | `/api/agent/invoices` | agent token | Facturas (para el agente) |
| GET | `/api/agent/payments` | agent token | Pagos (para el agente) |
| GET | `/api/agent/account-balance` | agent token | Saldo (para el agente) |
| GET/POST | `/api/agent/contacts` | `INTERNAL_SECRET` | Busca clientes en el espejo de contactos (`?q=` o `?phone=`) / crea uno en Alegra. Sólo server-to-server: el `crm_token` no sirve (opera sobre cualquier contacto del tenant) |
| POST | `/api/agent/quotes` | `INTERNAL_SECRET` | Crea una cotización en Alegra (ídem: `contact_id` arbitrario) |
| GET | `/api/agent/quotes` | `INTERNAL_SECRET` | Cotizaciones de un contacto (`?contact_id=`) |
| GET | `/api/agent/sales-config` | `INTERNAL_SECRET` | Listas de precio, condiciones de pago, vendedores, impuestos, monedas + link del shop. Sólo server-to-server: el `crm_token` no sirve (expone vendedores y listas internas de la cuenta) |
| POST | `/api/portal/comprobantes` | sesión portal | Informar pago: valida, rate limit y URL PUT prefirmada para R2 |
| POST | `/api/portal/comprobantes/{id}/confirm` | sesión portal | Verifica el archivo en R2 (tipo/tamaño/sha256) y publica el comprobante |
| GET | `/api/admin/comprobantes` | admin | Lista de comprobantes (status, paginado; sin URLs firmadas) |
| GET/PATCH | `/api/admin/comprobantes/{id}` | admin | Detalle / marcar cargado a mano o deshacer (idempotente; deshacer solo sin pago en Alegra) |
| GET | `/api/admin/comprobantes/{id}/file` | admin | Redirect 302 a URL firmada del archivo (sin bytes en el body) |
| POST | `/api/admin/comprobantes/{id}/resend-email` | admin | Reenvía el mail de aviso (lease 60 s, no toca el status) |
| GET | `/api/admin/comprobantes/{id}/load-context` | admin | Facturas abiertas del cliente + cuentas bancarias, para "Cargar en Alegra" |
| POST | `/api/admin/comprobantes/{id}/load-to-alegra` | admin | Crea el pago en Alegra (imputado a facturas elegidas), adjunta el comprobante y marca la fila |
| GET/PUT | `/api/admin/settings/receipts` | admin | Casilla de avisos de comprobantes del tenant |
| GET/PUT | `/api/admin/settings/schedule` | admin | Horario semanal y excepciones; `?sucursal=<slug>` = el de esa sucursal (404 si no es del tenant), sin parámetro = el de la empresa |
| POST | `/api/admin/settings/schedule/copiar` | admin | Copia excepciones, horario semanal o ambos de una sucursal a otras (`{ desde, hacia, que }`), reemplazando lo cargado |
| GET | `/api/internal/business-hours?tenantId=` | `INTERNAL_SECRET` | Horario para la ai-api: `{ notes, schedule, sucursales[] }` (legado = predeterminada; ver [Horarios por sucursal](#horarios-por-sucursal)) |
| GET | `/api/admin/pedidos/{id}/factura?numero=` | operator+ | Busca y valida la factura en Alegra para el pedido, sin guardar |
| POST/DELETE | `/api/admin/pedidos/{id}/factura` | operator+ | Vincula (`{alegraId}`, marca facturado) / desvincula (`?alegraId=` esperado) |
| GET | `/api/admin/clientes-tienda` | operator+ | Usuarios de la tienda del tenant (`q`, `vinculo=todos\|vinculados\|sin_vincular`, `acceso=todos\|con\|sin`, `pedidos=todos\|con`, `start`, `limit`); sólo lectura |
| POST/DELETE | `/api/admin/clientes-tienda/{clerkUserId}/vinculo` | admin | Vincula (`{alegraContactId}`, método operador, auditado) / desvincula (revoca, nunca borra) |
| GET | `/api/admin/contactos-alegra?q=` | admin | Buscador de clientes activos de Alegra para vincular (razón social, CUIT, email; hasta 10) |
| POST/DELETE | `/api/admin/contactos-alegra/{alegraId}/acceso-facturacion` | admin | Da / quita la excepción de acceso a Facturación del contacto (idempotentes, auditadas) |
| GET | `/api/admin/pending-counts` | sesión (cualquier rol) | Contadores de novedades para los badges del sidebar: inbox (activas con `awaiting_reply`) y comprobantes pending (admin+, null para operadores); filtra por `?since=`/`sinceInbox`/`sinceComprobantes` |

---

## Variables de entorno

| Variable | Para qué |
|---|---|
| `SESSION_SECRET` | Firma de sesiones y agent tokens |
| `RESEND_API_KEY` | Envío de emails (sin esto, dry-run) |
| `TENANT_IDS` | Lista de tenants activos |
| `TENANT_OVERRIDE` | Forzar un tenant en dev |
| `CENTRAL_LED_*` | Config del tenant (NAME, SUBTITLE, LOGO, MOCK, WHATSAPP, RESEND_FROM, AI_API_URL, AI_API_KEY, AI_AGENT_ID) |
| `{PREFIX}_MOCK` | `true` → el portal corre con fixtures (`mock-data.ts`) sin pegarle a Alegra |
| `{PREFIX}_ALEGRA_EMAIL` / `{PREFIX}_ALEGRA_TOKEN` | Credenciales de Alegra del tenant (sin token → mock) |
| `{PREFIX}_ALEGRA_MOCK` | Fuerza el mock de Alegra aunque haya token |
| `NEXT_PUBLIC_SHOP_URL` | Link de la tienda que comparte el agente (`sales-config`) |
| `DATABASE_URL` | Conexión Postgres |
| `R2_ACCOUNT_ID` / `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` / `R2_BUCKET` | Storage de comprobantes (Cloudflare R2); sin el set completo la feature se apaga |
| `RECEIPTS_EMAIL_FROM` | Remitente del mail de aviso de comprobantes |
| `CRON_SECRET` | Protege los endpoints de notificaciones |
| `ALEGRA_WEBHOOK_SECRET` | Deriva el token de las URLs de webhooks de contactos y de stock de Alegra (≥ 32 caracteres; sin él las rutas rechazan todo) |
| `AI_CHAT_ENABLED` | Activa el chat en dev |

---

## Comandos

```bash
npm run dev          # servidor de desarrollo
npm run build        # build de producción
npm run lint         # eslint
npm run db:generate  # generar migración desde el schema
npm run db:migrate   # aplicar migraciones
npm run db:seed      # seed inicial
npm run alegra:smoke # smoke test de Alegra (-- --tenant <id> [--write-test])
```
