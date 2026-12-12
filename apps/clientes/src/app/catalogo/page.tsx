import { Suspense } from "react";
import type { Metadata } from "next";
import {
  hrefCanonico,
  leerEstado,
  sinBusquedaIa,
  type EstadoCatalogo,
  type ParamCrudo,
} from "@/lib/catalogo-url";
import { indexable } from "@/lib/catalogo-vista";
import { armarCatalogo } from "@/lib/catalogo-armado";
import { categoriasIndexables, metadataDeCategoria } from "@/lib/catalogo-seo";
import { getMarca } from "@/lib/marca";
import { textosDe } from "@/lib/registro";
import { CatalogoClient } from "@/components/CatalogoClient";
import { CatalogoSkeleton } from "@/components/catalogo/CatalogoSkeleton";
import type { ContextoDisponibilidad } from "@/lib/disponibilidad-contexto";
import { busquedaIaHabilitada } from "@/lib/busqueda-ia-flag";
import { getArbolCategorias } from "@/lib/catalog";
import { chipsSugeridos } from "@/lib/busqueda-inteligente/url";
import { pareceCodigo } from "@/lib/busqueda-inteligente/gate";
import { hrefBuscar } from "@/lib/busqueda-v2/enlaces";
import { buscarEnShop } from "@/lib/busqueda-v2/motor-servidor";
import type { PlanBusqueda } from "@/lib/busqueda-v2/plan";
import { planParaPagina } from "@/lib/busqueda-v2/servidor";
import { urlCanonicaDelSitio } from "@/lib/sitio-url";

type Props = {
  searchParams: Promise<{
    q?: ParamCrudo;
    categoria?: ParamCrudo;
    marca?: ParamCrudo;
    atr?: ParamCrudo;
    orden?: ParamCrudo;
    pagina?: ParamCrudo;
    precio_min?: ParamCrudo;
    precio_max?: ParamCrudo;
    potencia_min?: ParamCrudo;
    potencia_max?: ParamCrudo;
    stock?: ParamCrudo;
    retiro?: ParamCrudo;
    ofertas?: ParamCrudo;
    vista?: ParamCrudo;
    ia?: ParamCrudo;
    car?: ParamCrudo;
    /** Scroll infinito del celular: última página a renderizar junto con `pagina` (no es parte del estado). */
    hasta?: ParamCrudo;
  }>;
};

/**
 * SEO de las combinaciones de filtros. Indexan `/catalogo`, una categoría y
 * sus páginas; el resto queda `noindex, follow` (ver `indexable`).
 *
 * El `canonical` necesita una URL absoluta, que sale del `metadataBase` del
 * layout (`NEXT_PUBLIC_SITE_URL`). Sin esa variable se omite: un canonical
 * relativo sin base rompe el build y uno resuelto contra localhost es peor
 * que ninguno.
 */
export async function generateMetadata({
  searchParams,
}: Props): Promise<Metadata> {
  const [params, conBusquedaIa] = await Promise.all([searchParams, busquedaIaHabilitada()]);
  const estado = conBusquedaIa ? leerEstado(params) : sinBusquedaIa(leerEstado(params));
  // Página de UNA categoría indexable y que existe: título y descripción propios (si no, la de la tienda).
  const categoria = indexable(estado) && estado.categorias.length === 1 ? estado.categorias[0] : null;
  const propia = categoria && (await categoriasIndexables()).includes(categoria) ? metadataDeCategoria(categoria, estado.pagina, textosDe((await getMarca()).registro)) : {};
  return {
    ...propia,
    robots: { index: indexable(estado), follow: true },
    ...(urlCanonicaDelSitio()
      ? { alternates: { canonical: hrefCanonico(estado) } }
      : {}),
  };
}

/**
 * Suspense PARCIAL (sin `loading.tsx`): en la primera carga se ve la silueta
 * del catálogo (`CatalogoSkeleton`) mientras Postgres resuelve; al filtrar,
 * no. La silueta va en el shell estático (Cache Components), así que no lee
 * la URL: los `searchParams` se esperan dentro del hueco. La navegación por `searchParams` es una transición y el segmento de la
 * página conserva su identidad (Next 16.2.9, `layout-router.js`: la clave
 * del segmento se arma SIN los search params), así que React deja la grilla
 * vigente —que `CatalogoClient` cambia por la silueta de la grilla— en lugar de volver al fallback.
 *
 * Plan B si alguna vez el skeleton apareciera al filtrar: sacar el
 * `Suspense` y renderizar `CatalogoResultados` directo (queda sólo el
 * atenuado; se pierde el skeleton de la primera carga).
 */
export default function CatalogoPage({ searchParams }: Props) {
  return (
    <Suspense fallback={<CatalogoSkeleton />}>
      <CatalogoResultados searchParams={searchParams} />
    </Suspense>
  );
}

