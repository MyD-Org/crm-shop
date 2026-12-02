# Bot de Telegram + alertas de venta — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un bot de Telegram del tenant que avisa al grupo de socios cada venta de Mar del Plata: mostrador (factura de Alegra) y web (pedido pagado), más las líneas de "facturado", "anulada" y "cancelado".

**Architecture:** Todo vive en el CRM (`apps/admin`). Cada aviso de factura de Alegra se guarda en una **cola de evaluación** antes de responder 200 y la factura se lee **siempre de Alegra** (`getFacturaPorId`), no del cuerpo del aviso (no hay un cuerpo real documentado). Los avisos se encolan en una **bandeja de salida** (`telegram_salida`, un mensaje ya armado por destino, con clave única) y se entregan aparte, con reintentos. Hay un **libro de ventas** (`alertas_venta`) que decide qué es venta nueva, qué suma en "Hoy" y qué se anuló. Disparadores: las dos rutas de webhooks de Alegra (facturas) y un único reconciliador `sincronizarPedido(tenant, pedidoId)` que llaman las rutas del CRM (pago manual, factura emitida o vinculada, cancelación) y un endpoint interno que el Shop pinguea cuando cambia un cobro en línea.

**Tech Stack:** Next 16 (route handlers, `after()`), Drizzle + Postgres, vitest (`unit` sin DB; `integration` contra `crm_test`, corre en CI), Telegram Bot API por `fetch`.

**Spec:** `platform/docs/superpowers/specs/2026-11-30-bot-telegram-empresa-design.md` (rama `docs/bot-telegram-empresa`).

## Global Constraints

- Textos que ve el usuario del bot: español formal de **usted**, sin coloquialismos (CLAUDE.md raíz).
- Repo público: sin secretos, URLs de producción ni datos reales; ejemplos con `.example`. Nunca `git add -A` / `git add .`.
- Logs: nunca montos, nombres de clientes, chat ids, tokens ni cuerpos. Sí tenant, cuenta, evento y acción.
- Un error de la alerta jamás cambia la respuesta a Alegra ni el flujo de stock, ni la respuesta de una ruta del panel.
- Solo facturas con fecha de hoy o de ayer (hora `America/Argentina/Buenos_Aires`) cuentan como venta nueva.
- Montos en pesos con separador de miles `.` y sin decimales (`$45.000`).
- Migraciones a mano + `npx tsx scripts/drizzle-snapshot.ts`. Los comandos se corren parados en `apps/admin` (o `apps/clientes` para la Task 9).

## Review Focus

1. **Doble aviso de la misma venta**: el webhook de Alegra llega dos veces, o la conciliación del Shop y el webhook de Mercado Pago pinguean juntos → un solo mensaje (clave única en `alertas_venta` y en `telegram_salida`). Test en Task 3 y Task 6.
2. **Factura de un pedido web avisada como venta de mostrador** ("Emitir": la factura existe en Alegra antes de que el pedido guarde su id) → la evaluación espera y re-chequea; y si después se vincula, la fila deja de sumar. Test en Task 6.
3. **Factura vieja editada** (cobro tardío de una factura de octubre) → no se avisa. Test en Task 4.
4. **Destino sin filtros o de otra sucursal** → no recibe nada (falla cerrada). Test en Task 3.
5. **Pedido web facturado sin haberse marcado pagado** (paga al retirar) → igual se avisa la venta, una sola vez. Test en Task 7. **Ping del Shop perdido** → el barrido lo recupera. Test en Task 7.
6. **Telegram bloqueado o caído** → el mensaje queda pendiente, se reintenta y, si sigue fallando, sale el email de escalado; un 403 desactiva el destino. Test en Task 2 y Task 8.

---

## Mapa de archivos (`apps/admin`)

