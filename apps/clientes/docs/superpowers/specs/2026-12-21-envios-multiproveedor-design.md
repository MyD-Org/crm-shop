# Envíos con varios transportistas (primero Correo Argentino)

Fecha: 2026-12-21 · Estado: aprobado e implementado; falta la prueba real con Correo (entrega 0).
Shop = `apps/clientes`. CRM = `apps/admin`. MiCorreo = plataforma de envíos de Correo Argentino, con API y con web.

**[D]** = decidido por el dueño del producto. **[P]** = propuesta de este documento, corregible al aprobarlo.

## 1. Intención

Fuera de las zonas de «Envío rápido» el checkout dice «a coordinar», sin precio, y cada venta al interior se cotiza a mano. Queremos que el comprador vea el precio, elija y pague el envío junto con la compra, y que el operador despache desde el CRM.

**Objetivos**
- Cotizar y cobrar envíos a todo el país.
- Sumar otro transportista = un adaptador, su registro, sus credenciales y su alta en el CRM; sin tocar checkout, pedido ni factura.
- Un fallo del transportista nunca impide comprar.

**Fuera de alcance**
- Un segundo transportista, varios bultos por pedido, seguro, devoluciones y retiro a domicilio por parte de Correo.
- Pagar, imprimir la etiqueta o anular por API: MiCorreo no lo ofrece.
- Anticipar la tarifa del transportista en la ficha. En el carrito, sólo si ya se conoce el código postal (CP).

**Sería un fracaso** cobrar un envío que no se puede despachar, cargar dos veces el mismo envío, o romper «Envío rápido» o los pedidos existentes.

## 2. Enfoques

| Enfoque | A favor | En contra |
|---|---|---|
| **A. Contrato común + un adaptador por transportista (elegido)** | Mismo patrón que `lib/pagos`; el núcleo no conoce a ninguno | Hay que pasar de «el primer método que aplica» a «lista de opciones» |
| B. Integrar Correo directo en el checkout | Menos código hoy | El segundo transportista obliga a rehacerlo |
| C. Agregador externo | Varios transportistas de una vez | Otro proveedor, otro costo y no usa la cuenta que ya existe |

## 3. Restricciones

- El CRM es dueño del esquema `public`; el Shop, de `shop`. Las migraciones se aplican a mano antes de mergear.
- Repo público: sin secretos, hosts propios ni datos reales.
- El cliente HTTP y las credenciales viven **sólo en el Shop**. El CRM se lo pide por `/api/internal/*`.
- De la API de MiCorreo:
  - Token por usuario y contraseña de API; además un `customerId` por cuenta.
  - El origen del despacho es el de la cuenta: una cuenta por sucursal.
  - Cotiza un bulto de 1 g a 50 kg, lados de hasta 200 cm y suma de hasta 300 cm.
  - Cargar un envío devuelve sólo la fecha: ni etiqueta ni número de seguimiento.
  - Repetir `extOrderId` responde «ya fue importada».
  - El seguimiento es un GET con cuerpo JSON, que `fetch` no permite: usar `node:https`.
  - Piso y departamento: 3 caracteres.

## 4. Diseño

### 4.1 Datos en el CRM (migración 0122)

- `metodos_envio`:
  - `tipo` admite también `transportista`.
  - Columna nueva `proveedor text`: obligatoria si `tipo = 'transportista'`, NULL si no (CHECK).
  - `provincia_clave` pasa a opcional, pero sigue obligatoria para `tarifa_zona` (CHECK).
  - `sucursal_origen` obligatoria para `transportista` (CHECK) y único `(tenant_id, proveedor, sucursal_origen)`: un método por transportista **y sucursal**, porque cada sucursal tiene su cuenta de MiCorreo y su cuenta de Alegra, con su propio ítem «Envío». **[P]** Se empieza sólo con Mar del Plata (`mdp`).
  - Se mantiene la regla «activo exige ítem de Alegra».
