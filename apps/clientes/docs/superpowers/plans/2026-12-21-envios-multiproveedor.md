# Envíos con varios transportistas — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** cotizar, cobrar y despachar envíos nacionales con transportistas intercambiables; el primero, Correo Argentino.

**Architecture:** el CRM guarda el método `transportista`, el CP de cada sucursal y los valores típicos por categoría, y despacha pidiéndoselo al Shop por `/api/internal/envios`. El Shop tiene el único cliente HTTP: pide tarifas antes de `planEnvio` y las pasa como dato a `evaluarEnvio`, que sigue siendo puro y sincrónico.

**Tech Stack:** Next.js, Drizzle/Postgres, Redis, Vitest, `@myd-org/ui`.

**Spec:** `apps/clientes/docs/superpowers/specs/2026-12-21-envios-multiproveedor-design.md`

**Entrega:** tres ramas apiladas: `feat/envios-crm` (base del CRM), `feat/envios-tienda` (tareas 5 a 10) y `feat/envios-despacho` (tarea 4). Se mergean en ese orden; el despacho lee tablas y endpoints que crea la tienda.

## Global Constraints

- Migraciones: CRM `0122`, Shop `0054`. Nunca aplicarlas a una base remota desde estas tareas.
- Repo público: nada de secretos, datos reales ni hosts propios. `git add` con rutas explícitas; `.github/scripts/repo-guard.sh tree` debe pasar.
- Textos: CRM en usted; Shop neutro o `r("usted", "vos")`.
- Credenciales sólo en `apps/clientes/src/lib/envios/credenciales.ts`: `CORREO_API_USUARIO_<S>`, `CORREO_API_CLAVE_<S>`, `CORREO_CUSTOMER_ID_<S>`, `CORREO_ENTORNO` (`test` | `produccion`).
- Límites de Correo: 1 g a 50 kg, lado hasta 200 cm, suma hasta 300 cm. Tiempo máximo 4 s al cotizar y 15 s al cargar. Caché de tarifas 15 min; de sucursales 24 h.
- Sin transportistas activos, toda respuesta y todo pedido son idénticos a los de hoy.
- Los logs nunca llevan cuerpos, direcciones ni tokens.

## Review Focus

- El transportista no responde mientras el comprador confirma: la compra sigue o avisa `envio_cambio`; nunca queda un error 500 (tarea 8).
- CP escrito como CPA o con espacios (`b7600 abc`): se cotiza con `7600` (tarea 6).
- El operador aprieta dos veces «Cargar envío»: un solo envío (tarea 9).
- Pedido viejo o de «Envío rápido» abierto en el CRM nuevo: se ve y se factura igual que hoy (tarea 1).
- El comprador cambia el carrito después de elegir expreso o sucursal: si la opción ya no existe, vuelve a la opción por defecto y se le muestra (tarea 7).

---

### Task 1: CRM — migración 0122 y lectura de `envio_detalle` v2

**Files:** Create `apps/admin/drizzle/0122_envios_transportistas.sql`; Modify `apps/admin/src/db/schema.ts`, `src/lib/envio-snapshot.ts`, `src/lib/factura-emitir.ts`, `src/lib/pedidos-repo.ts`, `src/lib/metodos-envio-repo.ts`; Test `src/lib/envio-snapshot.test.ts`, `factura-emitir.test.ts`, `test/integration/envios-transportistas-0122.integration.test.ts`

**Interfaces — Produces:**
`transporteDePedido(fila: { envioMetodo; envioDetalle }): TransportePedido | null` con `{ proveedor, cuenta, servicio, entrega: "domicilio" | "sucursal", nombre, precio, diasMin, diasMax, sucursal: { codigo, nombre, direccion } | null, bulto: { pesoG, altoCm, anchoCm, largoCm, estimado }, alegra: { itemId, ivaPct } }`. `envioDePedido` sigue devolviendo null para v2. `envioParaFactura` usa `nombre` en la línea «Envío — <nombre>». `confirmarEnvioTx` devuelve false sin registrar error con `v: 2`. El repo de métodos por zona filtra `tipo = 'tarifa_zona'` en lectura, edición y borrado.