| Archivo | Responsabilidad |
|---|---|
| `drizzle/0110_telegram_bot.sql` + `src/db/schema.ts` | Tablas `telegram_bots`, `telegram_personas`, `telegram_codigos_alta`, `telegram_destinos`, `telegram_salida`, `alertas_venta` |
| `src/lib/telegram/api.ts` | Cliente de la Bot API (`sendMessage`, `setWebhook`), escape HTML |
| `src/lib/telegram/repo.ts` | Bots, personas, códigos, destinos y la bandeja de salida |
| `src/lib/telegram/entrega.ts` | Entregar la bandeja (reintentos, 403, 429) |
| `src/lib/telegram/comandos.ts` | Qué responder a cada update (puro) |
| `src/app/api/telegram/[botId]/route.ts` | Webhook de Telegram |
| `scripts/telegram-bot.ts` | Configurar bot, códigos de alta, filtros de destino, listar |
| `src/lib/ventas-alertas/mensajes.ts` | Textos de los avisos (puro) |
| `src/lib/ventas-alertas/factura.ts` | Qué significa un aviso de factura de Alegra (puro) |
| `src/lib/ventas-alertas/libro.ts` | `alertas_venta`: registrar, anular, ligar a pedido, total de hoy |
| `src/lib/ventas-alertas/servicio.ts` | `alertarFactura`, `sincronizarPedido`, `entregarPendientesDe` |
| Rutas tocadas | `webhooks/alegra/stock/**`, `webhooks/alegra/stock-cuenta/**`, `admin/pedidos/[id]/pago`, `admin/pedidos/[id]/factura` (vincular), `admin/pedidos/[id]/factura/emitir`, `admin/pedidos/[id]` (cambio de estado) |
| `src/app/api/internal/ventas/pedido/route.ts` | Ping del Shop |
| `src/app/api/cron/ventas-alertas/route.ts` + `vercel.json` | Barrido diario y email de escalado |
| `apps/clientes/src/lib/aviso-crm-venta.ts` | Ping del Shop al CRM |

---

### Task 1: Migración y esquema

**Files:**
- Create: `apps/admin/drizzle/0110_telegram_bot.sql`
- Modify: `apps/admin/src/db/schema.ts` (al final), `apps/admin/drizzle/meta/*` (generado)

**Interfaces — Produces** (nombres Drizzle):
- `telegramBots`: `id uuid pk`, `tenantId text fk tenants`, `nombre text`, `username text`, `token text`, `secretoWebhook text`, `emailAvisos text default ''`, `activo bool default true`, `createdAt`, `updatedAt`.
- `telegramPersonas`: `id uuid pk`, `botId uuid fk`, `telegramUserId bigint`, `nombre text`, `rol text check in ('socio','vendedor')`, `chatIdPrivado bigint`, `activo bool`, `createdAt`. Único `(botId, telegramUserId)`.
- `telegramCodigosAlta`: `codigo text pk` (hex 16), `botId uuid fk`, `rol text`, `nombre text`, `venceAt timestamptz`, `usadoAt timestamptz null`.
- `telegramDestinos`: `id uuid pk`, `botId uuid fk`, `chatId bigint`, `nombre text`, `alertas text[] default '{venta}'`, `cuentas text[] default '{}'` (slugs de `alegra_cuentas`), `sucursales text[] default '{}'` (slugs de `sucursales`), `activo bool`, `createdAt`. Único `(botId, chatId)`.
- `telegramSalida`: `id uuid pk`, `destinoId uuid fk`, `clave text`, `texto text`, `estado text check in ('pendiente','enviada','fallida') default 'pendiente'`, `intentos int default 0`, `ultimoError text null`, `createdAt`, `enviadaAt null`. Único `(destinoId, clave)`. Índice `(estado, createdAt)`.
- `alertasFacturaCola`: `id uuid pk`, `tenantId text`, `cuenta text` (slug), `alegraId text` (sin prefijo), `evento text`, `tomadaAt timestamptz null`, `intentos int default 0`, `createdAt`. Índice `(tenantId, createdAt)`.
- `alertasVenta`: `id uuid pk`, `tenantId text`, `clave text` (`factura:<cuentaSlug>:<alegraId>` | `pedido:<orderId>`), `tipo text check in ('factura','pedido')`, `cuenta text null`, `sucursal text null`, `pedidoId uuid null`, `numero text null`, `total numeric(14,2)`, `cliente text null`, `fecha date` (día BA en que se registró), `anuladaAt null`, `facturadoAvisadoAt null`, `createdAt`. Único `(tenantId, clave)`. Índice `(tenantId, fecha)`.

