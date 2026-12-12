"use client";

import { useEffect, useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Button, EmptyState, FadeScroll, Pagination, type RenderLink } from "@myd-org/ui";
import { CatalogoChips } from "@/components/catalogo/CatalogoChips";
import { CatalogoControles } from "@/components/catalogo/CatalogoControles";
import { CatalogoEncabezado } from "@/components/catalogo/CatalogoEncabezado";
import { CatalogoFilaBarra } from "@/components/catalogo/CatalogoFilaBarra";
import { CatalogoFiltros } from "@/components/catalogo/CatalogoFiltros";
import { CatalogoFiltrosSheet } from "@/components/catalogo/CatalogoFiltrosSheet";
import { CatalogoProductos } from "@/components/catalogo/CatalogoProductos";
import { CatalogoSinResultados } from "@/components/catalogo/CatalogoSinResultados";
import { CatalogoMasProductos } from "@/components/catalogo/CatalogoMasProductos";
import { VolverArriba } from "@/components/catalogo/VolverArriba";
import { BotonOrdenar } from "@/components/catalogo/BotonOrdenar";
import { useTandas } from "@/components/catalogo/useTandas";
import type { Product } from "@/data/products";
import { usePreciosCuenta } from "@/hooks/usePreciosCuenta";
import { aplicarEstadoPrecio } from "@/lib/precios-cuenta-estado";
import type { Facetas } from "@/lib/catalog";
import {
  IA_PLAN,
  ORDEN_DEFAULT,
  estadoConCambios,
  estadoDeBusqueda,
  filtrosDesfasados,
  sinBusquedaIa,
  sinCar,
  hrefCatalogo,
  hrefCon,
  quitarBusqueda,
  type EstadoCatalogo,
} from "@/lib/catalogo-url";
import { useOfertasCuenta } from "@/hooks/useOfertasCuenta";
import { filtrarOfertasCuenta } from "@/lib/ofertas-cuenta";
import { TEXTOS_OFERTAS, anuncioResultados, hayFiltros, interpretacionVigente, limpiarFiltros, ofertasVacias } from "@/lib/catalogo-vista";
import type { ChipSugerido } from "@/lib/busqueda-inteligente/url";
import { textosSinResultados } from "@/lib/busqueda-inteligente/textos";
import { useRegistro } from "@/components/MarcaProvider";
import type { Intencion } from "@/lib/busqueda-v2/plan";
import { enviarBusquedaEnviada, enviarClickResultado } from "@/lib/busqueda-v2/telemetria";
import { fijarCatalogoParaChat } from "@/lib/chat-ia-puente";
import { anotarBusqueda } from "@/lib/iniciativa/motor";
import { useChatIa } from "@/hooks/useChatIa";
import { mejorCuotaProducto, type OpcionCuotas } from "@/lib/cuotas-sin-interes";
import { sinResultadosPorCategoria, sinResultadosPorLocal } from "@/lib/catalogo-sin-resultados";
import { useAlOcultar } from "@/lib/use-al-ocultar";
import { esClicSimple, esDestinoCatalogo } from "@/lib/navegacion-pendiente";
import { useNavegarConCarga, usePendienteGlobal } from "@/lib/use-navegar-con-carga";
import { useContenedorBarra } from "@/lib/hueco-barra";
import { CONSULTA_MOBILE, useMediaQuery } from "@/lib/media-query";
import { posicionEnPagina } from "@/lib/catalogo-infinito";

/** Ancla del comienzo de la grilla: al cambiar de página se sube acá antes de cargar la nueva. */
const ID_RESULTADOS = "resultados";

/** Siluetas al final de la grilla mientras llega la tanda siguiente del scroll infinito. */
const SILUETAS_TANDA = 4;

/**
 * UI del catálogo: encabezado, filtros, productos y paginación, todo
 * con componentes de `@myd-org/ui` (ver src/components/catalogo/).
 *
 * El filtrado, el orden y el conteo NO pasan por acá: los resuelve Postgres
 * y llegan resueltos desde `catalogo/page.tsx`. Este componente sólo traduce
 * lo que toca el visitante a una URL nueva, porque el estado del catálogo
 * vive en la query string (ver src/lib/catalogo-url.ts).
 */
