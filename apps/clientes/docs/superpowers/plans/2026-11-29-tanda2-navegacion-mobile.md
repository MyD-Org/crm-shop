# Navegación mobile (tanda 2): menú inferior, header al subir, scroll infinito y buscador

> Para agentes: cada sección es una tarea con su commit. Se ejecutan en el orden indicado en
> `feat/ux-mobile-tanda2` (sale de `feat/ux-mobile-catalogo`, la tanda 1).

**Objetivo:** en el celular (debajo de `lg`), que buscar, filtrar, el carrito y la cuenta estén
siempre a mano, y que el catálogo se recorra sin paginar.

**Diseño elegido (29/11):** canvas "Tienda mobile — propuestas" (artifact
`Af2RQx8gpmbJre3QGTuexM`): header **1A** (dos filas), menú **2B** (cuatro ítems), catálogo **3A**
(scroll infinito) y buscador **4A** (sugerencias + «Ver los N resultados»). Desktop (`lg` en
adelante) no cambia salvo el buscador.

## Restricciones globales

- Textos nuevos en usted (`CLAUDE.md` de la raíz). Repo público: nada de datos reales ni dominios
  de producción en tests o docs.
- `components/catalogo/**` y `CatalogoClient.tsx` sin valores arbitrarios ni colores literales
  (`sin-literales.test.ts`). Colores siempre de tokens del tema (`bg-bg`, `text-text`, `accent`,
  `primary`…), nunca los hex del canvas.
- Componentes del DS (`@myd-org/ui` 0.66) antes que propios (`Dialog placement="sheet"`, `Button`,
  `Badge`, `ProductCardSkeleton`, `Skeleton`).
- Nunca dos barras fijas abajo: ficha, carrito y checkout tienen la suya (`data-barra-compra`,
  `data-sin-footer-mobile`, ver `globals.css`); ahí el menú inferior no se muestra.
- Tests: Vitest sin jsdom (módulos puros y rutas). `npm test`, `npx tsc --noEmit`, `npm run lint`
  parados en `apps/clientes`. `git add` con rutas explícitas; nada de `git add -A`.

---

### Tarea A — menú inferior (2B) y página Cuenta

- Barra fija abajo debajo de `lg`, 4 ítems: **Inicio** (`/`), **Categorías** (abre una hoja con las
  categorías del nav —las mismas de `categoriasNav`— y «Ver todo el catálogo»), **Carrito**
  (`/carrito`, contador de unidades del `CartContext`) y **Cuenta** (`/cuenta`). Ítem activo según la
  ruta (Categorías activo en `/catalogo`, `/buscar`, `/marcas/*`). `aria-current="page"`, área táctil
  ≥ 44 px, `env(safe-area-inset-bottom)`.
- Se oculta donde ya hay barra de compra o no va footer (ficha, carrito, checkout). El contenido y el
  footer dejan lugar abajo para que nada quede tapado. El aviso del asistente (chat) se apoya encima
  del menú.
- Desaparece la píldora flotante «Ver carrito» de `BarraCarritoMobile` (la hoja que abre la ficha
  con `abrirHojaCarrito` sigue). Debajo de `lg`, el header deja de mostrar la cuenta y el carrito
  (ya están en el menú).
- Antes de crear `/cuenta`, leer `mi-cuenta/layout.tsx`, `mi-cuenta/page.tsx` y el gate de `proxy.ts`: si `/mi-cuenta` puede mostrar la tarjeta sin sesión, el ítem apunta ahí y no se crea una segunda URL de cuenta. El hub (sirve también en desktop, sin link desde allí): con sesión, nombre y «Mis cosas» (Mis
  pedidos, Favoritos si el flag lo habilita, Direcciones, Facturas si es cuenta corriente, Cerrar
  sesión); sin sesión, tarjeta «Ingrese para ver sus pedidos…» con Ingresar (modal de Clerk) y Crear
  cuenta. Siempre «Ayuda y contacto»: WhatsApp, locales y redes (de la fila `footer`), Envíos y
  pagos, Términos, Privacidad, **Botón de arrepentimiento**, **Defensa del Consumidor** y el QR de
  Data Fiscal si está cargado (lo legal del footer queda a dos toques desde el catálogo infinito).
  Reusar `columnasFooter` / `getDatosFooter` / `getDatosLegales`; no duplicar listas.

### Tarea B — buscador con sugerencias (4A)