- [ ] **Step 1:** Escribir `0110_telegram_bot.sql` (comentario de cabecera con propósito, despliegue "aplicar antes de mergear" y reversa = `DROP TABLE` de las siete), declarar las tablas en `schema.ts`.
- [ ] **Step 2:** `npx tsx scripts/drizzle-snapshot.ts` y agregar la entrada al `_journal.json` si el script no lo hace.
- [ ] **Step 3:** Run `npx vitest run --project unit src/db/snapshot-al-dia.test.ts` → PASS. `npx tsc --noEmit -p .` → sin errores nuevos.
- [ ] **Step 4:** Commit `feat(telegram): tablas del bot y del libro de ventas`.

### Task 2: Cliente de la Bot API y entrega de la bandeja

**Files:**
- Create: `src/lib/telegram/api.ts`, `src/lib/telegram/api.test.ts`, `src/lib/telegram/entrega.ts`, `src/lib/telegram/entrega.test.ts`

**Interfaces — Produces:**
- `escaparHtml(s: string): string` (`&`, `<`, `>`).
- `type ResultadoEnvio = { ok: true } | { ok: false; motivo: "bloqueado" | "rate_limit" | "red" | "otro"; reintentarEnS?: number }`
- `enviarMensaje(token: string, chatId: number | string, html: string, fetchImpl = fetch): Promise<ResultadoEnvio>` — `sendMessage` con `parse_mode: "HTML"`, `disable_web_page_preview: true`, timeout 8 s. 403 o 400 "chat not found" → `bloqueado`; 429 → `rate_limit` con `parameters.retry_after`.
- `registrarWebhook(token, url, secreto, fetchImpl = fetch): Promise<boolean>` — `setWebhook` con `secret_token`, `allowed_updates: ["message","my_chat_member"]`.
- `entregar(mensajes: MensajeSalida[], deps: { enviar: typeof enviarMensaje; marcar: (id, r: ResultadoEnvio) => Promise<void>; desactivarDestino: (destinoId) => Promise<void> }, opts: { deadline: number; maxIntentos: number }): Promise<{ enviadas: number; fallidas: number; pendientes: number }>` donde `MensajeSalida = { id; destinoId; chatId; token; texto; intentos }`. Hasta 3 intentos por mensaje dentro de la misma corrida (espera 1 s, o `retry_after` si es ≤ 5 s); `bloqueado` → marca `fallida` y desactiva el destino; agotados `maxIntentos` acumulados → `fallida`; corta al pasar `deadline`.

- [ ] **Step 1: Tests** en `api.test.ts` con `fetchImpl` falso: `escaparHtml("<b>&</b>") === "&lt;b&gt;&amp;&lt;/b&gt;"`; 200 `{ok:true}` → `{ok:true}`; 403 → `{ok:false,motivo:"bloqueado"}`; 429 con `parameters.retry_after: 7` → `{ok:false,motivo:"rate_limit",reintentarEnS:7}`; fetch que lanza → `motivo:"red"`; el body enviado lleva `parse_mode:"HTML"`. En `entrega.test.ts`: bloqueado llama `desactivarDestino` una vez y no reintenta; red, red, ok → `enviadas:1` y 3 llamadas; con `deadline` vencido no envía nada y devuelve `pendientes` = total.
- [ ] **Step 2:** `npx vitest run --project unit src/lib/telegram` → FAIL (módulos no existen).
- [ ] **Step 3:** Implementar `api.ts` y `entrega.ts`.
- [ ] **Step 4:** `npx vitest run --project unit src/lib/telegram` → PASS.
- [ ] **Step 5:** Commit `feat(telegram): cliente de la Bot API y entrega con reintentos`.

### Task 3: Repo del bot y bandeja de salida

**Files:**
- Create: `src/lib/telegram/repo.ts`, `test/integration/telegram-repo.integration.test.ts`