- `config` (jsonb) de un transportista: `{ "servicios": ["CP"], "entregas": ["domicilio","sucursal"], "recargoPct": 0, "recargoFijo": 0 }`. `EP` (expreso) se habilita sólo si la entrega 0 confirma que `/rates` lo cotiza: en el manual sólo aparece en `/rates/packages`. Validado al guardar; el Shop descarta lo que no entiende.
- `sucursales.cp text`: CP de origen. Sin CP no se cotiza desde esa sucursal.
- Tabla nueva `categoria_datos_envio (tenant_id, categoria_id → shop_categories ON DELETE CASCADE, peso_kg, alto_cm, ancho_cm, largo_cm, updated_at)`: PK `(tenant_id, categoria_id)`, los cuatro valores obligatorios y positivos. **[D]** valores típicos por categoría.
- `GRANT SELECT` a `shop_app` sobre las columnas necesarias de `catalog_datos_envio`, `categoria_datos_envio` y `sucursales.cp`. Actualizar `crm.ts` y `crm-contrato.json`.

Compatibilidad: el Shop actual ignora los tipos que no conoce (`sucursales-repo.ts`, filtro `tarifa_zona`), así que el CRM puede salir primero.

### 4.2 Peso y medidas de cada producto

1. Peso **y** tres lados reales de `catalog_datos_envio`.
2. Si falta cualquiera de los cuatro, el juego completo de la categoría del producto en la tienda (`catalog_overlay.categoria_id`); si esa no tiene, el de la ascendiente más cercana. **[P]** No se mezclan datos reales y típicos.
3. Si no hay ninguno, el carrito no se cotiza con transportistas.

**Bulto** (función pura `lib/envios/bulto.ts`): un solo paquete por pedido.
- Peso = suma de peso × cantidad, en gramos, redondeado hacia arriba.
- Una línea: unidades apiladas sobre el lado menor. Varias **[P]**: el lado mayor es el más largo de todos los productos; los otros dos, iguales entre sí, cubren el volumen restante, y nunca son menores que el mayor «lado medio» y el mayor «lado menor» entre los productos (con los lados de cada uno ordenados). Ejemplo: un perfil de 100×5×5 cm y una caja de 10×10×10 dan 100×10×10, no un cubo de 100. Si el volumen entra en un cubo mayor que el lado más largo, se usa el cubo.
- Las cantidades llegan siempre enteras (`normalizarLineas`).
- No se usa `/rates/packages`: el peso total de su ejemplo en el manual no coincide con la suma de los bultos. Armar el bulto acá sirve además para cualquier transportista.
- Guarda si usó valores típicos (`estimado`). Fuera de los límites del transportista: sin opciones.

### 4.3 Contrato del transportista (`lib/envios/`)

```ts
interface ProveedorEnvio {
  configurado(): boolean;                     // ligado a una cuenta (sucursal)
  cotizar(p: { cpOrigen: string; cpDestino: string; bulto: Bulto }): Promise<Tarifa[]>;
  sucursales?(provinciaClave: string): Promise<SucursalTransportista[]>;
  crearEnvio?(e: EnvioACrear): Promise<{ referencia: string; tracking: string | null }>;
  seguimiento?(tracking: string): Promise<EventoEnvio[]>;
}
interface Tarifa {
  servicio: string;                           // "CP" | "EP" en Correo
  entrega: "domicilio" | "sucursal";
  nombre: string; precio: number;             // final, con IVA
  diasMin: number | null; diasMax: number | null; validoHasta: string | null;
}
```

