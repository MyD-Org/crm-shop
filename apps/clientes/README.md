This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Setup: acceso al design system

`@myd-org/ui` se publica en GitHub Packages (privado), no en npmjs. Antes del
primer `npm install` hay que configurar el acceso **fuera del repo** — el
`.npmrc` no se commitea, para que el token nunca viva en el codigo.

**Local:** agregar a `~/.npmrc` (token con scope `read:packages`, generado en
GitHub > Settings > Developer settings > Tokens classic):

```
@myd-org:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=TU_TOKEN
```

**Vercel:** variable de entorno `NPM_RC` con el contenido de ese archivo, mas
la linea del registry publico. Vercel lo escribe como `.npmrc` en el build
([docs](https://vercel.com/kb/guide/using-private-dependencies-with-vercel)):

```
registry=https://registry.npmjs.org/
@myd-org:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=TU_TOKEN
```

## Base de datos

El Shop usa el esquema `shop` de la misma base Postgres del CRM (ver
`docs/una-base-esquema-shop.md`). El catálogo NO vive acá: el Shop lo lee
de las vistas del CRM (`public.catalog_products_shop` y
`public.catalog_categories_shop`), que llena la sync del CRM.

| Variable | Para qué |
|---|---|
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` / `CLERK_SECRET_KEY` | Instancia de Clerk (Production en prod). `NEXT_PUBLIC_CLERK_SIGN_IN_URL=/ingresar` y `NEXT_PUBLIC_CLERK_SIGN_UP_URL=/registro`; `NEXT_PUBLIC_CLERK_PROXY_URL` solo si Clerk va por proxy. |
| `DATABASE_URL` | Conexión de la app en tiempo de ejecución. Pooled, rol `shop_app`. Es la única variable que lee el runtime. |
| `MIGRATE_DATABASE_URL` | Solo para `npm run db:migrate`. Conexión directa (sin pooler), rol dueño del esquema `shop`. El runtime nunca la usa. |
| `SHOP_TENANT_ID` | Obligatoria: el Shop no arranca sin ella (falla en `src/instrumentation.ts`, salvo durante `next build`). Tiene que ser un valor de `public.tenants.id` del CRM. |
| `CRON_SECRET` | Protege `/api/cron/pagos-reconciliar`. Sin esta variable el endpoint rechaza todo. |
| `ALEGRA_EMAIL` / `ALEGRA_TOKEN` | Auth Basic contra la API de Alegra (cuenta `principal`). `ALEGRA_BASE_URL` es opcional (default: producción). Se leen sólo en `src/lib/cuenta-alegra.ts`. |
| `SHOP_CUENTA_ALEGRA` | Opcional. Slug de la cuenta de Alegra del despliegue; ausente = `principal`. Con otra cuenta se usan `ALEGRA_EMAIL_<SLUG>` / `ALEGRA_TOKEN_<SLUG>` y, si faltan, las llamadas fallan (nunca caen a las de la principal). Ver `docs/dominios-multiples.md` (U4b). |
| `CRM_INTERNAL_URL` | Base URL del CRM del mismo entorno. |
| `SHOP_CRM_SECRET` | Llave propia Shop↔CRM (mismo valor en el proyecto del CRM; NO es el `INTERNAL_SECRET` de ai-api): Bearer hacia el CRM y protección de los `POST /api/internal/*/revalidar`. |
| `SHOP_MEDIA_HOSTS` | Hosts de las fotos del overlay, separados por coma (ej. `media.plataforma.example`). Alimenta `images.remotePatterns`; sin ella las cards muestran el placeholder. Debe incluir el host de `R2_SHOP_MEDIA_PUBLIC_URL`; si no, el editor de la home rechaza las imágenes subidas. Se lee en el build y en runtime: un cambio requiere redesplegar. |
| `R2_SHOP_MEDIA_ACCOUNT_ID` (o `R2_ACCOUNT_ID`) | Cuenta de Cloudflare del bucket público `shop-media`. Mismo par que el proyecto del CRM (rotarlo implica actualizar los dos proyectos de Vercel). |
| `R2_SHOP_MEDIA_ACCESS_KEY_ID` | Llave de acceso para firmar las subidas a `shop-media`. Mismo par que el CRM. |
| `R2_SHOP_MEDIA_SECRET_ACCESS_KEY` | Secreto de la llave anterior. Mismo par que el CRM. |
| `R2_SHOP_MEDIA_BUCKET` | Bucket público (`shop-media`). Mismo par que el CRM. |
| `R2_SHOP_MEDIA_PUBLIC_URL` | Base pública desde donde se sirven las imágenes (sin barra final; ejemplo `https://media.plataforma.example`). Mismo par que el CRM. |
| `R2_RECEIPTS_ACCESS_KEY_ID` / `R2_RECEIPTS_SECRET_ACCESS_KEY` / `R2_RECEIPTS_BUCKET` | Bucket PRIVADO de comprobantes de pago (el mismo que usa el backoffice del CRM). Sin las tres, "Informar pago" no aparece. Conviene un token de R2 acotado a ese bucket. `R2_RECEIPTS_ACCOUNT_ID` sólo si la cuenta difiere de `R2_ACCOUNT_ID`. El bucket necesita CORS con el origen del Shop (PUT y HEAD). |
| `RECEIPTS_EMAIL_FROM` | Remitente del aviso de comprobantes (dirección de un dominio verificado en Resend). Sin ella se usa `EMAIL_FROM`. |
| `CRM_ADMIN_URL` | Base del admin del CRM (ej. `https://crm.plataforma.example`) para el botón "Ver en el backoffice" del aviso de comprobantes. Sin ella el mail sale sin botón. Server-only. |
| `VENTAS_AVISO_SECRET` | Opcional. Bearer para avisarle al CRM que cambió el cobro en línea de un pedido (alertas de venta del bot de Telegram, `CRM_ADMIN_URL/api/internal/ventas/pedido`). Mismo valor que en el CRM. Sin ella (o sin `CRM_ADMIN_URL`) no se avisa y el CRM lo recupera solo. Server-only. |
| `AI_API_URL` | Base de ai-api (ej. `https://ai.plataforma.example`, sin barra final) para el chat. Alimenta el rewrite `/ai-api/*` (se lee en el build: un cambio requiere redesplegar) y `POST /api/ai-token`. |
| `AI_API_KEY` | API key del tenant en ai-api (secreto, server-only). La usa `POST /api/ai-token` para abrir sesiones. |
| `AI_AGENT_ID` | Agente de ai-api con el que chatea el widget (no es secreto). Sin cualquiera de las tres `AI_*`, no hay chat aunque el flag `chat-ia` esté prendido. El `crm_token` de los clientes vinculados se firma con `SESSION_SECRET` (el mismo del CRM). |
| `FACEBOOK_DOMAIN_VERIFICATION` | Token de verificación de dominio de Meta (el `content` del meta `facebook-domain-verification`). Lo emiten el layout y la cortina de "Próximamente" (`src/proxy.ts`); sin la variable no se emite y Meta da el dominio por no verificado. Se lee en el build (el layout es shell estático): un cambio requiere redesplegar. Solo letras y números. |
| `GOOGLE_SITE_VERIFICATION` | Opcional. Token de Google Search Console para verificar el sitio por "etiqueta HTML" (el `content` del meta `google-site-verification`), útil cuando el DNS del dominio no está a mano. Lo emite el layout; sin la variable no se emite. Se lee en el build: un cambio requiere redesplegar. |
| `JEV_API_KEY` | Opcional, secreto, server-only. Key de Jev (Typesafe) para la búsqueda inteligente (flag `busqueda-ia`): clasifica búsquedas en categorías, tono y ambiente. Sin ella la búsqueda inteligente usa sólo lo determinista (diccionario de atributos y nombres de categoría), sin costo. Ver `src/lib/busqueda-inteligente/jev.ts`. |
| `CSP_REPORT_URI` | Opcional. Endpoint que recibe los reportes de la CSP (`report-uri`). La CSP está en Report-Only (`src/lib/headers-seguridad.ts`); sin la variable los reportes quedan sólo en la consola del navegador. Se lee en el build. |
| `META_PIXEL_ID` | Opcional. ID del píxel de Meta (sólo dígitos). Con el flag `tracking` prendido carga el Pixel (PageView, ViewContent, AddToCart, InitiateCheckout, Purchase) y suma sus hosts a la CSP. La CSP se arma en el build: un cambio requiere redesplegar. |
| `GA4_MEASUREMENT_ID` | Opcional. ID de medición de Google Analytics 4 (`G-…`). Igual que el anterior: eventos de ecommerce de GA4 y hosts en la CSP; se lee en el build. |
| `POSTHOG_KEY` / `POSTHOG_REGION` | Opcional. Project API key de PostHog (`phc_…`) y región (`us`, default, o `eu`). Alimenta el rewrite `/ingest/*` hacia PostHog Cloud (se lee en el build: un cambio requiere redesplegar). Grabación de sesiones con todos los inputs enmascarados. |
| `PEDIDO_LINK_SECRET` | Secreto (mínimo 32 caracteres, server-only) con el que se firman los tokens del pedido de un invitado: el de la sesión de compra (6 h) y el del link «Pagar su pedido» de los mails (`src/lib/pedido-token.ts`). Sin ella, o con menos de 32 caracteres, no se firma ni se acepta ningún token (falla cerrada). Cargarla con `vercel env add` en development, preview y production; el CRM usa el MISMO valor para sus mails de estado. Cambiarla invalida todos los links ya enviados. |
| `TURNSTILE_SECRET_KEY` | Secreto de Cloudflare Turnstile (server-only). Valida el desafío anti-bot de la compra como invitado (`src/lib/turnstile.ts`, `siteverify`). Sin ella la compra sin cuenta no se ofrece (falla cerrada: `POST /api/pedidos` anónimo responde 503). En development/preview usar las claves de prueba de Cloudflare. |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Clave pública del mismo widget de Turnstile (la usa el formulario del invitado, rebanada S2b). Se carga junto con la anterior. |

> Post-compra del invitado (S3): no suma variables nuevas. El reclamo de pedidos corre en el webhook de Clerk (`CLERK_WEBHOOK_SIGNING_SECRET`, eventos `user.created` y `user.updated`) y de forma perezosa en `identidadActual`; el aviso «pendiente de pago» sale del cron `pagos-reconciliar` (`CRON_SECRET`, cada 15 min).

### Flags (Vercel Flags, sin redeploy)

Los interruptores del Shop viven en Vercel Flags (`src/flags.ts`), no en variables
de entorno: se cambian desde el dashboard del proyecto o con
`vercel flags enable|disable <key> --environment production` y aplican en el
próximo request. Todos arrancan apagados y, si Vercel Flags no responde, se
sirven apagados.

| Flag | Prendido |
|---|---|
| `pagos` | El checkout muestra "Forma de pago" (transferencia, Mercado Pago, efectivo). Apagado: sólo "a coordinar", sin cobros. |
| `cuotas-cobro` | Cuotas sin interés por lista de precios: se exhiben (card, ficha, modal), el checkout ofrece el selector y el pedido congela las cuotas; el cobro exige la misma cantidad y el mismo monto. Apagado (default): nada de cuotas y el cobro como siempre. Se prende sólo con el gate cumplido (sandbox del procesador, cuotas sin interés activas en su panel, contador/abogado). |
| `catalogo-solo-visibles` | Sólo productos publicados (`visible`) en el overlay del CRM. Fail-closed: encenderlo sin curaduría vacía la tienda. Ver `docs/catalogo-overlay.md`. |
| `envio` | El checkout ofrece envío a domicilio (ciudades y mínimo de `src/lib/envio.ts`) y Mi cuenta lo anuncia. Apagado: sólo retiro / entrega a coordinar; `POST /api/pedidos` rechaza el envío. |
| `chat-ia` | Burbuja del chat con el agente en todas las páginas (requiere las envs `AI_*`). Cliente vinculado: el agente puede consultar su cuenta (`crm_token`). Sin vínculo o anónimo: visitante sin datos de cuenta, sólo preventa. Apagado: no hay widget y `POST /api/ai-token` responde 404. Ver `src/lib/chat-ia-flag.ts`. |
| `busqueda-ia` | Búsqueda inteligente del catálogo: el panel de filtros suma "Características" (`?atr=`: tono, apto exterior, zócalo, tensión), `/catalogo` interpreta búsquedas en lenguaje natural o con pocos resultados (redirige a la URL interpretada con `?ia=`, o propone filtros en una franja), el "sin resultados" ofrece alternativas y el buscador rota ejemplos y muestra una guía al enfocarlo. Requiere la migración `0026` para la caché (sin ella funciona sin caché). Apagado: catálogo y buscador como siempre (se ignora `?atr=`); `/api/shop/busquedas-frecuentes` responde 404. Ver `src/lib/busqueda-ia-flag.ts`. |
| `tracking` | Vercel Web Analytics y Speed Insights en todas las páginas, más Meta Pixel, GA4 y PostHog si tienen su variable. URLs limpias (sólo `utm_*`, `fbclid`, `gclid`…; excepto el Pixel, que manda la URL tal cual) y nada en `/ingresar` ni `/registro`. Apagado: no se carga ningún script de medición. Se prende el día de la apertura. Ver `src/lib/tracking-flag.ts`. |
| `compra-invitado` | Compra sin cuenta: un anónimo completa el checkout con email, teléfono, entrega y facturación, y se autoriza con un token firmado de pocas horas que vive sólo en la memoria de la página (nada en cookie ni en el almacenamiento del navegador). Apagado (default): `/checkout` lleva a ingresar y los endpoints del pedido no aceptan invitados. No afecta al link «Pagar su pedido» de los mails. Se prende primero en Preview/staging y en producción sólo tras la revisión de seguridad del aislamiento de pedidos. Ver `src/lib/compra-invitado-flag.ts`. |

Los flags nuevos van en Vercel Flags, no como variable `=1`.

Detalle del esquema `shop` (rol, permisos, migración base y pasos de
despliegue): `docs/una-base-esquema-shop.md`.

**Rol admin del Shop**: en Clerk → Users → Metadata → Public, `{"role":"admin"}`.
Habilita el modo edición de la home (`/`): editar cada sección in-place, sin
pasar por el CRM (server actions en `src/lib/home-acciones.ts`).

## Imágenes de la home (R2)

El admin sube imágenes desde el editor in-place de la home (`/`, sección por
sección). El flujo es: el navegador redimensiona la imagen a una variante
webp de 1600 px, pide al servidor una URL PUT prefirmada
(`firmarSubidaImagenHome`, `src/lib/home-acciones.ts`) y sube el archivo
directo al bucket público `shop-media`, bajo el prefijo `home/{tenant}/`. La
URL pública resultante se guarda recién al pulsar "Guardar" en el Dialog de
la sección. No hay borrado de objetos huérfanos (si se cancela después de
subir, el objeto queda aceptado en el bucket).

**CORS del bucket** (Cloudflare R2 → `shop-media` → Settings → CORS): agregar
los orígenes del Shop de forma explícita — producción, `http://localhost:3000`
y cualquier preview que se vaya a probar — con `AllowedMethods: ["PUT"]` y
`AllowedHeaders: ["content-type"]`, sin comodín. Conservar los orígenes que ya
usa el CRM. Referencia: `apps/admin/docs/DEPLOY.md`.

El pool de conexiones es un singleton (se reusa; uno por request agotaría las
conexiones de Postgres). Está cacheado **junto a la URL con la que se creó**, así
que si cambiás de base en el `.env.local` se reconecta solo en la próxima query
y lo avisa por consola — no hace falta reiniciar `next dev`.

Migraciones:

```bash
npm run db:generate   # genera SQL en drizzle/ a partir de src/db/schema.ts (no conecta a ninguna base)
npm run db:migrate    # las aplica usando MIGRATE_DATABASE_URL (rol dueño, conexión directa)
```

Catálogo en dev local: el Shop no tiene sync propia. Lo puebla la sync del CRM
local contra la misma base (botón del admin, o
`curl -H "Authorization: Bearer $CRON_SECRET" localhost:<puerto>/api/cron/alegra-sync`
desde `apps/admin`). Ver `docs/una-base-esquema-shop.md`, "Catálogo desde el CRM".

## Tareas programadas

| Tarea | Dónde corre | Cuándo |
|---|---|---|
| Reconciliar pagos MP | GitHub Actions — `.github/workflows/clientes-pagos-reconciliar.yml` | cada 15 min |

El catálogo no tiene tarea propia: lo sincroniza el CRM (`admin-alegra-sync`).

Secrets que hay que tener cargados en el repo (Settings → Secrets and variables
→ Actions):

| Secret | Para qué |
|---|---|
| `CLIENTES_BASE_URL` | Reconciliación de pagos: URL del Shop a la que pega el workflow. |
| `CLIENTES_CRON_SECRET` | Reconciliación de pagos: Bearer del endpoint. Mismo valor que `CRON_SECRET` en Vercel Production. |

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

> Parte del monorepo `crm-shop`: todos los comandos se corren parados en esta carpeta (`apps/clientes`).

## Deploy

Esta app vive en `apps/clientes` del monorepo `crm-shop`. En su proyecto de Vercel, **Root Directory = `apps/clientes`**; Install y Build Command quedan en sus valores por defecto. El Ignored Build Step evita redeploys cuando el cambio no toca esta carpeta. Los workflows programados están en `.github/workflows/clientes-*.yml` de la raíz y usan secrets con prefijo `CLIENTES_`.

Instrucciones para agentes: `AGENTS.md` de esta carpeta y el de la raíz del repo.