**Interfaces — Produces:**
- `botPorId(id: string): Promise<BotFila | null>`; `BotFila = typeof telegramBots.$inferSelect`.
- `personaActiva(botId: string, telegramUserId: number): Promise<{ id; rol: "socio" | "vendedor"; nombre } | null>`.
- `crearCodigoAlta(botId, rol, nombre, ahora: Date): Promise<string>` (vence a las 24 h).
- `canjearCodigo(botId, codigo, telegramUserId, chatId, ahora): Promise<"ok" | "invalido">` — un solo uso, en transacción; upsert de la persona (re-activa si existía).
- `vincularGrupo(botId, chatId, nombre): Promise<{ destinoId: string; nuevo: boolean }>`; `desactivarDestinoPorChat(botId, chatId)`; `desactivarDestino(destinoId)`; `darDeBaja(botId, telegramUserId)`.
- `destinosPara(tenantId, alerta: "venta", origen: { cuenta?: string; sucursal?: string }): Promise<{ id; chatId; botToken; cuentas; sucursales }[]>` — activos, de bots activos del tenant, con la alerta y cuyo `cuentas` contiene `origen.cuenta` **o** `sucursales` contiene `origen.sucursal`. Filtros vacíos = no coincide.
- `encolar(destinoId, clave, texto): Promise<boolean>` — `ON CONFLICT (destino_id, clave) DO NOTHING`; true si insertó.
- `pendientesDe(tenantId: string | null, opts: { mayoresA: Date; limite: number }): Promise<MensajeSalida[]>`; `marcarEnvio(id, r: ResultadoEnvio)`.
- `encolarEnTx(tx, destinoId, clave, texto)`: lo mismo dentro de una transacción ajena (el libro y la bandeja se escriben juntos: si la función muere en el medio, no queda una venta registrada sin su mensaje).
- `migrarChat(botId, chatViejo, chatNuevo)`: un grupo que pasa a supergrupo cambia de id.
- `fallidasSinEscalar(desde: Date)`: filas `fallida` o `pendiente` con más de 30 min, agrupadas por bot (`emailAvisos`, cantidad).

- [ ] **Step 1: Tests de integración**: código vencido o usado → `"invalido"`; canje ok crea persona `socio` y el código queda usado; `destinosPara` con destino `{cuentas:["mdp"]}` devuelve el destino para `{cuenta:"mdp"}` y nada para `{cuenta:"igz"}` ni para un destino con filtros vacíos; `encolar` dos veces la misma clave → `true`, `false` y una sola fila; `pendientesDe` no trae las `enviada`.
- [ ] **Step 2:** Implementar `repo.ts`.
- [ ] **Step 3:** `npx tsc --noEmit -p .` limpio; los tests de integración se validan en CI (no hay Postgres local). Commit `feat(telegram): repo de bots, destinos y bandeja de salida`.

### Task 4: Libro de ventas, mensajes y lectura del aviso de factura (puro + repo)

**Files:**
- Create: `src/lib/ventas-alertas/mensajes.ts` (+ `.test.ts`), `src/lib/ventas-alertas/factura.ts` (+ `.test.ts`), `src/lib/ventas-alertas/libro.ts`, `test/integration/ventas-libro.integration.test.ts`
- Modify: `src/lib/alegra.ts` — exportar `mapRawFacturaResumen`.

**Interfaces — Produces:**
- `pesos(n: number): string` → `"$45.000"`; `hoyBA(ahora: Date): string` (`YYYY-MM-DD`).
- `mensajeVentaMostrador(v: { total; local; numero: string | null; cliente: string | null; hoy: { cantidad; total } }): string`:
  ```
  🟢 <b>Venta $45.000</b>
  Mostrador · Mar del Plata
  Factura 0003-00000123 · Juan Pérez
  Hoy: 5 ventas · $212.400
  ```
  (línea 3 omite lo que falte; cliente `null` = "Consumidor final").
- `mensajeVentaWeb(v: { total; local; numeroPedido: string; cliente; medio: string | null; entrega: string | null; hoy })`:
  ```
  🛒 <b>Venta web $62.300</b> · pagada
  Tienda online · Mar del Plata · Pedido #1042
  Juan Pérez · Mercado Pago · Retiro en el local
  Hoy: 6 ventas · $274.700
  ```