- Con texto escrito, el desplegable muestra arriba hasta 4 **sugerencias de búsqueda** que completan
  lo escrito (lo agregado en negrita): búsquedas frecuentes reales que empiezan con el texto y la
  categoría que más aparece entre los productos encontrados («reflector en **Iluminación**», que
  lleva a la búsqueda filtrada por esa categoría). Debajo, una fila destacada **«Ver todos los
  resultados para «x»»** (el mismo destino que Enter). Abajo, 3 productos.
- **Sin número en la fila** (decisión 29/11): con `busqueda-ia` el Enter pasa por `/buscar` y su
  plan, así que el total del autocompletar no es el del Enter. Prometer un número que después no
  coincide es peor que no darlo.
- Sin texto, la guía de hoy («Puede buscar por» + «Búsquedas frecuentes») no cambia.
- Sin cambiar el contrato de `GET /api/shop/catalogo` (lo usan los destacados del home): la
  categoría sale de los productos que ya devuelve. Las búsquedas frecuentes, de
  `/api/shop/busquedas-frecuentes` (ya se piden para la guía; sólo con el flag `busqueda-ia`; sin
  ellas, sólo la categoría y la fila «Ver todos»).
- Teclado: flechas recorren sugerencias, la fila «Ver todos» y productos; Enter sobre una
  sugerencia busca esa sugerencia. Lógica de armado en un módulo puro con tests.

### Tarea C — header que vuelve al subir (1A)

- Debajo de `lg`: al bajar, el header se va con el scroll (como hoy). Apenas se sube un poco
  (umbral ~8 px, con `requestAnimationFrame` y sin re-render por cada píxel), aparece una barra fija
  arriba con el buscador (mismo estado de texto que el del header) y, **en el catálogo**, una segunda
  fila: **Filtros (n)** (abre la misma hoja), **Ordenar** (elige el orden; una sola navegación) y el
  total («8.016 productos»). Al bajar se esconde con transición (`motion-safe`). Arriba de todo no
  se muestra (está el header real).
- Una sola barra fija, en `HeaderVista`, con un hueco (slot) para la fila del catálogo: `CatalogoClient` la manda con un portal. Así alto y animación son uno solo.
- No se esconde mientras el buscador tiene foco ni con la hoja de filtros abierta (el teclado y el bloqueo de scroll disparan eventos de scroll).
- `BarraProgresoNavegacion` sigue por encima de todo.

### Tarea D — catálogo con scroll infinito (3A)

- Debajo de `lg` la paginación se reemplaza por carga automática: al acercarse al final
  (`IntersectionObserver`) llegan los 24 siguientes del mismo estado del catálogo, con 4 siluetas al
  final y «Mostrando 48 de 8.016». Desktop sigue con la paginación.
- La grilla acumula; un cambio de filtros/orden/búsqueda vuelve a empezar.
- **Primero medir lo que pasa hoy:** volver desde un producto en el dev server (¿vuelve la grilla acumulada y el scroll por la caché del router?). Leer las guías de `node_modules/next/dist/docs` sobre navegación y caché del router. Si ya vuelve bien, `hasta` sólo hace falta al recargar.
- **Volver desde un producto al mismo lugar:** la URL guarda hasta dónde se cargó con
  `history.replaceState` (parámetro `hasta=N`, sin navegar) y la página con `hasta` renderiza las
  páginas 1..N juntas (tope 10) para que la restauración de scroll del navegador caiga en su lugar.
  `hasta` no entra en el canonical ni en `indexable`, y **tampoco en la comparación de desfase de `CatalogoClient`** (`desfasado` → `router.refresh()` + silueta): si no, cada tanda borraría la grilla. Probarlo temprano.
- El final de la lista lleva un `<a href="?pagina=N+1">` real (lo sigue Google y sirve sin JS); el
  observer lo intercepta. «Volver arriba» aparece desde la segunda tanda.
- Error al cargar la siguiente: mensaje en usted y «Reintentar»; nunca un loop de pedidos.
- Los productos siguientes se piden a una ruta que arma los mismos datos que la página para la
  grilla: recuperar la extracción de la tanda 1 (`git show f93d6731:apps/clientes/src/lib/catalogo-armado.ts`) en vez de reescribirla. La ruta devuelve sólo productos (sin facetas) y no registra hits de búsqueda. Cada tanda cuesta la consulta entera (2–4 s): un solo pedido en vuelo, abortado al cambiar filtros.
