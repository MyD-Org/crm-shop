# Home vidriera y trato por marca

Fecha: 2026-12-06. Change: `home-vidriera`.

## Por qué

La tienda recibe tráfico de Instagram, pero esas visitas no compran. En los 30 días al 30/11, 670
personas entraron desde la app de Instagram: 286 vieron un producto, 16 agregaron algo al carrito y
ninguna inició la compra. Casi todas entran por la home, se quedan unos 100 segundos y recorren 4 o
5 páginas: vienen a curiosear, no a buscar un producto puntual.

Hoy la home es un catálogo pasivo: quien entra busca y obtiene resultados. Este cambio la convierte
en una vidriera que propone qué comprar. Además, la tienda pasa a hablarle de **vos** al cliente de
Luz Atlántica, que es el tono de sus redes, mientras las tiendas de otras empresas siguen de usted.

## Qué cambia

### 1. Trato por marca (`lib/registro.ts`)

- `shop_marca.registro` acepta `"usted"` o `"vos"`.
  - Se edita en CRM › Tienda online › Marca › «Trato con los clientes».
  - Si no se elige, vale el de la base de la marca: vos para "central", usted para "generica".
- Cómo se escriben los textos:
  - Preferir el texto **neutro**, que sirve igual a todas las marcas.
  - Cuando el trato importa, `r(usted, vos)` con las dos versiones juntas.
  - La guía está en `docs/registro-por-marca.md`.
- La guarda `sin-voseo` acepta el voseo sólo dentro de `r(…)`, `elegirRegistro(…)` o una clave `vos:`.
- El contrato con el CRM está en `__fixtures__/marca-contrato.json`, igual en las dos apps.

### 2. Secciones de vidriera (`lib/vidriera/`, `components/home/vidriera/`)

Todas se editan desde la home en modo edición. Se guardan en `shop.home_content`, sin migración.

| Sección | Qué muestra | Cuándo no se dibuja |
| --- | --- | --- |
| `ofertaSemana` | El producto de la pauta. Lleva su video vertical, variantes en pastillas («100 W / 150 W / 200 W»), cuenta regresiva, precio con transferencia y cuotas, y los botones «Comprar ahora» y «Agregar al carrito». | Si ya pasó la fecha de fin, o si ninguna variante se puede vender. |
| `reels` | «Lo viste en Instagram»: videos verticales, cada uno con su producto y un «+». En el celular suma círculos de historias y un visor a pantalla completa con sonido. | Si no hay videos. |
| `combos` | Productos con su cantidad que entran juntos al carrito (`addItems`). El total es el mismo que cotiza el carrito, incluido el descuento por cantidad de la campaña. | Por combo, si falta un producto o alguno no se puede vender. |
| `regalos` | Una repisa por presupuesto, con pestañas armadas por cortes de precio. El texto superior admite `{dias}` («Faltan 18 días para Navidad»). | Si ya pasó la fecha de fin, o si no quedan productos con stock. |
| `puertas` | Entradas grandes por tipo de cliente («Para tu casa» y «Para el gremio»). | Si no hay entradas. |

Orden por defecto:

> hero → `ofertaSemana` → `reels` → promociones → … → `combos` → ambientes → destacados → `regalos` → tienda oficial → `puertas` → …

En una home que ya tiene un orden guardado, cada sección nueva entra detrás de la que la precede en
el orden por defecto (`completarOrden`).

Los valores por defecto de la base "central" arrancan con productos reales: galponeras UFO King,
combo durlock, kit de emergencia, guirnalda y regalos de Navidad. En una tienda genérica, la
vidriera nace oculta.

### 3. Videos

- Se suben desde el editor directo al bucket de medios con `firmarSubidaVideoHome`:
  - formato MP4 o WebM, hasta 40 MB;
  - el key lo arma el servidor: `home/{tenant}/video/{uuid}.mp4`.
- La política de seguridad suma `media-src` con los hosts de medios.
- En la home, un video:
  - empieza a cargar recién cuando se acerca a la pantalla;
  - se reproduce sin sonido mientras está a la vista y se pausa al salir;
  - con «reducir movimiento» del sistema, no arranca solo.

### 4. Compra directa y envío gratis

- «Comprar ahora» (`components/carrito/BotonComprarAhora.tsx`):
  - suma el producto al carrito, salvo que ya esté, y va al checkout;
  - se muestra en la oferta de la semana, en el visor de videos y en la ficha de producto.
- Carrito: debajo de la barra de envío gratis, que ya existía, sugiere un producto que cubre lo que
  falta (`sugerenciaEnvioGratis`):
  - tiene stock y no está en el carrito;
  - cuesta lo mismo o más que lo que falta, pero no más del triple;
  - entre los que cumplen, es el más barato.

## Decisiones

- **No se embeben publicaciones de Instagram.** El script de Instagram es pesado, la publicación
  embebida no permite comprar y saca al visitante de la tienda. Se usan videos propios conectados al
  producto.
- **El combo no tiene un precio propio.** Su precio es la suma que cobra el carrito. Si se quiere
  un precio de combo, se arma una campaña de precios en el CRM y se refleja sola.
- **La escasez es siempre real.** No se muestran unidades inventadas ni un «quedan pocos» falso.
- **Los textos de la vidriera son contenido de cada tienda** y se escriben con su trato. Los textos
  fijos del código son neutros.

## Pendiente

- Subir los videos de cada sección desde el editor. En el repo no hay archivos de video.
- Medir con PostHog: comparar la home nueva contra la anterior con un flag, mirando el paso del
  carrito a la compra.

## Revisión del 08/12: genérica y sin contenido en el código

Después de ver la vidriera cargada en staging se decidió que nada de una campaña viva en el código:

- **La vidriera arranca vacía y oculta en toda tienda**, también en la base "central"
  (`VIDRIERA_OCULTA` en `home-defaults.ts`). Al desplegar no se prende nada sola: cada sección se
  muestra desde el editor cuando su contenido está curado. Los títulos por defecto son neutros.
- **Videos con producto** (`reels`): deja de llamarse «de Instagram» en el editor y en los textos
  por defecto. Un video con producto que no se puede vender se saca (`videosConProducto`): la
  sección promete un «+» que lo suma al carrito. Un video sin producto a propósito sigue solo.
- **Repisa por presupuesto** (`regalos`): la ocasión es contenido. Suma foto de fondo (`fondo`, se
  oscurece con el color de la marca) y el texto del botón (`linkTodosTexto`, por defecto «Ver más»).
- **Metas del carrito** (`metasCompra`, `lib/metas-compra.ts`): «comprando desde $ X» pasa algo
  (un sorteo, un regalo por compra). Se editan desde «Metas del carrito» en la barra de edición:
  monto, texto mientras falta (con `{monto}`), texto al llegar, desde/hasta y un enlace a las
  bases. Se ven en el carrito como una barra más, junto a envío gratis y cuotas, medidas sobre los
  productos con impuestos (sin envío ni cupón). Hasta 3 a la vez.