- `mensajeVentaWeb` acepta `estado: "pagada" | "facturada"` (pedido facturado sin pago registrado, p. ej. paga al retirar).
- `mensajeFacturado(numeroPedido, numeroFactura | null)` → `🧾 Facturado el pedido #1042 · Factura 0003-00000124`; `mensajeAnulada(numeroFactura, total)` → `❌ Se anuló la factura 0003-00000123 · $45.000`; `mensajeCancelado(numeroPedido, total)` → `↩️ Se canceló el pedido #1042 · $62.300`. Todo texto variable pasa por `escaparHtml`.
- `decidirFactura(e: { evento: string; factura: AlegraFacturaResumen | null; existente: VentaFila | null; pedidoId: string | null; ahora: Date }): AccionFactura` (puro) con `AccionFactura = { tipo: "nada"; motivo: "borrador" | "vieja" | "duplicada" } | { tipo: "venta_mostrador" } | { tipo: "de_pedido" } | { tipo: "anular"; avisar: boolean }`. `factura` es lo que devolvió Alegra (`null` = 404). `delete-invoice`, `null` o estado `void` → `anular` (avisar solo si `existente` no anulada y sin `pedidoId`; sin `existente` → `nada/duplicada`). `draft` → `nada/borrador`. Fecha < ayer BA → `nada/vieja`. `existente` ya registrada → `nada/duplicada`. `pedidoId` → `de_pedido`. Si no → `venta_mostrador`.
- Libro (`libro.ts`): `registrarVenta(fila: NuevaVenta): Promise<boolean>` (`ON CONFLICT DO NOTHING`); `ventaPorClave(tenantId, clave)`; `anular(tenantId, clave, ahora): Promise<VentaFila | null>` (solo si no estaba anulada; devuelve la fila); `ligarFacturaAPedido(tenantId, cuenta, alegraId, pedidoId)`; `marcarFacturadoAvisado(tenantId, clavePedido, ahora): Promise<boolean>` (solo la primera vez); `totalHoy(tenantId, { cuentas, sucursales }, dia): Promise<{ cantidad; total }>` — suma filas del día, no anuladas, **sin `pedidoId` cuando `tipo = 'factura'`**, que coincidan con los filtros.

- [ ] **Step 1: Tests unitarios**: `pesos(212400) === "$212.400"`; `mensajeVentaMostrador` con cliente null contiene "Consumidor final" y con numero null no contiene "Factura"; un cliente `"<x>"` sale escapado; `decidirFactura` con `edit-invoice` y fecha de hace 3 días → `nada/vieja`; `draft` → `nada/borrador`; `open` de hoy sin existente ni pedido → `venta_mostrador`; con `pedidoId` → `de_pedido`; con `existente` → `nada/duplicada`; `delete-invoice` con existente de mostrador → `anular/avisar:true`; con existente de pedido → `anular/avisar:false`; `factura:null` sin existente → `nada/duplicada`.
- [ ] **Step 2: Tests de integración del libro**: `registrarVenta` repetida → una fila; `totalHoy` no cuenta anuladas ni facturas con `pedidoId`, sí el pedido; `anular` dos veces → la segunda `null`; `marcarFacturadoAvisado` dos veces → `true`, `false`.
- [ ] **Step 3:** `npx vitest run --project unit src/lib/ventas-alertas` → FAIL; implementar; → PASS.
- [ ] **Step 4:** Commit `feat(ventas): libro de ventas, mensajes y lectura del aviso de factura`.

### Task 5: Webhook de Telegram, comandos y script de configuración

**Files:**
- Create: `src/lib/telegram/comandos.ts` (+ `.test.ts`), `src/app/api/telegram/[botId]/route.ts`, `scripts/telegram-bot.ts`

**Interfaces:**
- Consumes: Task 2 (`enviarMensaje`, `registrarWebhook`), Task 3 (repo).
- Produces: `interpretar(update: unknown): Comando` con `Comando = { tipo: "start"; codigo: string | null; userId; chatId } | { tipo: "vincular"; userId; chatId; titulo } | { tipo: "salir"; userId; chatId } | { tipo: "ayuda" | "texto"; userId; chatId; privado: boolean } | { tipo: "expulsado"; chatId } | { tipo: "migrado"; chatId; nuevoChatId } | { tipo: "nada" }` (`message.migrate_to_chat_id`). Acepta `/vincular@NombreBot`.
- Textos de respuesta (usted): alta ok "Listo, {nombre}. Desde ahora puede recibir avisos de este bot."; grupo vinculado "Grupo vinculado. Falta configurar qué ventas se avisan acá."; `/salir` "Se dio de baja. Ya no va a recibir avisos."; `/ayuda` con la lista de comandos; texto libre "Por ahora este bot solo envía avisos. Pronto va a poder responder preguntas."
- Ruta: `POST` compara `x-telegram-bot-api-secret-token` con `secretoWebhook` usando `secureCompare`; bot inexistente, inactivo o secreto malo → 404. Siempre 200 `{ok:true}` si autenticó, aunque falle algo. Quien no es persona activa no recibe respuesta (salvo `start` con código válido). `vincular` solo si quien escribe es `socio`. `expulsado` (my_chat_member a `left`/`kicked`) desactiva el destino.
- Script: `npx tsx --env-file-if-exists=.env.local scripts/telegram-bot.ts <accion>` con `CRM_DATABASE_URL` como los scripts de Alegra. Acciones: `configurar --tenant <id> --nombre <txt> --base-url <https://…> [--email <x>]` (lee el token de `TELEGRAM_BOT_TOKEN`, consulta `getMe` para el username, genera el secreto, guarda y registra el webhook; con bot existente del mismo username, actualiza); `codigo --bot <id> --rol socio|vendedor --nombre <txt>` (imprime `https://t.me/<username>?start=<codigo>`); `destino --id <id> [--cuentas a,b] [--sucursales a,b] [--alertas venta]`; `listar --tenant <id>` (bots, personas, destinos con filtros; token y secreto nunca se imprimen). Pide escribir `SI` antes de escribir en una base no local.

