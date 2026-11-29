# Estados de carga y filtros de mobile en borrador — plan de implementación

> **Para agentes:** se ejecuta en la sesión (nativo), tarea por tarea. Pasos con `- [ ]`.

**Objetivo:** que cada navegación del catálogo (página, búsqueda, filtro, orden) se vea como carga, y que en la hoja de filtros de mobile nada navegue hasta "Aplicar".

**Arquitectura:** un registro cliente de navegaciones pendientes (`lib/navegacion-pendiente.ts`) que alimentan las transiciones del catálogo y del buscador del header; una barra de progreso fija lo lee y la grilla cambia a esqueleto. La hoja de filtros guarda todo en el borrador y pide en segundo plano una vista previa (total + facetas) a `GET /api/shop/catalogo/vista-previa`, que arma lo mismo que la página con `armarCatalogo` (extraído de `app/catalogo/page.tsx`).

**Stack:** Next 16.3 (App Router, Cache Components), React 19 (`useTransition`, `useSyncExternalStore`), `@myd-org/ui` 0.66 (`ProductCardSkeleton`, `Spinner`), Vitest sin jsdom (sólo módulos puros y rutas).

**Diseño acordado:** conversación del 29/11 (tanda 1): esqueleto + barra de progreso para página, búsqueda, filtros y orden; esqueleto en marcas; en la hoja todo espera a "Aplicar" y el botón dice "Ver N resultados" con el conteo del borrador.

## Restricciones globales

- Textos nuevos en usted (`CLAUDE.md`); en `components/catalogo/**` y `CatalogoClient.tsx` sin valores arbitrarios ni colores literales (`sin-literales.test.ts`).
- Las páginas siguen siendo URLs reales (`?pagina=` con `<a href>`): ctrl/cmd-clic y clic medio abren pestaña nueva como hoy.
- El fallback de marcas sigue midiendo ≥ `120vh` (scroll al tope, ver comentario en `app/marcas/[slug]/page.tsx`).
- La vista previa no escribe nada (ni hits de búsquedas frecuentes) y responde `Cache-Control: no-store`.

## Foco de revisión

1. Clic con modificador (cmd/ctrl/shift) o botón medio en la paginación: abre pestaña nueva, no navega en la actual.
2. Respuestas de la vista previa fuera de orden (tildar y destildar rápido): gana la última; la anterior se aborta.
3. Vista previa caída (500, red): el botón vuelve a "Aplicar" y las facetas quedan las de la URL; aplicar sigue andando.
4. Barra de progreso que no se apaga si la navegación falla o se cancela: el registro se limpia al desmontar y al terminar la transición.
5. Página de marca: la vista previa cuenta dentro de la marca, no en todo el catálogo.

---

### Tarea 1: registro de navegaciones pendientes + barra de progreso

**Archivos:** crear `src/lib/navegacion-pendiente.ts` (+ `.test.ts`), `src/components/BarraProgresoNavegacion.tsx`; modificar `src/app/layout.tsx`, `src/app/globals.css`.

**Interfaces producidas:**
- `crearRegistro(): { iniciar(id: string, destino: string): void; terminar(id: string): void; leer(): Pendiente; suscribir(fn: () => void): () => void }`, con `type Pendiente = { activo: boolean; destino: string | null }` (destino = el último iniciado).
- `esDestinoCatalogo(href: string): boolean` — `/catalogo`, `/buscar` y `/marcas/…` (path, ignora query).
- `useNavegarConCarga(): { navegar(href: string, opciones?: { scroll?: boolean }): void; pendiente: boolean }` — `useTransition` + `router.push`, publica en el registro mientras `pendiente`.
- `usePendienteGlobal(): Pendiente`.

- [ ] Test: `iniciar("a","/catalogo?q=x")` → `leer()` = `{activo:true, destino:"/catalogo?q=x"}`; `terminar("a")` → `{activo:false, destino:null}`; dos ids, termina uno → sigue activo con el destino del otro; `terminar` de un id desconocido no rompe; `esDestinoCatalogo("/buscar?q=a")` true, `("/producto/3")` false, `("/marcas/led?linea=x")` true.
- [ ] Implementar; barra: fija arriba (`z` sobre el header compacto), alto 2–3 px, color `primary`, animación indeterminada en `globals.css`, aparece tras 120 ms (sin parpadeo en navegaciones instantáneas), `role="progressbar"` + `aria-label="Cargando"`.
- [ ] `npx vitest run src/lib/navegacion-pendiente.test.ts` pasa; commit.

### Tarea 2: grilla con esqueleto y paginación con carga