- `index.ts` registro y `proveedorEnvio(id, cuenta)`; `credenciales.ts` único lugar que lee el entorno.
- Variables: `CORREO_API_USUARIO_<S>`, `CORREO_API_CLAVE_<S>`, `CORREO_CUSTOMER_ID_<S>` y `CORREO_ENTORNO` (`test` | `produccion`, compartida). `<S>` = sucursal, como en pagos. Sin alguna, no está configurado. `CORREO_CUSTOMER_ID` se obtiene una vez con un script local; el email y la contraseña de la cuenta MiCorreo no se guardan.
- Adaptador `correo-argentino.ts`: hosts en código por entorno, token en memoria con una renovación ante 401 (como `nave-token.ts`), tiempo máximo de 4 s al cotizar y 15 s al cargar. Los logs no llevan cuerpos ni datos personales.

### 4.4 Cotizar

`evaluarEnvio` es sincrónico y puro, y sigue así. Las tarifas se piden **antes** y entran como dato:

```
resolver destino y origen → pedir tarifas (async, con caché) → planEnvio({ …, tarifas }) → cotizar()
```

- `EnvioEvaluado` suma `opciones: OpcionEnvio[]`. Cada opción: `{ id, tipo: "zona" | "transportista", nombre, entrega, costo, precio, gratis, llegada, diasMin, diasMax }`. Los campos actuales `costo` y `metodo` pasan a describir la opción **elegida**.
- `id` estable: `zona:<slug>` o `<proveedor>:<servicio>:<entrega>`.
- `planEnvio` recibe `opcionId`. Sin elección, la primera según el orden de métodos y, dentro de un transportista, la más barata. Con sólo «Envío rápido» activo el resultado es idéntico al de hoy.
- Origen: el método aplica si su `sucursal_origen` es la que despacha. A diferencia de «Envío rápido», también con líneas a traer de otra sucursal. Si no se conoce el origen, se toma la del método y se verifica al crear el pedido.
- CP de destino: a domicilio, el del comprador. A sucursal, se muestra «desde» con el CP del comprador y, al elegir la sucursal, se vuelve a cotizar con el CP de esa sucursal; ese es el precio que se cobra.
- Precio = tarifa × (1 + `recargoPct`/100) + `recargoFijo`, redondeado hacia arriba al peso. Recargo inicial 0.
- Envío gratis **[P]**: manda la regla de la tienda. Hoy una regla por país o provincia, o un cupón, dan gratis el envío donde no hay método por zona; el transportista no puede empezar a cobrarlo. Por eso se crea con `gratis_aplica` **encendido**. Sólo sale gratis la opción más barata; las demás se cobran enteras. Apagarlo en el CRM avisa que contradice las reglas y cupones vigentes.
- Caché Redis de tarifas por proveedor, cuenta, CP y bulto: 15 min o `validoHasta`, lo que ocurra antes. Sin Redis, consulta directa. Los errores no se guardan.
- Si falla, tarda de más o falta el CP: no hay opciones de transportista; quedan las de zona o «a coordinar».
- `sinUbicar` (localidad con «Envío rápido» y dirección imprecisa) bloquea sólo si el comprador no eligió una opción de transportista.

### 4.5 Checkout y pedido

- El CP pasa a ser obligatorio para envío a domicilio cuando hay un transportista activo.
- Más de una opción: lista para elegir, con nombre, precio y días. «A sucursal» abre el selector, desde `GET /api/envios/sucursales?proveedor=&provincia=` (público, con límite de uso; caché de 24 h).
- `entregaDireccion` no cambia de formato: la calle firmada de «Envío rápido» depende de ese texto. Se agrega un campo opcional «Piso / depto».
- A sucursal se piden ciudad, provincia y CP, pero no la calle; `entregaDireccion` guarda la dirección de la sucursal.
- `POST /api/pedidos` suma `envioOpcion` y `envioSucursal` (código). El servidor vuelve a cotizar y valida la sucursal contra la lista. Si la opción ya no está o cambió el precio: `409 envio_cambio`, con la cotización nueva.
- Si al crear el pedido cambia la sucursal que despacha, también `409 envio_cambio`.

Migración del Shop 0054, columnas opcionales en `orders`: `entrega_cp`, `entrega_provincia`, `entrega_piso`, `entrega_depto`. Se guardan en todo envío, con o sin transportista.