- [ ] **Step 1: Tests de `interpretar`**: `/start abc` → `start` con código; `/start` sin código → `codigo:null`; `/vincular@LuzBot` en grupo → `vincular`; mensaje de texto en privado → `texto` con `privado:true`; `my_chat_member` con `new_chat_member.status:"kicked"` → `expulsado`; `migrate_to_chat_id` → `migrado`; `{}` → `nada`.
- [ ] **Step 2:** FAIL → implementar `comandos.ts`, la ruta y el script → PASS. `npx tsc --noEmit -p .` limpio.
- [ ] **Step 3:** Commit `feat(telegram): webhook del bot, comandos y script de configuración`.

### Task 6: Servicio de alertas y enganche en los webhooks de Alegra

**Files:**
- Create: `src/lib/ventas-alertas/servicio.ts`, `test/integration/ventas-servicio.integration.test.ts`
- Modify: `src/app/api/webhooks/alegra/stock/[tenant]/[evento]/[token]/route.ts`, `src/app/api/webhooks/alegra/stock-cuenta/[cuenta]/[evento]/[token]/route.ts`

**Interfaces — Produces:**
- `encolarEvaluacionFactura(tenantId, cuenta: string, evento: string, payload: unknown): Promise<boolean>` — saca el id con `leerAvisoStock` (sin prefijo) e inserta en `alertas_factura_cola` solo para eventos `*-invoice`. Corre **antes de responder 200**, en try/catch propio.
- `evaluarFacturasPendientes(tenantId, deps?: { ahora?; esperar?; leerFactura?; enviar? }, opts: { deadline: number }): Promise<{ evaluadas; alertadas }>` — toma filas de la cola con lease (`tomadaAt` null o de más de 2 min, `intentos < 5`), espera a que la fila tenga 5 s de vida (carrera de "Emitir"), lee la factura con la config de esa cuenta (`configParaCuenta`; principal = config del tenant), busca el pedido ligado (`shop.orders.factura_alegra_id = id` y la cuenta de `pedido_factura_cuenta` = esta, o sin fila para la principal), `decidirFactura`, y aplica **en una transacción**: fila del libro (+ `encolarEnTx` para cada destino de `destinosPara(…, {cuenta})`) y borrado de la fila de la cola. Sin destinos: borra la fila sin registrar. Error de Alegra: suelta el lease y suma un intento.
- `entregarPendientesDe(tenantId, ahora, deadline)`: entrega lo `pendiente` del tenant (máx. 10, lo más nuevo primero).
- Rutas de Alegra: `encolarEvaluacionFactura` antes de responder. Un `after()` propio (independiente del de stock) con **un solo deadline de 15 s**: `evaluarFacturasPendientes` → `entregarPendientesDe` → `revisarPedidosRecientes(config, {limite: 5})` (Task 7). Todo en try/catch con log `[ventas-alertas] tenant cuenta evento accion`. La ruta principal usa el slug de la fila `principal = true` de `alegra_cuentas` (sin fila: no encola).