export function CatalogoClient({
  productos,
  facetas,
  estado,
  total,
  paginas,
  hasta,
  filtrosSinBusqueda = false,
  sinStock = 0,
  busquedaIa,
  etapa,
  conCaracteristicas = true,
}: {
  /**
   * Sólo la página actual, nunca el catálogo entero (con `?hasta=`, las páginas `estado.pagina..hasta`
   * juntas: ver `catalogo-infinito.ts`).
   */
  productos: Product[];
  facetas: Facetas;
  /** Filtros, orden, vista y página vigentes, tal como los leyó el servidor. */
  estado: EstadoCatalogo;
  /** Productos que cumplen los filtros, más allá de esta página. */
  total: number;
  paginas: number;
  /** Última página incluida en `productos` (sin `?hasta=`, la misma `estado.pagina`). */
  hasta?: number;
  /**
   * La búsqueda no encontró nada y `facetas` son las del catálogo sin ella
   * (ver catalogo/page.tsx): tocar un filtro también quita la búsqueda.
   */
  filtrosSinBusqueda?: boolean;
  /**
   * La búsqueda dio 0 con "Solo con stock" prendido, pero incluyendo los sin stock daría esto:
   * el "sin resultados" lo avisa y ofrece verlos. 0 = no aplica.
   */
  sinStock?: number;
  /**
   * Búsqueda inteligente (flag `busqueda-ia`); ausente = catálogo de siempre.
   * - `intencion` y `sugerencias`: del plan de la búsqueda v2 (`?ia=1`), para la franja
   *   (los blandos como "+ Afinar"; una pregunta destaca al asesor).
   * - `alternativas`: lo sugerido para el "sin resultados".
   * - `relacionadosHref`: búsqueda clásica sin resultados → entenderla en `/buscar`.
   */
  busquedaIa?: {
    intencion?: Intencion;
    sugerencias: ChipSugerido[];
    alternativas: ChipSugerido[];
    relacionadosHref?: string;
  };
  /** Etapa del motor de búsqueda que resolvió el listado (sólo telemetría: `busqueda_enviada`). */
  etapa?: string;
  /**
   * Características por tipo disponibles (la tabla de atributos es legible): `?car=` filtra y el panel
   * dibuja `facetas.porClave`. `false`: `car` de la URL se ignora.
   */
  conCaracteristicas?: boolean;
}) {
  const router = useRouter();
  const r = useRegistro();
  const TEXTOS_SIN_RESULTADOS = textosSinResultados(r);
  // Con Cache Components Next no desmonta el catálogo al salir (logo, nav de la home, un
  // producto): lo esconde con `<Activity>` y, al volver por un link, reusa la misma instancia
  // —la clave del segmento no mira los search params— con su estado local. Los filtros tildados
  // salen de la URL y no se arrastran, pero lo que el panel guarda por su cuenta sí (texto de
  // "Buscar marca…", "Ver todas las marcas", categorías abiertas, precio a medio editar). Al
  // salir se cambia `entrada`: el panel se remonta y la próxima entrada arranca limpia. Atrás
  // sigue restaurando los filtros, que viajan en la URL.
  const [entrada, setEntrada] = useState(0);
  useAlOcultar(() => setEntrada((n) => n + 1));
  const sinCarSiNoHay = (e: EstadoCatalogo) => (conCaracteristicas ? e : sinCar(e));
  // Navegar es un round-trip al servidor: mientras tanto, la grilla muestra su silueta y arriba
  // corre la barra de progreso (ver `use-navegar-con-carga.ts`). También cuando la navegación la
  // empezó otro componente hacia una grilla: la búsqueda del header, por ejemplo.
  const { navegar: navegarConCarga, transicion, pendiente: navegando } = useNavegarConCarga();
  const global = usePendienteGlobal();
  const otraNavegacionAlCatalogo = global.activo && !!global.destino && esDestinoCatalogo(global.destino);
  // `router.refresh()` del desfase no tiene destino propio: va en una transición aparte.
  const [refrescando, startTransition] = useTransition();

  // Al destildar una marca o categoría que no es la última de la URL, Next
  // cambia la URL pero reusa la página vieja sin pedirla (ver
  // `filtrosDesfasados`): el tilde volvía a aparecer y el filtro no se iba.
  // Si la URL del router y lo que renderizó el servidor no coinciden, se
  // muestra lo que dice la URL y se pide la página de nuevo.
  const searchParams = useSearchParams();
  const desfasado = filtrosDesfasados(estado, searchParams, !!busquedaIa, conCaracteristicas);
  const claveUrl = searchParams.toString();
  useEffect(() => {
    if (desfasado) startTransition(() => router.refresh());
  }, [desfasado, claveUrl, router]);
  const estadoBase = desfasado
    ? sinCarSiNoHay(busquedaIa ? estadoDeBusqueda(searchParams) : sinBusquedaIa(estadoDeBusqueda(searchParams)))
    : estado;

  // Estado optimista: el filtro que toca el visitante se marca en el acto,
  // sin esperar a que el servidor responda con la URL nueva (si no, el tilde
  // aparece recién junto con los resultados y parece que el clic no anduvo).
  // Al terminar la navegación, `estado` ya es el nuevo y el optimista se
  // descarta solo. Clics seguidos se acumulan porque parten de `estadoVisible`.
  const [estadoVisible, marcar] = useOptimistic(estadoBase, estadoConCambios);

  // `ir` puede llamarse dos veces seguidas antes de que React vuelva a
  // renderizar (dos clics rápidos, o un commit del slider seguido de un
  // toggle): si la URL de la segunda se armara con el `estadoVisible` de acá
  // arriba (el del último render), pisaría el cambio de la primera en vez de
  // acumularse, y el filtro quedaba aplicado "a veces sí, a veces no". Por
  // eso la base para el href es esta ref, que se actualiza en cada llamada
  // aunque todavía no haya habido un render de por medio (la hoja de mobile
  // no tiene este problema porque su borrador vive en un `useState` con
  // updater funcional, ver CatalogoFiltrosSheet).
  const estadoVisibleRef = useRef(estadoVisible);
  useEffect(() => {
    estadoVisibleRef.current = estadoVisible;
  }, [estadoVisible]);

  // Lo que muestra el catálogo, para el contexto de pantalla del chat
  // (`contextoParaChat`, contrato contexto-pantalla-shop/v1).
  useEffect(() => {
    fijarCatalogoParaChat({ estado, total, productos });
    return () => fijarCatalogoParaChat(null);
  }, [estado, total, productos]);

  const navegar = (href: string) => navegarConCarga(href);
  const ir = (cambios: Partial<EstadoCatalogo>) => {
    const siguiente = estadoConCambios(estadoVisibleRef.current, cambios);
    estadoVisibleRef.current = siguiente;
    const href = hrefCatalogo(siguiente);
    transicion(href, () => {
      marcar(cambios);
      router.push(href);
    });
  };
  const cargando = navegando || refrescando || desfasado || otraNavegacionAlCatalogo;

  // Scroll infinito debajo de `lg` (diseño 3A): al acercarse al final llegan los 24 siguientes del
  // mismo estado y la grilla acumula; desktop sigue con la paginación. Traer una tanda NO es una
  // navegación: no prende `cargando` (ni la silueta de la grilla ni la barra de progreso) y la URL
  // sólo suma `?hasta=N` sin pasar por el router (ver `useTandas`). Qué se ve en cada ancho lo
  // decide el CSS (`lg:hidden` / `max-lg:hidden`): la media query sólo prende el observador.
  const movil = useMediaQuery(CONSULTA_MOBILE);
  const tandas = useTandas({ estado, productos, hastaServidor: hasta ?? estado.pagina, paginas, activo: movil, pausado: cargando });

  // Paginación: cada página sigue siendo un enlace real (se comparte, se indexa y con cmd/ctrl-clic
  // se abre en otra pestaña). El clic común sube al comienzo de la grilla —que pasa a silueta— y
  // navega sin volver a mover el scroll; si no, la silueta quedaba arriba, fuera de la pantalla.
  const linkPagina: RenderLink = ({ onClick, ...props }) => (
    <Link
      {...props}
      onClick={(e) => {
        onClick?.(e);
        if (!esClicSimple(e)) return;
        e.preventDefault();
        document.getElementById(ID_RESULTADOS)?.scrollIntoView({ block: "start" });
        navegarConCarga(props.href, { scroll: false });
      }}
    />
  );

  // Precio de la lista privada de la cuenta (cuenta corriente con lista enlazada), superpuesto
  // sobre el catálogo público. Con sesión, un marcador hasta que llega.
  // En «Solo ofertas», a una cuenta con lista propia sólo las ofertas que le aplican (las demás las
  // paga a su precio de lista, más bajo: no son ofertas para ella).
  const ofertasCuenta = useOfertasCuenta();
  const productosVistos = useMemo(
    () => (estado.soloOfertas ? filtrarOfertasCuenta(tandas.productos, ofertasCuenta) : tandas.productos),
    [tandas.productos, ofertasCuenta, estado.soloOfertas],
  );
  const totalVisto = estado.soloOfertas && ofertasCuenta.tipo === "privado" ? productosVistos.length : total;
  const preciosCuenta = usePreciosCuenta(productosVistos.map((p) => p.id));
  const productosCuenta = useMemo(
    () => productosVistos.map((p) => aplicarEstadoPrecio(p, preciosCuenta.get(p.id))),
    [productosVistos, preciosCuenta],
  );

  // Mejor opción de cuotas sin interés por producto (viene armada del servidor, con flag).
  const cuotasPorProducto = useMemo(() => {
    const m = new Map<string, OpcionCuotas>();
    for (const p of productosCuenta) {
      const mejor = mejorCuotaProducto(p.cuotasSinInteres);
      if (mejor) m.set(p.id, mejor);
    }
    return m;
  }, [productosCuenta]);

  const conFiltros = hayFiltros(estado);

  // Con los filtros de todo el catálogo (búsqueda sin resultados), filtrar
  // sin sacar la búsqueda volvería a dar 0: el panel la quita al tocarlo.
  const irFiltros = filtrosSinBusqueda
    ? (cambios: Partial<EstadoCatalogo>) => ir({ ...cambios, query: undefined })
    : ir;
  const estadoFiltros = filtrosSinBusqueda ? { ...estadoVisible, query: undefined } : estadoVisible;

  // La hoja de filtros de mobile se abre desde dos lugares: su botón en el encabezado y la fila del
  // catálogo en la barra que vuelve al subir (header 1A). Es una sola hoja con un solo borrador.
  const [filtrosAbiertos, setFiltrosAbiertos] = useState(false);
  const contenedorBarra = useContenedorBarra();

  const consultaVacia = interpretacionVigente(estado) ?? estado.query;

  // Con el filtro de local activo, el sin resultados lo dice y ofrece quitarlo, igual que el
  // chip y el panel.
  const sinLocal = sinResultadosPorLocal(estado, facetas.locales ?? [], consultaVacia, r);
  const quitarLocal = () => ir({ retiroEn: undefined });
  const verSinStock = () => ir({ soloStock: false });
  // Búsqueda + categoría que da 0 (sin local ni sin stock que lo expliquen): lo dice así y ofrece
  // las dos salidas, quitar la categoría o ver la categoría sin la búsqueda.
  const sinCategoria =
    !sinLocal && sinStock === 0 ? sinResultadosPorCategoria(estado, consultaVacia, r) : null;

  // Señales de la invitación proactiva del asesor (src/lib/iniciativa/): cada
  // búsqueda distinta y si terminó sin resultados (después del rescate de la
  // búsqueda inteligente, que ya corrió en el servidor). Sin chat no hace nada;
  // el chat se carga aparte, así que se vuelve a anotar cuando aparece (la
  // misma búsqueda no cuenta dos veces).
  const { disponible: chatDisponible } = useChatIa();
  // Con la búsqueda inteligente, en el sin resultados (CatalogoSinResultados) no se
  // invita al asesor: el teaser tampoco aparece ahí.
  const sinResultados = productos.length === 0;
  const conInvitacionEnLinea = sinResultados && !!busquedaIa;
  useEffect(() => {
    if (consultaVacia && chatDisponible) anotarBusqueda(consultaVacia, sinResultados, conInvitacionEnLinea);
  }, [consultaVacia, sinResultados, conInvitacionEnLinea, chatDisponible]);

  // Telemetría (búsqueda v2): una búsqueda entendida recién llegada de `/buscar`.
  const conPlan = !!busquedaIa && estado.ia === IA_PLAN && estado.pagina === 1 && !!estado.query;
  useEffect(() => {
    if (conPlan && estado.query) enviarBusquedaEnviada(estado.query, total, etapa);
  }, [conPlan, estado.query, total, etapa]);

  return (
    <main className="mx-auto w-full max-w-contenido flex-1 px-4 py-8">
      {/* Encabezado a todo el ancho, por encima de las dos columnas. Vista y
          orden van en la línea del título —y en mobile, con ellos, el botón
          que abre la hoja— para que abajo el panel y la grilla arranquen a la
          misma altura. */}
      <CatalogoEncabezado
        estado={estado}
        bajada={estado.soloOfertas && totalVisto > 0 ? TEXTOS_OFERTAS.bajada(totalVisto) : undefined}
        acciones={
          <div className="flex items-center gap-3 max-lg:w-full max-lg:justify-between max-lg:gap-2">
            {/* En el celular, Filtros y Ordenar: las mismas pastillas que la barra que vuelve al subir. */}
            <div className="flex min-w-0 items-center gap-2 lg:hidden">
              <CatalogoFiltrosSheet
                facetas={facetas}
                estado={estadoFiltros}
                navegar={navegar}
                navegando={cargando}
                abierto={filtrosAbiertos}
                onAbiertoChange={setFiltrosAbiertos}
                conOrden={false}
              />
              <BotonOrdenar estado={estadoVisible} ir={ir} />
            </div>
            <CatalogoControles estado={estadoVisible} ir={ir} />
          </div>
        }
      />

      {/* Filtros, orden y total en la barra que vuelve al subir (sólo debajo de lg; ver HeaderUI). */}
      {contenedorBarra
        ? createPortal(
            <CatalogoFilaBarra
              estado={estadoVisible}
              estadoFiltros={estadoFiltros}
              total={totalVisto}
              abrirFiltros={() => setFiltrosAbiertos(true)}
              ir={ir}
            />,
            contenedorBarra,
          )
        : null}

      {/* Los filtros puestos, debajo del encabezado: en mobile son lo único que
          dice qué está aplicado; en desktop destacan el local, que en el panel
          queda al pie. */}
      <CatalogoChips
        estado={estadoVisible}
        rango={facetas.precio}
        locales={facetas.locales}
        ir={ir}
      />

      <div className="mt-8 flex gap-6">
        {/*
          Filtros sticky en desktop: quedan a la vista mientras se recorre la
          grilla. `self-start` evita que el aside se estire al alto de la
          grilla (sin eso no hay nada que "pegar").
          - `top-20` (80px): al bajar, el header completo se va y en su lugar
            aparece la barra compacta fija del SiteHeader (`compactOnScroll`),
            de 56px (`h-14` en el DS). El panel se pega debajo de ella con
            24px de aire; con el `top-6` de antes quedaba tapado. Si la barra
            cambia de alto en el DS, este valor tiene que acompañarla (el DS
            no expone su alto como token).
          - Si el panel es más alto que la pantalla (marcas expandidas),
            scrollea adentro: el alto máximo es la pantalla menos el `top-20`,
            para que el borde inferior del panel (y su difuminado) quede
            dentro de la pantalla.
          - Sin barra de scroll: `FadeScroll` del DS difumina 48px arriba y/o
            abajo, sólo del lado donde haya más contenido por ver; el `pb-12`
            deja el último filtro por encima de él.
        */}
        <FadeScroll
          as="aside"
          fadeFrom="lg"
          className="sticky top-20 hidden max-h-[calc(100dvh-5rem)] w-64 shrink-0 self-start overflow-y-auto overscroll-contain pb-12 lg:block"
        >
          <CatalogoFiltros key={entrada} facetas={facetas} estado={estadoFiltros} ir={irFiltros} />
        </FadeScroll>

        <div id={ID_RESULTADOS} className="flex min-w-0 flex-1 scroll-mt-20 flex-col gap-6">
          {productosVistos.length === 0 && ofertasVacias(estado) ? (
            // «Solo ofertas» sin nada más que lo explique: no hay campañas vigentes (o ninguna baja
            // el precio). Se dice así y se ofrece el catálogo.
            <EmptyState
              title={TEXTOS_OFERTAS.vacioTitulo}
              description={TEXTOS_OFERTAS.vacioDescripcion}
              action={
                <Button variant="primary" onClick={() => ir({ soloOfertas: undefined, orden: ORDEN_DEFAULT })}>
                  {TEXTOS_OFERTAS.vacioAccion}
                </Button>
              }
            />
          ) : productos.length === 0 && sinCategoria ? (
            <EmptyState
              title={sinCategoria.titulo}
              description={sinCategoria.descripcion}
              action={
                <div className="flex flex-col items-center gap-3">
                  <Button variant="primary" onClick={() => ir({ categorias: [], caracteristicas: [] })}>
                    {sinCategoria.quitar}
                  </Button>
                  <Button variant="secondary" onClick={() => ir(quitarBusqueda())}>
                    {sinCategoria.verSinBusqueda}
                  </Button>
                </div>
              }
            />
          ) : productos.length === 0 && busquedaIa && consultaVacia ? (
            <CatalogoSinResultados
              consulta={consultaVacia}
              alternativas={busquedaIa.alternativas}
              sinFiltros={conFiltros ? () => ir(limpiarFiltros()) : undefined}
              relacionadosHref={busquedaIa.relacionadosHref}
              verTodos={() => ir({ ...limpiarFiltros(), query: undefined, ia: undefined })}
              local={sinLocal ? { ...sinLocal, quitar: quitarLocal } : undefined}
              sinStock={sinStock > 0 ? { total: sinStock, ver: verSinStock } : undefined}
            />
          ) : productos.length === 0 ? (
            // Sin culpar al visitante ("revise la ortografía"): se dice qué
            // pasó y se ofrece por dónde seguir.
            estado.query ? (
              <EmptyState
                title={sinLocal?.titulo ?? `No hay resultados para "${estado.query}"`}
                description={
                  sinLocal?.descripcion ??
                  (sinStock > 0
                    ? TEXTOS_SIN_RESULTADOS.sinStock(sinStock)
                    : TEXTOS_SIN_RESULTADOS.sinAlternativas)
                }
                action={
                  sinLocal ? (
                    <Button variant="primary" onClick={quitarLocal}>
                      {sinLocal.accion}
                    </Button>
                  ) : sinStock > 0 ? (
                    <Button variant="primary" onClick={verSinStock}>
                      {TEXTOS_SIN_RESULTADOS.verSinStock}
                    </Button>
                  ) : (
                    <Button variant="secondary" onClick={() => ir({ ...limpiarFiltros(), query: undefined })}>
                      Ver todos los productos
                    </Button>
                  )
                }
              />
            ) : (
              <EmptyState
                title={sinLocal?.titulo ?? "No hay productos con estos filtros"}
                description={
                  sinLocal?.descripcion ??
                  r("Quite alguno para ver más opciones.", "Quitá alguno para ver más opciones.")
                }
                action={
                  sinLocal ? (
                    <Button variant="primary" onClick={quitarLocal}>
                      {sinLocal.accion}
                    </Button>
                  ) : conFiltros ? (
                    <Button variant="secondary" onClick={() => ir(limpiarFiltros())}>
                      Limpiar filtros
                    </Button>
                  ) : undefined
                }
              />
            )
          ) : (
            <CatalogoProductos
              productos={productosCuenta}
              vista={estadoVisible.vista}
              cargando={cargando}
              cuotasPorProducto={cuotasPorProducto}
              siluetasAlFinal={tandas.cargando && !cargando ? SILUETAS_TANDA : 0}
              alElegir={
                busquedaIa && estado.query
                  ? (i) => {
                      // La grilla puede acumular varias páginas: la telemetría quiere página e índice en ella.
                      const pos = posicionEnPagina(estado.pagina, i);
                      enviarClickResultado(pos.pagina, pos.indice, estado.ia === IA_PLAN);
                    }
                  : undefined
              }
            />
          )}

          {/* Debajo de `lg`: «Mostrando N de total» y el enlace real a la página siguiente, que el
              observador intercepta para traer la tanda acá mismo. */}
          {productosVistos.length > 0 && !cargando && (
            <CatalogoMasProductos
              mostrados={productosVistos.length}
              total={totalVisto}
              hrefSiguiente={tandas.hayMas ? hrefCon(estado, { pagina: tandas.hasta + 1 }) : null}
              cargando={tandas.cargando}
              error={tandas.error}
              pedir={tandas.pedir}
              centinela={tandas.centinela}
            />
          )}
          {movil && tandas.hasta > estado.pagina && <VolverArriba />}

          {/* Cada página es una URL real: se comparte, se abre en otra pestaña y se indexa. En el
              celular la reemplaza el scroll infinito (los enlaces siguen en el HTML). */}
          {paginas > 1 && (
            <div className="flex justify-center max-lg:hidden">
              <Pagination
                // Con `?hasta=` la grilla trae varias páginas: «Siguiente» sigue desde la última.
                page={tandas.hasta}
                totalPages={paginas}
                hrefFor={(n) => hrefCon(estado, { pagina: n })}
                renderLink={linkPagina}
                labels={{ ariaLabel: "Paginación del catálogo" }}
              />
            </div>
          )}

          {/* Sólo para lectores de pantalla: el cambio de página no mueve el foco. En el celular
              lo anuncia el «Mostrando N de total» del scroll infinito. */}
          <p className="sr-only max-lg:hidden" role="status">
            {anuncioResultados(productos.length, total, estado.pagina, paginas)}
          </p>
        </div>
      </div>
    </main>
  );
}