`envio_detalle` pasa a ser una unión por `v`. La v1 no cambia. La v2:

```json
{ "v": 2, "tipo": "transportista", "metodoId": "…", "slug": "correo-argentino",
  "proveedor": "correo-argentino", "cuenta": "mdp", "servicio": "CP", "entrega": "sucursal",
  "nombre": "Correo Argentino Clásico", "tarifa": 9800, "precio": 9800,
  "diasMin": 2, "diasMax": 5, "sucursal": { "codigo": "XXX", "nombre": "…", "direccion": "…" },
  "bulto": { "pesoG": 1200, "altoCm": 20, "anchoCm": 20, "largoCm": 30, "estimado": true },
  "alegra": { "itemId": "…", "ivaPct": 21 }, "medioOnline": true }
```

(Valores inventados.) `envio_metodo` = slug. `envio_zona` y las fechas quedan NULL, y `confirmarEnvioTx` de ambas apps no hace nada con v2.

### 4.6 Envío despachado

Tabla nueva `shop.envios` (0054): `id`, `order_id`, `intento`, `proveedor`, `cuenta`, `referencia` (única por proveedor y cuenta), `estado` (`cargando` | `cargado` | `sin_confirmar` | `error` | `reemplazado`), `tracking`, `eventos jsonb`, `error`, `cargado_por`, fechas. Un pedido tiene a lo sumo un envío que no esté `reemplazado` (índice único parcial).

`referencia` = `extOrderId` = número de pedido en el primer intento y `<número>-2`, `-3`… en los siguientes.

- **Rechazo del transportista:** `error`. No se creó nada: se corrige y se reintenta con la misma referencia.
- **Sin respuesta:** `sin_confirmar`. «Reintentar» repite **los mismos datos** y la misma referencia; «ya fue importada» confirma que había entrado; cualquier otro rechazo al repetir deja la duda, no la resuelve. Los datos no se editan en ese estado.
- **Volver a cargar** (desde cargado, sin confirmar o error): pide confirmar que el anterior no figura o se anuló en MiCorreo, lo marca `reemplazado` y usa una referencia nueva. Viaja la referencia que vio el operador: si otro ya lo reemplazó, no se hace nada.

**CRM → Shop**, con el secreto que ya comparten:
- `POST /api/internal/envios` `{ pedidoId, accion: "cargar" | "reintentar" | "reemplazar", destinatario, direccion, bulto, valorDeclarado, operador, referencia? }` → `{ estado, referencia }`. Reserva la fila antes de llamar al transportista.
- `PATCH /api/internal/envios/[pedidoId]` `{ tracking }` → anota o corrige el número.
- Ruteo: hace falta una función nueva en `shop-destino.ts` que devuelva URL interna y secreto de **un solo** Shop, el del `sitio_origen` del pedido; sin `sitio_origen`, el principal. Cada tienda necesita las credenciales de las sucursales desde las que vende; sin ellas, no ofrece el transportista.

`valorDeclarado` (obligatorio en la API) = total de los productos con IVA, sin el envío **[P]**. La entrega 0 comprueba si altera el costo.

Documentar ambos endpoints en el contrato de `platform`.

**Pantalla del pedido en el CRM**, en pedidos v2 confirmados o en preparación. Si el pago no figura aprobado (cuenta corriente, transferencia sin registrar), avisa pero no bloquea **[P]**:
1. «Cargar envío en Correo Argentino» abre un formulario precargado. Calle y altura se separan del texto y el operador las corrige; también ajusta peso y medidas, con aviso si eran estimados.
2. Al cargar, muestra los pasos en MiCorreo: pagar e imprimir.
3. Campo «Número de seguimiento». Guardarlo ofrece pasar el pedido a «En camino»; no lo hace solo.

El botón no es automático al cobrarse **[P]**. Cancelar un pedido con envío cargado avisa que hay que anularlo en MiCorreo.