- [ ] **Step 1: Tests de integración** con `enviar` falso y `esperar` instantáneo: `leerFactura` falso con una factura MdP de hoy + destino `{cuentas:["mdp"]}` → una fila en el libro, la cola vacía y un envío con "Mostrador"; el mismo aviso otra vez → ningún envío más; factura cuya id está en un pedido de esa cuenta → sin envío y la fila no suma en `totalHoy`; cuenta `igz` → cola vacía y sin fila; `delete-invoice` de la factura avisada → envío con "Se anuló"; `leerFactura` que lanza → la fila sigue en la cola con `intentos = 1`.
- [ ] **Step 2:** Implementar `servicio.ts` (la parte de facturas) y los dos enganches.
- [ ] **Step 3:** `npx tsc --noEmit -p .` + `npx vitest run --project unit` (rutas existentes siguen pasando: `route.test.ts` de stock). Commit `feat(ventas): alerta de ventas de mostrador desde los avisos de Alegra`.

### Task 7: Pedidos web — reconciliador y enganches del CRM

**Files:**
- Modify: `src/lib/ventas-alertas/servicio.ts`, `src/app/api/admin/pedidos/[id]/pago/route.ts`, `src/app/api/admin/pedidos/[id]/factura/route.ts`, `src/app/api/admin/pedidos/[id]/factura/emitir/route.ts`, `src/app/api/admin/pedidos/[id]/route.ts`
- Create: `src/app/api/internal/ventas/pedido/route.ts` (+ `route.test.ts`)
- Test: `test/integration/ventas-servicio.integration.test.ts`

**Interfaces — Produces:**
- `decidirPedido(p: { pagado: boolean; cancelado: boolean; facturaReal: boolean }, venta: VentaFila | null): AccionPedido[]` (puro): `venta_pagada` (pagado, no cancelado, sin venta); `venta_facturada` (facturaReal, no pagado, no cancelado, sin venta: sale con estado "facturada" y ya cuenta como facturado avisado); `cancelar` (venta no anulada y (cancelado o (no pagado y sin facturaReal))); `facturado` (facturaReal, venta no anulada y sin `facturadoAvisadoAt`); `ligar_factura` (facturaReal). Unit tests cubren cada combinación.
- `sincronizarPedido(config: TenantConfig, pedidoId: string, deps?): Promise<"venta" | "facturado" | "cancelado" | "sin_cambios" | "sin_destinos" | "no_encontrado">`. Lee el pedido (`shop.orders` del tenant: número, total, `pago_estado`, estado, `sucursal`, cliente, `pago_metodo`, modo de entrega, `factura_alegra_id`, `factura_numero`, cuenta de factura). Con `destinosPara(…, {sucursal})`:
  - pagado y no cancelado → `registrarVenta(pedido:<id>)`; si insertó, encola `mensajeVentaWeb` (clave `venta:pedido:<id>`).
  - (no pagado **o** cancelado) y existe la fila no anulada → `anular` + `mensajeCancelado` (clave `cancelado:pedido:<id>`).
  - con factura real (no el sentinel de reserva) y la fila de venta existe → `ligarFacturaAPedido(cuenta, alegraId, pedidoId)` y, si `marcarFacturadoAvisado` devuelve true, `mensajeFacturado` (clave `facturado:pedido:<id>`).
  - Aplica las acciones de `decidirPedido`; libro y bandeja en **una transacción**. El resultado es la última acción.
- `revisarPedidosRecientes(config, { limite: number; horas?: number })` (48 h por defecto): red de seguridad del ping del Shop. Pedidos del tenant con `updated_at` reciente y (pagados o con factura real, sin fila `pedido:<id>`) o (con fila no anulada y cancelados o despagados) → `sincronizarPedido` a cada uno. La llaman las rutas de Alegra (límite 5) y el cron (límite 200).
- Enganches: en cada ruta, después de un resultado `ok`, `after(() => sincronizarPedido(config, id).catch(log))`. Ruta `PATCH` de estado: solo cuando el nuevo estado es `cancelado`.
- Endpoint interno: `POST /api/internal/ventas/pedido` con `Authorization: Bearer <VENTAS_AVISO_SECRET>` (`bearerMatches`), cuerpo `{ tenantId: string, pedidoId: uuid }`; valida formato, tenant existente; responde 200 `{ok:true}` y hace `sincronizarPedido` en `after()`. Sin secreto configurado → 401 (falla cerrada).