/** Las lecturas del catálogo y el render del cliente (lo que suspende). */
async function CatalogoResultados({ searchParams }: Props) {
  // El armado (flags, disponibilidad, búsqueda, facetas del panel) vive en `catalogo-armado.ts`: la
  // tanda siguiente del scroll infinito del celular (`/api/shop/catalogo/tanda`) lee con el mismo.
  // Con `?hasta=N` trae las páginas `pagina..N` juntas (ver `catalogo-infinito.ts`).
  const a = await armarCatalogo(await searchParams);
  const { estado, pedido, contexto, pagina, filtrosSinBusqueda, conBusquedaIa, conCar, soloVisibles, variantes, disp, facetas } = a;
  const plan = pagina.plan;

  // Si la persona prendió "Solo con stock", la búsqueda lo respeta (nunca lo apaga sola). Si da 0
  // con stock, se cuenta lo que daría incluyendo los sin stock: el "sin resultados" lo avisa y deja
  // verlos (apagarlo es elección de la persona).
  const sinStock =
    pagina.total === 0 && estado.query?.trim() && pedido.filtros.soloStock && !estado.retiroEn
      ? (await buscarEnShop({ ...pedido, filtros: { ...pedido.filtros, soloStock: false }, pagina: 1 }, contexto)).total
      : 0;

  // Búsqueda inteligente (flag `busqueda-ia`): franja del plan y salidas del "sin resultados".
  const busquedaIa = conBusquedaIa
    ? await busquedaInteligente(estado, pagina.total, plan, {
        soloVisibles,
        agrupar: variantes,
        disp,
        // Sólo se sugiere lo que deja productos dentro de esta búsqueda (las facetas ya lo cuentan).
        conProductos: new Set([...facetas.categorias, ...facetas.atributos].filter((f) => f.count > 0).map((f) => f.label)),
      })
    : undefined;

  return (
    <>
      <CatalogoClient
        productos={a.productos}
        total={pagina.total}
        paginas={pagina.paginas}
        // La página efectiva, no la pedida: si la URL dice 99 y hay 12, manda 12.
        estado={{ ...estado, pagina: pagina.pagina }}
        hasta={a.hasta}
        facetas={a.facetasPanel}
        filtrosSinBusqueda={filtrosSinBusqueda}
        sinStock={sinStock}
        busquedaIa={busquedaIa}
        etapa={pagina.etapa}
        conCaracteristicas={conCar}
      />
    </>
  );
}

/**
 * Lo que la búsqueda inteligente suma a la grilla (búsqueda v2, spec 2026-10-01). La página
 * NUNCA redirige ni llama a Jev: eso lo hace `/buscar` antes de llegar acá.
 *
 * - Con plan (`ia=1`): las sugerencias "+ Afinar" (lo que entendió el plan, primero lo deducido
 *   como duro y después lo blando, que todavía no es filtro: la búsqueda nunca lo aplica sola;
 *   tocarlo lo vuelve filtro vía URL) y la intención (una pregunta destaca al asesor). Si aun así no
 *   hay resultados, las mismas como alternativas que reemplazan la búsqueda.
 * - Búsqueda clásica sin resultados (`/catalogo?q=` directo, o `ia=0`): alternativas del plan
 *   determinista (sin Jev, sin escribir nada) y "Ver productos relacionados" → `/buscar`.
 */
async function busquedaInteligente(
  estado: EstadoCatalogo,
  total: number,
  plan: PlanBusqueda | null,
  opciones: { soloVisibles: boolean; agrupar: boolean; disp: ContextoDisponibilidad | undefined; conProductos: Set<string> },
) {
  // Lo deducido como duro va primero: es lo que el plan entendió con más seguridad.
  const blandos = (p: PlanBusqueda) => ({
    categorias: [...new Set([...p.duros.categorias, ...p.blandos.categorias.map((c) => c.nombre)])].slice(0, MAX_SUGERENCIAS),
    atributos: [...new Set([...p.duros.atributos, ...p.blandos.atributos.map((a) => a.id)])],
  });
  if (plan) {
    // Un "+ Afinar" que lleva a 0 productos (una categoría vacía) no se ofrece, ni una raíz
    // ("ELECTRICIDAD" no afina nada).
    const raices = new Set((await getArbolCategorias().catch(() => [])).filter((n) => !n.parentId).map((n) => n.nombre));
    const b = blandos(plan);
    const filtros = [
      {
        // Con resultados, las facetas cuentan dentro de la búsqueda; sin ellos, el catálogo sin la
        // búsqueda (donde caen las alternativas, que la reemplazan).
        // Una raíz sí sirve como salida de un "sin resultados".
        categorias: b.categorias.filter((c) => opciones.conProductos.has(c) && (total === 0 || !raices.has(c))),
        atributos: b.atributos.filter((a) => opciones.conProductos.has(a)),
      },
    ];
    return {
      intencion: plan.intencion,
      sugerencias: total > 0 ? chipsSugeridos(estado, filtros).slice(0, MAX_SUGERENCIAS) : [],
      alternativas: total === 0 ? chipsSugeridos(estado, filtros, "reemplazar") : [],
    };
  }
  const q = estado.query;
  if (!q || total > 0 || pareceCodigo(q)) return { sugerencias: [], alternativas: [] };
  const deterministico = await planParaPagina(q, { soloVisibles: opciones.soloVisibles, ...(opciones.agrupar ? { agrupar: true } : {}) });
  return {
    sugerencias: [],
    alternativas: deterministico
      ? chipsSugeridos(
          estado,
          [
            {
              categorias: blandos(deterministico).categorias.filter((c) => opciones.conProductos.has(c)),
              atributos: blandos(deterministico).atributos.filter((a) => opciones.conProductos.has(a)),
            },
          ],
          "reemplazar",
        )
      : [],
    // Una búsqueda que no pasó por `/buscar` (o se pidió tal cual) puede entenderse ahora.
    ...(estado.ia ? {} : { relacionadosHref: hrefBuscar(q, estado.soloStock) }),
  };
}

/** Tope de chips "+ Afinar" en la franja. */
const MAX_SUGERENCIAS = 4;