**Archivos:** `CatalogoClient.tsx`, `catalogo/CatalogoProductos.tsx`, `catalogo/CatalogoSkeleton.tsx` (exporta `GrillaSkeleton`), `lib/navegacion-pendiente.ts` (`esClicSimple`).

- `GrillaSkeleton({ cantidad: number; vista: VistaCatalogo })`: mismas columnas que la grilla, `ProductCardSkeleton` `market`/`soft` según la vista.
- `CatalogoProductos` recibe `cargando` (reemplaza `navegando`): con `true` muestra `GrillaSkeleton` con `cantidad = productos.length` (mín. 4), `aria-busy`.
- `CatalogoClient`: `navegar`/`ir` usan `useNavegarConCarga`; `cargando = pendiente || desfasado || (global.activo && esDestinoCatalogo(global.destino))`.
- Paginación: `renderLink` propio que, en clic simple (`esClicSimple(e)`: botón 0 sin meta/ctrl/shift/alt), hace `preventDefault`, sube al inicio de resultados (`#resultados`, `scroll-mt` para el header compacto) y `navegar(href, { scroll: false })`.
- [ ] Test de `esClicSimple` (botón 0 sin teclas → true; con meta/ctrl/shift/alt o botón 1 → false); implementar; tests del catálogo pasan; commit.

### Tarea 3: búsqueda del header con carga

**Archivos:** `SearchAutocomplete.tsx`. `submit` y los chips de la guía usan `useNavegarConCarga().navegar`. Commit.

### Tarea 4: hoja de filtros en borrador + vista previa

**Archivos:** crear `src/lib/catalogo-armado.ts` (servidor), `src/app/api/shop/catalogo/vista-previa/route.ts` (+ test), `src/components/catalogo/useVistaPrevia.ts`; modificar `app/catalogo/page.tsx`, `lib/catalogo-borrador.ts` (+ test), `CatalogoFiltrosSheet.tsx`, `CatalogoClient.tsx`, `marcas/ProductosMarcaClient.tsx`.

- `armarCatalogo(params, { porPagina }): Promise<{ estado, pagina, facetas, filtrosSinBusqueda, contexto, pedido, conBusquedaIa, conCar }>` — todo lo que hoy arma `CatalogoResultados` hasta `facetas` (incluye `completarMarcas`, categorías de la búsqueda y locales). La página lo usa con `PRODUCTOS_POR_PAGINA`; la vista previa con `porPagina: 1`.
- Ruta: `GET` con los mismos parámetros que `/catalogo` → `{ total: number; facetas: Facetas }`, `no-store`; error → 500 `{ error }`.
- Borrador: categoría, stock y quitar búsqueda pasan a ser cambios del borrador (`borradorAlElegirCategoria`, `cambiarBorrador`, `quitarBusqueda()`); `hrefAlAplicar` también aplica la búsqueda quitada; se borran `hrefAlElegirCategoria`, `hrefAlCambiarStock`, `hrefAlQuitarBusqueda`.
- `textoAplicar({ total, cargando }): string` en `catalogo-borrador.ts`: `Ver 1 resultado`, `Ver 1.104 resultados` (separador de miles es-AR), `Sin resultados`; sin total → `Aplicar`.
- `useVistaPrevia({ abierto, estado, borrador, url })`: si el borrador difiere de la URL, debounce 300 ms, `fetch` con `AbortController`, devuelve `{ total?, facetas?, cargando }`; igual a la URL → total de la página.
- Hoja: `facetas = previa.facetas ?? facetas`; botón con `Spinner` mientras cuenta y `textoAplicar`; "Sin resultados" deshabilita "Aplicar".
- Marcas: la URL de la vista previa agrega la marca de la página.
- [ ] Tests: `hrefAlAplicar` con categoría cambiada borra características y conserva la búsqueda; con `query` quitada en el borrador la URL no lleva `q` ni `ia`; `textoAplicar` con 0/1/1104/undefined; la ruta devuelve `{total, facetas}` con `armarCatalogo` simulado y 500 si tira. Typecheck, lint y tests; commit.

### Tarea 5: esqueleto en la tienda de marca

**Archivos:** `app/marcas/[slug]/page.tsx`, `components/marcas/PaginaMarcaVista.tsx`, `ProductosMarcaClient.tsx`. Fallback de página: `min-h-[120vh]` con `GrillaSkeleton`; bloque de productos: `GrillaSkeleton` en vez del bloque vacío; la grilla de la marca usa `cargando` como el catálogo. Commit.

### Cierre

- [ ] `npm run lint`, `npx tsc --noEmit`, `npx vitest run`.
- [ ] Probar en el navegador (375×812 y desktop) contra el dev server: página 2, búsqueda con Enter desde la home y desde el catálogo, hoja de filtros (categoría + marca + stock, contador, Aplicar), marca.