- [ ] **Step 1: Tests**: `route.test.ts` del endpoint (sin bearer → 401; cuerpo inválido → 400; ok → 200 y llama al servicio mockeado). Integración: pedido pagado de sucursal `mdp` → un envío "Venta web"; repetir → nada; luego factura vinculada → envío "Facturado" una sola vez y la factura de mostrador previa (si existía) deja de sumar; pedido cancelado → "Se canceló" y deja de sumar; pedido de `igz` → `sin_destinos`; pedido facturado sin pagar → "Venta web … facturada" y, al pagarse después, ningún envío más; pedido pagado sin ping (solo `revisarPedidosRecientes`) → un envío "Venta web".
- [ ] **Step 2:** Implementar y enganchar.
- [ ] **Step 3:** `npx tsc --noEmit -p .` + `npx vitest run --project unit` → PASS. Commit `feat(ventas): avisos de ventas web desde los pedidos`.

### Task 8: Barrido diario y email de escalado

**Files:**
- Create: `src/app/api/cron/ventas-alertas/route.ts` (+ `route.test.ts`)
- Modify: `vercel.json` (cron `"0 12 * * *"`), `docs/DEPLOY.md` (variables `VENTAS_AVISO_SECRET`; script del bot)

**Interfaces:** `GET|POST` con `CRON_SECRET` (`bearerMatches`). Por cada tenant con bots activos: `evaluarFacturasPendientes`, `revisarPedidosRecientes({limite: 200})` y entrega de pendientes de las últimas 24 h (deadline 50 s, `maxDuration = 60`); después, por cada bot con `fallidasSinEscalar(desde = hace 24 h)` y `emailAvisos` no vacío, `sendEmail(tenant, emailAvisos, "Avisos de Telegram sin entregar", html)` con la cantidad y la indicación de revisar el bot (sin contenido de los mensajes). Responde `{ entregadas, fallidas, escaladas }`.

- [ ] **Step 1: Test** de la ruta: sin bearer → 401; con bearer y repo/servicio mockeados → llama a la entrega y a `sendEmail` una vez por bot con fallidas.
- [ ] **Step 2:** Implementar; PASS. Commit `feat(ventas): barrido diario de avisos y email de escalado`.

### Task 9: Ping del Shop al CRM

**Files:**
- Create: `apps/clientes/src/lib/aviso-crm-venta.ts` (+ `.test.ts`)
- Modify: `apps/clientes/src/lib/pedidos.ts` (`registrarCobro`), contrato en `platform` (`contracts/crm-shop-base/…`: nuevo endpoint)

**Interfaces:** `avisarVentaAlCrm(pedidoId: string, fetchImpl = fetch): Promise<void>` — si faltan `CRM_ADMIN_URL` o `VENTAS_AVISO_SECRET`, no hace nada. `POST ${CRM_ADMIN_URL}/api/internal/ventas/pedido` con bearer, `{ tenantId: shopTenantId(), pedidoId }`, timeout 4 s; nunca lanza; log sin datos. Se llama en `registrarCobro` (`pedidos.ts`) cuando `resultado.cambioPedido` entra o sale de `pagado`, con o sin `avisar` (una reversión no genera mail, ver `avisoDelCobro`, pero sí tiene que llegar al CRM).

- [ ] **Step 1: Test** (parado en `apps/clientes`): sin variables no llama a fetch; con variables manda bearer y cuerpo; fetch que lanza no propaga.
- [ ] **Step 2:** Implementar y enganchar; `npx vitest run src/lib/aviso-crm-venta.test.ts` → PASS; `npx tsc --noEmit -p .` en `apps/clientes`.
- [ ] **Step 3:** Commit `feat(shop): avisar al CRM cuando cambia el cobro de un pedido`.

### Task 10: Revisión final y PR

- [ ] `npm run lint` y `npx vitest run --project unit` en `apps/admin`; tests del Shop tocados en `apps/clientes`; `.github/scripts/repo-guard.sh tree` desde la raíz.
- [ ] Actualizar el spec de `platform` (bandeja de salida, cola de evaluación, red de pedidos) y el contrato del endpoint interno.
- [ ] Revisión de todo el branch por un revisor independiente.
- [ ] Decir con claridad qué corrió local (unit) y qué solo corre en CI (integración); no dar por terminado sin CI verde.
- [ ] Con OK de Emanuel: push y PR a `staging` con pasos de despliegue: migración 0110 antes de mergear, variables `VENTAS_AVISO_SECRET` (admin y clientes), crear el bot en @BotFather, `telegram-bot.ts configurar`, códigos para los 3 socios, grupo + `/vincular`, `destino --cuentas <slug MdP> --sucursales <slug MdP>`.
