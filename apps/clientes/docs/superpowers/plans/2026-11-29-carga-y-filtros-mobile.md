# Estados de carga y filtros de mobile en borrador — plan de implementación

> **Para agentes:** se ejecuta en la sesión (nativo), tarea por tarea. Pasos con `- [ ]`.

**Objetivo:** que cada navegación del catálogo (página, búsqueda, filtro, orden) se vea como carga, y que en la hoja de filtros de mobile nada navegue hasta "Aplicar".

**Arquitectura:** un registro cliente de navegaciones pendientes (`lib/navegacion-pendiente.ts`) que alimentan las transiciones del catálogo y del buscador del header; una barra de progreso fija lo lee y la grilla cambia a esqueleto. La hoja de filtros guarda todo en el borrador y navega una sola vez con "Aplicar" (sin conteo previo: se probó "Ver N resultados" con una ruta de vista previa y se sacó el 29/11 a pedido; cada conteo corría la consulta entera de la página, 2–4 s).

**Stack:** Next 16.3 (App Router, Cache Components), React 19 (`useTransition`, `useSyncExternalStore`), `@myd-org/ui` 0.66 (`ProductCardSkeleton`, `Spinner`), Vitest sin jsdom (sólo módulos puros y rutas).

**Diseño acordado:** conversación del 29/11 (tanda 1): esqueleto + barra de progreso para página, búsqueda, filtros y orden; esqueleto en marcas; en la hoja todo espera a "Aplicar" (el botón dice sólo "Aplicar").

## Restricciones globales

- Textos nuevos en usted (`CLAUDE.md`); en `components/catalogo/**` y `CatalogoClient.tsx` sin valores arbitrarios ni colores literales (`sin-literales.test.ts`).
- Las páginas siguen siendo URLs reales (`?pagina=` con `<a href>`): ctrl/cmd-clic y clic medio abren pestaña nueva como hoy.
- El fallback de marcas sigue midiendo ≥ `120vh` (scroll al tope, ver comentario en `app/marcas/[slug]/page.tsx`).

## Foco de revisión

1. Clic con modificador (cmd/ctrl/shift) o botón medio en la paginación: abre pestaña nueva, no navega en la actual.
2. Tildar y destildar rápido en la hoja: no sale ningún pedido ni cambia la URL hasta "Aplicar".
3. Cerrar la hoja con la X, `Escape` o el fondo: el borrador se descarta y la URL no cambia.
4. Barra de progreso que no se apaga si la navegación falla o se cancela: el registro se limpia al desmontar y al terminar la transición.
5. Elegir otra categoría en la hoja: las características de la anterior se ocultan y no viajan al aplicar.

---

### Tarea 1: registro de navegaciones pendientes + barra de progreso

**Archivos:** crear `src/lib/navegacion-pendiente.ts` (+ `.test.ts`), `src/components/BarraProgresoNavegacion.tsx`; modificar `src/app/layout.tsx`, `src/app/globals.css`.

**Interfaces producidas:**
- `crearRegistro(): { iniciar(id: string, destino: string): void; terminar(id: string): void; leer(): Pendiente; suscribir(fn: () => void): () => void }`, con `type Pendiente = { activo: boolean; destino: string | null }` (destino = el último iniciado).
- `esDestinoCatalogo(href: string): boolean` — `/catalogo`, `/buscar` y `/marcas/…` (path, ignora query).
- `useNavegarConCarga(): { navegar(href: string, opciones?: { scroll?: boolean }): void; pendiente: boolean }` — `useTransition` + `router.push`, publica en el registro mientras `pendiente`.
- `usePendienteGlobal(): Pendiente`.

- [ ] Test: `iniciar("a","/catalogo?q=x")` → `leer()` = `{activo:true, destino:"/catalogo?q=x"}`; `terminar("a")` → `{activo:false, destino:null}`; dos ids, termina uno → sigue activo con el destino del otro; `terminar` de un id desconocido no rompe; `esDestinoCatalogo("/buscar?q=a")` true, `("/producto/3")` false, `("/marcas/led?linea=x")` true.
- [ ] Implementar; barra: fija arriba (`z` sobre el header compacto), alto 2–3 px, color `accent` (el primario no se distingue sobre la franja de redes), 4 px, animación indeterminada en `globals.css`, entra con demora CSS de 120 ms (`animate-progreso-entrada`, sin estado), `role="progressbar"` + `aria-label="Cargando"`.
- [ ] `npx vitest run src/lib/navegacion-pendiente.test.ts` pasa; commit.