- [ ] Tests: v2 completo se lee; v2 sin `bulto` o con `v: 3` da null; v1 sin cambios; línea de factura v2 = `costo / 1.21`; `gratis` (costo 0) no agrega línea; CHECKs de la migración (transportista exige `proveedor` y `sucursal_origen`; `tarifa_zona` exige provincia).
- [ ] Implementar, `npx tsx scripts/drizzle-snapshot.ts`, unit e integración en verde, commit.

### Task 2: CRM — valores típicos por categoría y CP de sucursal

**Files:** Create `src/lib/categoria-datos-envio.ts` (puro), `categoria-datos-envio-repo.ts`, `src/app/api/admin/envios/categorias/route.ts`, `src/components/admin/envios/ValoresTipicosCard.tsx`; Modify la página de Envíos, y el repo, la validación y el formulario de sucursales. Tests al lado de cada uno.

**Interfaces — Produces:** `GET` → `{ categorias: { id, nombre, ruta, propio: Valores | null, heredadoDe: string | null, sinDatos: number }[] }`; `PUT { categoriaId, valores: Valores | null }`; `Valores = { pesoKg, altoCm, anchoCm, largoCm }`, los cuatro obligatorios, con los rangos de `validarDatosEnvioManual`. `sucursales.cp`: 4 dígitos o vacío.

- [ ] Tests: validación, herencia de la ascendiente más cercana, categoría de otro tenant = 404, borrar con `null`. Implementar, commit.

### Task 3: CRM — alta del transportista

**Files:** Create `src/lib/transportistas.ts` (catálogo y validación), `transportistas-repo.ts`, `src/app/api/admin/envios/transportistas/route.ts` y `[id]/route.ts`, `src/components/admin/envios/TransportistasCard.tsx`.

**Interfaces — Produces:** `TransportistaDto = { id, proveedor, nombre, activo, orden, sucursalOrigen, servicios, entregas, recargoPct, recargoFijo, gratisAplica, itemAlegraId, itemAlegraIva }`. Slug = `<proveedor>-<sucursal>`. Se crea con `gratisAplica: true` e inactivo. Activar exige ítem de Alegra y CP de la sucursal.

- [ ] Tests de validación y de rutas (sección, tenant, 409 por duplicado). Implementar, commit.

### Task 4: CRM — cargar envío desde el pedido

**Files:** Modify `src/lib/shop-destino.ts` (+ su lectura de servidor), `src/db/shop-schema.ts` (`shop.envios`, columnas `entrega_*`), `src/lib/pedidos-repo.ts`, `PedidoDetalle.tsx`; Create `src/lib/direccion-partes.ts`, `src/lib/envio-despacho.ts`, `src/app/api/admin/pedidos/[id]/envio/route.ts`, `src/components/admin/pedidos/DespachoTransportista.tsx`.

**Interfaces — Consumes:** `POST /api/internal/envios`, `PATCH /api/internal/envios/[pedidoId]` (tarea 9). **Produces:** `resolverDestinoDeSitio(tenantId, fila, env, sitioOrigen): DestinoShop | null`; `separarDireccion("San Martín 1234 2° B") → { calle, altura, piso, depto }`.

- [ ] Tests: ruteo a un solo Shop y sin caer a otro si no hay coincidencia; separación de direcciones (con altura, sin altura, «9 de Julio 850», «Ruta 11 km 5»); la ruta exige sección y tenant y traduce errores. Implementar, commit.

### Task 5: Shop — migración 0054 y datos de entrega del pedido

**Files:** Create `apps/clientes/drizzle/0054_envios_transportistas.sql`; Modify `src/db/schema.ts`, `src/db/crm.ts`, `crm-contrato.json`, `src/lib/pedidos.ts`, `src/app/api/pedidos/route.ts`.

