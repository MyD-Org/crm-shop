import { Suspense } from "react";
import { HomeClient } from "@/components/HomeClient";
import { DestacadosHome, DestacadosHomeSkeleton } from "@/components/home/DestacadosHome";
import { EdicionSiAdmin } from "@/components/home/EdicionSiAdmin";
import { TiendaOficialHome } from "@/components/home/TiendaOficialHome";
import { PromocionesHome } from "@/components/home/PromocionesHome";
import { PromosPagoHome } from "@/components/home/PromosPagoHome";
import { CuentenosSiBusquedaIa } from "@/components/home/CuentenosQueNecesita";
import { CombosHome } from "@/components/home/vidriera/CombosHome";
import { OfertaSemanaHome } from "@/components/home/vidriera/OfertaSemanaHome";
import { ReelsHome } from "@/components/home/vidriera/ReelsHome";
import { RegalosHome } from "@/components/home/vidriera/RegalosHome";
import { ModoEdicionProvider } from "@/components/home/ModoEdicion";
import { getContenidoHome, getDecoracion } from "@/lib/home-datos";
import { sinCamposOcultos, sinMarcasDeAcento, visibilidadDe } from "@/data/home-defaults";
import { jsonLdSitioHtml } from "@/lib/sitio-jsonld";
import { urlCanonicaDelSitio } from "@/lib/sitio-url";
import { getMarca } from "@/lib/marca";

/**
 * Home: contenido administrable desde la home por un admin (server actions en
 * `src/lib/home-acciones.ts`; defaults = diseño aprobado) + productos
 * destacados reales del catálogo con precio y cuotas vigentes. El anuncio,
 * header y footer los provee el layout raíz.
 *
 * Shell estático (Cache Components): el contenido sale de `getContenidoHome`
 * (`'use cache'`, tag `home`). Lo que es por request va en huecos: los
 * destacados (catálogo, cuotas y sus flags), las promos de pago, "Cuéntenos qué necesita" (flag
 * `busqueda-ia`) y el editor.
 *
 * Editor: la página es la misma para todos. No calcula `esAdmin()`: eso lo
 * resuelve el hueco `EdicionSiAdmin` (dentro de `<Suspense fallback={null}>`),
 * que para un admin prende el modo edición y monta la barra. Los datos de cada
 * sección los pide el Dialog al abrirse (`leerSeccionParaEditar`).
 */
export default async function Home() {
  const [contenido, marca, { piedra }] = await Promise.all([getContenidoHome(), getMarca(), getDecoracion()]);
  const { cantidad, skus = [] } = contenido.destacados;
  const secDestacados = sinCamposOcultos(contenido.destacados);
  const label = sinMarcasDeAcento(secDestacados.titulo ?? "") || "Productos destacados";
  const jsonLdSitio = jsonLdSitioHtml(urlCanonicaDelSitio(), marca.titulo);

  return (
    <ModoEdicionProvider>
      {/* Structured data de la tienda (Organization + WebSite): ver src/lib/sitio-jsonld.ts. */}
      {jsonLdSitio && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdSitio }} />}
      <HomeClient
        contenido={contenido}
        piedra={piedra}
        destacados={
          <Suspense fallback={<DestacadosHomeSkeleton label={label} cantidad={cantidad} />}>
            <DestacadosHome
              label={label}
              cantidad={cantidad}
              skus={skus}
            />
          </Suspense>
        }
        tiendaOficial={
          <Suspense fallback={null}>
            <TiendaOficialHome contenido={contenido.tiendaOficial} />
          </Suspense>
        }
        promociones={
          <Suspense fallback={null}>
            <PromocionesHome contenido={contenido.promociones} />
          </Suspense>
        }
        promosPago={
          <Suspense fallback={null}>
            <PromosPagoHome
              contenido={contenido.promosPago}
              skus={skus}
              cantidad={cantidad}
              enHero={visibilidadDe(contenido.visibilidad, "hero") !== "nunca"}
            />
          </Suspense>
        }
        ofertaSemana={
          <Suspense fallback={null}>
            <OfertaSemanaHome contenido={sinCamposOcultos(contenido.ofertaSemana)} />
          </Suspense>
        }
        reels={
          <Suspense fallback={null}>
            <ReelsHome contenido={sinCamposOcultos(contenido.reels)} />
          </Suspense>
        }
        combos={
          <Suspense fallback={null}>
            <CombosHome contenido={sinCamposOcultos(contenido.combos)} />
          </Suspense>
        }
        regalos={
          <Suspense fallback={null}>
            <RegalosHome contenido={sinCamposOcultos(contenido.regalos)} />
          </Suspense>
        }
        busquedaAsistida={
          <Suspense fallback={null}>
            <CuentenosSiBusquedaIa
              contenido={contenido.busquedaAsistida}
              visibilidad={visibilidadDe(contenido.visibilidad, "busquedaAsistida")}
            />
          </Suspense>
        }
      />
      <Suspense fallback={null}>
        <EdicionSiAdmin visibilidad={contenido.visibilidad} orden={contenido.orden} />
      </Suspense>
    </ModoEdicionProvider>
  );
}