### Tarea 2: grilla con esqueleto y paginación con carga

**Archivos:** `CatalogoClient.tsx`, `catalogo/CatalogoProductos.tsx`, `catalogo/CatalogoSkeleton.tsx` (exporta `GrillaSkeleton`), `lib/navegacion-pendiente.ts` (`esClicSimple`).

- `GrillaSkeleton({ cantidad: number; vista: VistaCatalogo })`: mismas columnas que la grilla, `ProductCardSkeleton` `market`/`soft` según la vista.
- `CatalogoProductos` recibe `cargando` (reemplaza `navegando`): con `true` muestra `GrillaSkeleton` con `cantidad = productos.length` (mín. 4), `aria-busy`.
- `CatalogoClient`: `navegar`/`ir` usan `useNavegarConCarga`; `cargando = pendiente || desfasado || (global.activo && esDestinoCatalogo(global.destino))`.
- Paginación: `renderLink` propio que, en clic simple (`esClicSimple(e)`: botón 0 sin meta/ctrl/shift/alt), hace `preventDefault`, salta (sin animación: el scroll suave no llegaba a arrancar) al inicio de resultados (`#resultados`, `scroll-mt-20` para el header compacto) y `navegar(href, { scroll: false })`.
- [ ] Test de `esClicSimple` (botón 0 sin teclas → true; con meta/ctrl/shift/alt o botón 1 → false); implementar; tests del catálogo pasan; commit.

### Tarea 3: búsqueda del header con carga

**Archivos:** `SearchAutocomplete.tsx`. `submit` y los chips de la guía usan `useNavegarConCarga().navegar`. Commit.

### Tarea 4: hoja de filtros en borrador

**Archivos:** `lib/catalogo-borrador.ts` (+ test), `CatalogoFiltrosSheet.tsx`, `CatalogoFiltros.tsx`, `CatalogoClient.tsx`.

- Categoría, stock y quitar búsqueda pasan a ser cambios del borrador (`borradorAlElegirCategoria`, `cambiarBorrador`, `borradorSinBusqueda` —que además pasa «Relevancia» al orden default—); `hrefAlAplicar` también aplica la búsqueda quitada y ya no borra las características al cambiar de categoría (las de la anterior las descarta `borradorAlElegirCategoria`); se borran `hrefAlElegirCategoria`, `hrefAlCambiarStock`, `hrefAlQuitarBusqueda`.
- Hoja: botón "Aplicar" (deshabilitado sólo mientras navega); con otra categoría en el borrador, las características por tipo se ocultan hasta aplicar. Igual en la tienda de una marca.
- Descartado (29/11): "Ver N resultados" con `GET /api/shop/catalogo/vista-previa`. Costaba una consulta entera por tanda de toques y el número llegaba tarde.
- [ ] Tests: `hrefAlAplicar` con categoría cambiada borra las características de la anterior y conserva la búsqueda; con `query` quitada en el borrador la URL no lleva `q` ni `ia`. Typecheck, lint y tests; commit.

### Tarea 5: esqueleto en la tienda de marca

**Archivos:** `app/marcas/[slug]/page.tsx`, `components/marcas/PaginaMarcaVista.tsx`, `ProductosMarcaClient.tsx`. Fallback de página: `min-h-[120vh]` con `GrillaSkeleton`; bloque de productos: `GrillaSkeleton` en vez del bloque vacío; la grilla de la marca usa `cargando` como el catálogo. Commit.

### Cierre

- [ ] `npm run lint`, `npx tsc --noEmit`, `npx vitest run`.
- [ ] Probar en el navegador (375×812 y desktop) contra el dev server: página 2, búsqueda con Enter desde la home y desde el catálogo, hoja de filtros (categoría + marca + stock, contador, Aplicar), marca.