**Interfaces — Produces:** `orders.entrega_cp|provincia|piso|depto`; tabla `shop.envios` (§4.6 de la spec) con índice único parcial `order_id WHERE estado <> 'reemplazado'`.

- [ ] Tests: el pedido guarda los cuatro datos; el cuerpo sin ellos sigue funcionando. Implementar, commit.

### Task 6: Shop — contrato, bulto y adaptador de Correo

**Files:** Create en `src/lib/envios/`: `tipos.ts`, `bulto.ts`, `credenciales.ts`, `correo-hosts.ts`, `correo-token.ts`, `correo-argentino.ts`, `index.ts`, `datos-producto.ts`, `tarifas.ts`, `cp.ts`, con sus tests.

**Interfaces — Produces:**
`armarBulto(lineas: { qty; pesoKg; ladosCm: [n,n,n]; estimado }[]): Bulto`; `dentroDeLimites(b: Bulto, l: Limites): boolean`; `cp4(v): string | null`; `proveedorEnvio(id, cuenta): ProveedorEnvio | null`; `datosEnvioDeProductos(ids): Promise<Map<string, DatosProducto>>`; `pedirTarifas(...): Promise<TarifasTransportista[]>`, que nunca lanza.

- [ ] Tests: perfil 100×5×5 + caja 10×10×10 = 100×10×10; una línea apilada sobre el lado menor; límites; token renovado una vez ante 401; `rates` del manual → `Tarifa[]`; 5xx y demora → `[]`; guarda de que nadie más lee las variables. Implementar, commit.

### Task 7: Shop — opciones en `evaluarEnvio`, `planEnvio` y cotizar

**Interfaces — Consumes:** `TarifasTransportista`. **Produces:** `EnvioEvaluado.opciones?`, `.opcionId?`, `.transporte?`; `planEnvio({ …, transportes, opcionId })`; `/api/carrito/cotizar` acepta `envioOpcion` y `envioSucursal`.

- [ ] Tests: sin transportistas, resultado `toEqual` al actual; zona + transportista con y sin elección; opción inexistente cae a la de defecto; gratis sólo en la más barata; regla por localidad; recargo. Implementar, commit.

### Task 8: Shop — checkout y pedido

**Files:** Modify `CheckoutClient.tsx`, `useCotizacion.ts`, `api/pedidos/route.ts`, `pedidos.ts`, `envio-snapshot.ts`; Create `components/checkout/OpcionesEnvio.tsx`, `api/envios/sucursales/route.ts`.

- [ ] Tests: `armarTransportePedido` produce la v2 exacta de la spec; opción ausente o precio distinto → `409 envio_cambio`; a sucursal sin código → 422; transportista caído al confirmar. Implementar, commit.

### Task 9: Shop — endpoints internos de despacho

**Interfaces — Produces:** `POST /api/internal/envios { pedidoId, accion, destinatario, direccion, bulto, valorDeclarado, operador } → { estado, referencia }`; `PATCH /api/internal/envios/[pedidoId] { tracking }`; `GET /api/internal/envios/proveedores`.

- [ ] Tests: secreto; doble carga simultánea = un envío; sin respuesta → `sin_confirmar`; reintento con «ya importada» → `cargado`; reemplazo usa `<número>-2`. Implementar, commit.

### Task 10: Shop — seguimiento, Mi cuenta y mail

**Files:** Create `src/app/api/cron/envios-seguimiento/route.ts`, `.github/workflows/clientes-envios-seguimiento.yml`; Modify el detalle del pedido en Mi cuenta y los mails.

- [ ] Tests: el cron exige `CRON_SECRET`, saltea entregados y cancelados y un fallo no corta la tanda; el mail sale una vez. Implementar, commit.

### Cierre

- [ ] Unit, integración, lint, tipos y build de ambas apps; `repo-guard.sh tree`; revisión independiente de cada rama; PRs a `staging`.