**Factura:** `envioDePedido` y `envioParaFactura` aceptan v2; la línea queda «Envío — Correo Argentino Clásico». **Debe estar en producción antes de que el Shop escriba v2.**

### 4.7 Seguimiento

- `/api/cron/envios-seguimiento` cada 6 h por GitHub Actions, copia de `clientes-pagos-reconciliar.yml`. Consulta envíos `cargado` con número, de pedidos que no estén entregados ni cancelados y con menos de 60 días, en tandas.
- Guarda y muestra los eventos tal como los informa Correo. No los traduce a «en viaje» o «entregado»: el manual no trae la lista de eventos. El estado del pedido lo cambia el operador.
- Mi cuenta muestra transportista, número y eventos. Un mail al comprador al anotar el número por primera vez.

### 4.8 Pantallas de configuración en el CRM

- Configuración › Envíos: alta del transportista (servicios, entregas, recargo, ítem de Alegra, gratis, activo) y CP de cada sucursal. Indica si faltan credenciales, vía `GET /api/internal/envios/proveedores`.
- Valores típicos: tabla de categorías con peso y lados, cuántos productos dependen de cada una y de quién heredan.

## 5. Privacidad y seguridad

- A MiCorreo se envían nombre, teléfono, email y dirección del comprador sólo al cargar el envío. Al cotizar viajan CP, peso y medidas.
- El precio, el bulto y la sucursal nunca se toman del navegador.
- Endpoints internos con comparación segura del secreto, y el pedido siempre filtrado por tienda.

## 6. Activación y vuelta atrás

Sin flag nuevo. Condiciones para que se vea: flag existente `envio-por-zona` encendido, método activo en el CRM, credenciales de la sucursal y CP de origen. Volver atrás = desactivar el método; los pedidos ya hechos conservan su envío y se siguen despachando.

## 7. Entregas

| # | App | Contenido | Necesita |
|---|---|---|---|
| 0 | — | Prueba descartable contra el ambiente de test | Credenciales |
| 1 | CRM | Migración 0122, pantalla de valores típicos, CP de sucursal, lectura y factura de v2 | — |
| 2 | Shop | Migración 0054; el pedido guarda CP, provincia, piso y depto | — |
| 3 | Shop | Contrato, bulto, credenciales y adaptador, sin uso | 0, 1 |
| 4 | Shop | Opciones en cotizar, checkout y pedido; endpoints internos | 2, 3 |
| 5 | CRM | Alta del transportista, cargar envío y número de seguimiento | 4 |
| 6 | Shop | Seguimiento, Mi cuenta y mail | 5 |

Cada una es un PR a `staging`. Se activa con 1 a 5 en producción.

**Pruebas:** funciones puras con casos (bulto, herencia de categoría, parseo de dirección, opciones); adaptador con `fetch` simulado; caracterización de que con sólo «Envío rápido» nada cambia; contrato v1/v2 en ambas apps. Aceptación en staging: carrito a CP 2000 con opciones a domicilio y a sucursal, compra, carga desde el CRM y envío visible en MiCorreo de test.

## 8. A comprobar en la entrega 0

| Supuesto | Si es falso |
|---|---|
| La tarifa incluye IVA | El adaptador lo suma |
| El número impreso en la etiqueta sirve para el seguimiento | El CRM pide el dato que corresponda |
| Repetir `extOrderId` responde el error de duplicado | Reintentar sólo a mano |
| `/rates` acepta el bulto ya armado | Ajustar el adaptador |
| `/rates` devuelve `EP` y la importación lo acepta | Se ofrece sólo `CP` |
| `/agencies` devuelve el CP de cada sucursal | Cotizar con el CP del comprador |
| El valor declarado no cambia el costo | Decidir de nuevo qué valor declarar |

## 9. Queda a criterio de quien construye

Nombres internos, textos finales, diseño visual dentro del sistema existente, tamaño de tandas y forma de compartir el parseo de direcciones.
