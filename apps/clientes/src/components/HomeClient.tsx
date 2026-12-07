import {
  CtaBanner,
  Hero,
  Marquee,
  PromoBanner,
  RoomTiles,
  ServiceCard,
} from "@myd-org/ui";
import { Reveal } from "@/components/Reveal";
import { linkNext } from "@/components/catalogo/link-next";
import { imagenNext } from "@/components/catalogo/imagen-next";
import { Fragment, type ReactNode } from "react";
import {
  aVisibleOn,
  clasesVisibilidad,
  difierePorTamano,
  itemsEn,
  sinCamposOcultos,
  sinItemsOcultos,
  textoVisibleOn,
  visibilidadDe,
  type HomeContent,
  type SeccionHome,
  type SeccionOrdenable,
  type SoloEn,
  type TileContent,
} from "@/data/home-defaults";
import { SeccionEditable } from "@/components/home/SeccionEditable";
import { TituloSeccion } from "@/components/home/TituloSeccion";
import { InteractiveHero } from "@/components/home/InteractiveHero";
import { isStudioImage, STUDIO_IMAGE, STUDIO_IMAGE_NEUTRAL } from "@/components/home/hero-lights";
import { HeroPiedra } from "@/components/home/HeroPiedra";
import { isPiedraImage } from "@/components/home/escena-piedra";
import { IconoWhatsapp } from "@/components/IconoWhatsapp";
import { VisitenosPiedra } from "@/components/piedra/VisitenosPiedra";
import { PuertasHome } from "@/components/home/vidriera/PuertasHome";

/* ── Icons (mismo criterio que el header: SVG inline, sin deps) ─── */

function TruckIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 7h11v10H3zM14 10h4l3 3v4h-7z" />
      <circle cx="7" cy="17.5" r="1.6" />
      <circle cx="17" cy="17.5" r="1.6" />
    </svg>
  );
}
function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}
function CreditCardIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="6" width="18" height="13" rx="2" />
      <path d="M3 10h18" />
    </svg>
  );
}
function ChatIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    </svg>
  );
}
const ICONOS_USP = [TruckIcon, CheckIcon, IconoWhatsapp];
const ICONOS_SERVICIO = [TruckIcon, CheckIcon, CreditCardIcon, ChatIcon];

/** El contrato de config (español) al shape del DS (inglés). */
function aTilesDS(items: TileContent[]) {
  return items.map((t) => ({
    eyebrow: t.eyebrow,
    title: t.titulo,
    imageSrc: t.imagen,
    href: t.href,
    overlay: t.velo === "suave" ? ("soft" as const) : t.velo === "fuerte" ? ("strong" as const) : undefined,
  }));
}

/**
 * Pinta la lista una sola vez si todos sus ítems se ven en los dos tamaños; si
 * alguno es solo de mobile o solo de desktop, una versión por tamaño (la otra
 * se oculta por CSS). Así la cinta, el mosaico y la pila se arman con los
 * ítems que de verdad quedan, en vez de dejar huecos.
 */
function PorTamano<T extends { visibilidad?: SoloEn }>({
  items,
  children,
}: {
  items: readonly T[];
  children: (items: T[]) => ReactNode;
}) {
  const visibles = sinItemsOcultos(items);
  if (!difierePorTamano(visibles)) return <>{children(visibles)}</>;
  return (
    <>
      <div className="contents md:hidden">{children(itemsEn(visibles, "mobile"))}</div>
      <div className="contents max-md:hidden">{children(itemsEn(visibles, "desktop"))}</div>
    </>
  );
}


/**
 * Home sobre el design system. Server component: recibe el contenido (DB
 * mergeada con defaults del diseño aprobado, cacheado en el shell) y el hueco
 * de los destacados reales del catálogo, armados en app/page.tsx.
 *
 * Las correcciones tipográficas entre corchetes ([&_em]:not-italic,
 * [&_h1]:font-bold, tono del primer CTA) alinean el DS al diseño aprobado
 * sin valores numéricos sueltos: el DS hardcodea itálica en los <em>,
 * títulos en medium y el CTA primario en night; el mockup los tiene rectos,
 * en negrita y en acento. Cuando el DS exponga variantes (ctaTone, weight
 * del display, emStyle) estas utilidades se van.
 */
export function HomeClient({
  contenido,
  destacados,
  tiendaOficial = null,
  promociones = null,
  promosPago = null,
  busquedaAsistida = null,
  piedra = false,
  ofertaSemana = null,
  reels = null,
  combos = null,
  regalos = null,
}: {
  contenido: HomeContent;
  /**
   * Carrusel de productos destacados: hueco por request con su `<Suspense>`
   * (precio, stock, cuotas y flags). Lo arma app/page.tsx.
   */
  destacados: ReactNode;
  /**
   * Bloque "Tienda oficial" (página de marca destacada): hueco por request con su `<Suspense>`,
   * armado en app/page.tsx. `null` si la sección no tiene una página publicada para mostrar.
   */
  tiendaOficial?: ReactNode;
  /**
   * Sección "Promociones" (spec 2026-10-26-promociones-home): hueco por request con su
   * `<Suspense fallback={null}>`, armado en app/page.tsx. Fuera de vigencia no dibuja nada.
   */
  promociones?: ReactNode;
  /**
   * Promos de pago (cuotas sin interés y descuento del medio destacado): hueco por request con su
   * `<Suspense fallback={null}>`, armado en app/page.tsx. Sin promos no dibuja nada.
   */
  promosPago?: ReactNode;
  /**
   * Vidriera (`components/home/vidriera/`): oferta de la semana, videos de Instagram, combos y
   * regalos por precio. Huecos por request con su `<Suspense fallback={null}>`, armados en
   * app/page.tsx (precio, stock y vigencia son por request). Sin contenido vendible no dibujan nada.
   */
  ofertaSemana?: ReactNode;
  reels?: ReactNode;
  combos?: ReactNode;
  regalos?: ReactNode;
  /**
   * "Cuéntenos qué necesita" (flag `busqueda-ia`): hueco por request con su
   * `<Suspense fallback={null}>`, armado en app/page.tsx. Va debajo de la
   * cinta de marcas, fuera de la primera pantalla: al llegar por streaming no
   * mueve nada de lo que ya se ve.
   */
  busquedaAsistida?: ReactNode;
  /**
   * Textura de piedra prendida en este sitio (`decoracion.piedra`). Sólo con ella se dibuja la banda
   * "Visítenos"; apagada, la home es exactamente la de siempre.
   */
  piedra?: boolean;
}) {
  const { marquee, servicios } = contenido;
  // Los textos apagados con "Mostrar" no se pintan. El editor no depende de
  // estas props: cada Dialog pide su sección completa al abrirse
  // (`leerSeccionParaEditar`), así la home es la misma para admin y visitante.
  const hero = sinCamposOcultos(contenido.hero);
  const ambientes = sinCamposOcultos(contenido.ambientes);
  const secDestacados = sinCamposOcultos(contenido.destacados);
  const bannerDeco = sinCamposOcultos(contenido.bannerDeco);
  const decoGrid = sinCamposOcultos(contenido.decoGrid);
  const whatsapp = sinCamposOcultos(contenido.whatsapp);
  const visitenos = sinCamposOcultos(contenido.visitenos);
  const puertas = sinCamposOcultos(contenido.puertas);
  const vis = (s: SeccionHome) => visibilidadDe(contenido.visibilidad, s);
  const promosEnHero = vis("hero") !== "nunca";
  const promosPagoEditable = (
    <SeccionEditable
      seccion="promosPago"
      titulo={contenido.promosPago.titulo}
      visibilidad={vis("promosPago")}
      botonTop={promosEnHero ? "top-2" : "top-[calc(clamp(28px,4vw,48px)+0.5rem)]"}
    >
      {promosPago}
    </SeccionEditable>
  );

  // La foto del hero es el LCP de la home: el Hero del DS la pide con
  // `priority` e `imagenNext` la precarga desde el <head> (una sola vez, ya
  // con srcset/sizes del optimizador).
  const imagenHero = isStudioImage(hero.imagen) && hero.imagen !== STUDIO_IMAGE_NEUTRAL ? STUDIO_IMAGE : hero.imagen;

  // Cada sección con su propio contenedor, así se pueden dibujar en cualquier orden
  // ("Ordenar secciones" de la barra de edición, `contenido.orden`). La cinta de marcas va a todo
  // el ancho; el resto, dentro del ancho del contenido.
  const secciones: Record<SeccionOrdenable, ReactNode> = {
    // Con el hero visible las promos van a su pie (mismo criterio que app/page.tsx); la sección
    // propia queda para cuando el hero está oculto.
    promosPago: promosEnHero ? null : <Contenido>{promosPagoEditable}</Contenido>,
    ofertaSemana: (
      <Contenido>
        <Reveal>
          <SeccionEditable seccion="ofertaSemana" titulo={contenido.ofertaSemana.titulo} visibilidad={vis("ofertaSemana")} botonTop="top-[calc(clamp(20px,3vw,36px)+0.75rem)]">
            {ofertaSemana}
          </SeccionEditable>
        </Reveal>
      </Contenido>
    ),
    reels: (
      <Contenido>
        <Reveal>
          <SeccionEditable seccion="reels" titulo={contenido.reels.titulo} visibilidad={vis("reels")} botonTop="top-[calc(clamp(40px,5vw,72px)-2.5rem)]">
            {reels}
          </SeccionEditable>
        </Reveal>
      </Contenido>
    ),
    combos: (
      <Contenido>
        <Reveal>
          <SeccionEditable seccion="combos" titulo={contenido.combos.titulo} visibilidad={vis("combos")} botonTop="top-[calc(clamp(56px,7vw,96px)-2.5rem)]">
            {combos}
          </SeccionEditable>
        </Reveal>
      </Contenido>
    ),
    regalos: (
      <Contenido>
        <Reveal>
          <SeccionEditable seccion="regalos" titulo={contenido.regalos.titulo} visibilidad={vis("regalos")} botonTop="top-[calc(clamp(56px,7vw,96px)+0.75rem)]">
            {regalos}
          </SeccionEditable>
        </Reveal>
      </Contenido>
    ),
    puertas: (
      <Contenido>
        <Reveal>
          <SeccionEditable seccion="puertas" titulo={puertas.titulo} visibilidad={vis("puertas")} botonTop="top-[calc(clamp(56px,7vw,96px)-2.5rem)]">
            <PuertasHome contenido={puertas} />
          </SeccionEditable>
        </Reveal>
      </Contenido>
    ),
    promociones: (
      <Contenido>
        <Reveal>
          <SeccionEditable seccion="promociones" titulo={contenido.promociones.titulo} visibilidad={vis("promociones")} botonTop="top-[calc(clamp(40px,5vw,72px)+0.5rem)]">
            {promociones}
          </SeccionEditable>
        </Reveal>
      </Contenido>
    ),
    hero: (
      <Contenido className="pt-[clamp(20px,3vw,36px)]">
        <Reveal>
          <SeccionEditable seccion="hero" visibilidad={vis("hero")}>
            <HeroPiedra enabled={isPiedraImage(hero.imagen)}>
            <InteractiveHero enabled={isStudioImage(hero.imagen)}>
            <Hero
              // Compacto: el hero y las promos de pago entran en la primera pantalla.
              size="compact"
              // Promos de pago al pie, del ancho del texto (no tapan la foto). Vacío ⇒ no ocupa lugar.
              footer={promosEnHero ? promosPagoEditable : undefined}
              className="[&_em]:not-italic [&_h1]:font-bold [&_a.rounded-full:first-of-type]:bg-accent [&_a.rounded-full:first-of-type:hover]:bg-primary"
              eyebrow={hero.eyebrow}
              eyebrowVisibleOn={textoVisibleOn(hero, "eyebrow")}
              title={hero.titulo}
              titleMobile={hero.tituloMobile}
              titleVisibleOn={textoVisibleOn(hero, "titulo")}
              lead={hero.bajada}
              leadMobile={hero.bajadaMobile}
              leadVisibleOn={textoVisibleOn(hero, "bajada")}
              imageSrc={imagenHero}
              imageAlt={hero.imagenAlt}
              renderImage={imagenNext}
              renderLink={linkNext}
              ctas={sinItemsOcultos(hero.ctas).map((c) => ({
                label: c.label,
                href: c.href,
                visibleOn: aVisibleOn(c.visibilidad),
              }))}
              usps={hero.usps
                .map((u, i) => {
                  // El ícono va por la posición original: ocultar uno no le
                  // cambia el ícono a los de al lado.
                  const Icon = ICONOS_USP[i % ICONOS_USP.length];
                  // El USP de WhatsApp lleva al mismo número que el CTA de abajo.
                  const href = /whatsapp/i.test(u.label) ? whatsapp.href : undefined;
                  return { label: u.label, icon: <Icon />, href, visibilidad: u.visibilidad };
                })
                .filter((u) => u.visibilidad !== "nunca")
                .map(({ visibilidad, ...u }) => ({ ...u, visibleOn: aVisibleOn(visibilidad) }))}
            />
            </InteractiveHero>
            </HeroPiedra>
          </SeccionEditable>
        </Reveal>
      </Contenido>
    ),
    marquee: (
      <SeccionEditable seccion="marquee" visibilidad={vis("marquee")} botonTop="top-[calc(clamp(28px,4vw,48px)+0.5rem)]">
        <PorTamano items={marquee.items}>
          {(items) => (
            <Marquee
              items={items.map((it) => (it.logo ? { src: it.logo, alt: it.texto } : it.texto))}
              renderImage={imagenNext}
              className="mt-[clamp(28px,4vw,48px)] [&_span]:font-semibold [&_span]:not-italic"
            />
          )}
        </PorTamano>
      </SeccionEditable>
    ),
    busquedaAsistida: busquedaAsistida ? <Contenido>{busquedaAsistida}</Contenido> : null,
    ambientes: (
      <Contenido>
        <Reveal>
          <SeccionEditable seccion="ambientes" titulo={ambientes.titulo} visibilidad={vis("ambientes")} botonTop="top-[calc(clamp(56px,7vw,96px)-2.5rem)]">
            <section className="pt-[clamp(56px,7vw,96px)]">
              <TituloSeccion textos={ambientes} linkTodos={ambientes.linkTodos} />
              {/* Tiles a la altura del diseño aprobado (guía §4): el DS usa
                  min-h menores; la variante "mosaic" debería llevarla (DS gap). */}
              <PorTamano items={ambientes.items}>
                {(items) => <RoomTiles className="[&>a]:min-h-[300px]" items={aTilesDS(items)} renderImage={imagenNext} renderLink={linkNext} />}
              </PorTamano>
            </section>
          </SeccionEditable>
        </Reveal>
      </Contenido>
    ),
    destacados: (
      <Contenido>
        <Reveal>
          {/* Menos aire arriba que el resto (pedido 2026-11-27): suele ir pegada a la cinta de marcas. */}
          <SeccionEditable seccion="destacados" titulo={secDestacados.titulo} visibilidad={vis("destacados")} botonTop="top-[calc(clamp(36px,4.5vw,64px)-2.5rem)]">
            <section className="pt-[clamp(36px,4.5vw,64px)]">
              <TituloSeccion textos={secDestacados} linkTodos={secDestacados.linkTodos} />
              {destacados}
            </section>
          </SeccionEditable>
        </Reveal>
      </Contenido>
    ),
    tiendaOficial: (
      <Contenido>
        <Reveal>
          <SeccionEditable seccion="tiendaOficial" visibilidad={vis("tiendaOficial")} botonTop="top-[calc(clamp(56px,7vw,96px)+0.5rem)]">
            {tiendaOficial}
          </SeccionEditable>
        </Reveal>
      </Contenido>
    ),
    bannerDeco: (
      <Contenido>
        <Reveal>
          <SeccionEditable seccion="bannerDeco" visibilidad={vis("bannerDeco")} botonTop="top-[calc(clamp(56px,7vw,96px)+0.5rem)]">
            <PromoBanner
              className="mt-[clamp(56px,7vw,96px)] [&_em]:not-italic [&_h2]:font-bold"
              eyebrow={bannerDeco.eyebrow}
              eyebrowVisibleOn={textoVisibleOn(bannerDeco, "eyebrow")}
              title={bannerDeco.titulo}
              titleMobile={bannerDeco.tituloMobile}
              titleVisibleOn={textoVisibleOn(bannerDeco, "titulo")}
              lead={bannerDeco.bajada}
              leadMobile={bannerDeco.bajadaMobile}
              leadVisibleOn={textoVisibleOn(bannerDeco, "bajada")}
              cta={
                bannerDeco.cta && bannerDeco.cta.visibilidad !== "nunca"
                  ? { label: bannerDeco.cta.label, href: bannerDeco.cta.href, visibleOn: aVisibleOn(bannerDeco.cta.visibilidad) }
                  : undefined
              }
              imageSrc={bannerDeco.imagen}
              renderLink={linkNext}
              renderImage={imagenNext}
            />
          </SeccionEditable>
        </Reveal>
      </Contenido>
    ),
    decoGrid: (
      <Contenido>
        <Reveal>
          <SeccionEditable seccion="decoGrid" titulo={decoGrid.titulo} visibilidad={vis("decoGrid")} botonTop="top-[calc(clamp(56px,7vw,96px)-2.5rem)]">
            <section className="pt-[clamp(56px,7vw,96px)]">
              <TituloSeccion textos={decoGrid} linkTodos={decoGrid.linkTodos} />
              {/* Mobile: apiladas, se despegan al scrollear. Desde lg, la grilla. */}
              <PorTamano items={decoGrid.items}>
                {(items) => (
                  <>
                    <RoomTiles variant="stack" items={aTilesDS(items)} className="lg:hidden" renderImage={imagenNext} renderLink={linkNext} />
                    <RoomTiles variant="grid" items={aTilesDS(items)} className="hidden lg:grid" renderImage={imagenNext} renderLink={linkNext} />
                  </>
                )}
              </PorTamano>
            </section>
          </SeccionEditable>
        </Reveal>
      </Contenido>
    ),
    servicios: (
      <Contenido>
        <Reveal>
          <SeccionEditable seccion="servicios" visibilidad={vis("servicios")} botonTop="top-[calc(clamp(56px,7vw,96px)+0.5rem)]">
            <section className="grid grid-cols-1 gap-5 py-[clamp(56px,7vw,96px)] sm:grid-cols-2 lg:grid-cols-4">
              {servicios.items.map((s, i) => {
                if (s.visibilidad === "nunca") return null;
                const Icon = ICONOS_SERVICIO[i % ICONOS_SERVICIO.length];
                return (
                  <ServiceCard
                    key={`${i}-${s.titulo ?? ""}`}
                    // Solo dónde se ve la tarjeta (display), no su estilo.
                    className={clasesVisibilidad(s.visibilidad) || undefined}
                    icon={<Icon />}
                    title={s.titulo}
                    text={s.texto}
                  />
                );
              })}
            </section>
          </SeccionEditable>
        </Reveal>
      </Contenido>
    ),
    // Sólo con la piedra prendida en el sitio; además, el admin elige dónde se ve (nace oculta).
    visitenos: piedra ? (
      <Contenido>
        <SeccionEditable seccion="visitenos" titulo={visitenos.titulo} visibilidad={vis("visitenos")} botonTop="top-[calc(clamp(56px,7vw,96px)+0.5rem)]">
          <VisitenosPiedra contenido={visitenos} whatsappHref={whatsapp.href} />
        </SeccionEditable>
      </Contenido>
    ) : null,
    whatsapp: (
      <Contenido>
        <SeccionEditable seccion="whatsapp" visibilidad={vis("whatsapp")}>
          <div className="pb-[clamp(56px,7vw,96px)]">
            <CtaBanner
              icon={<ChatIcon />}
              title={whatsapp.titulo}
              titleVisibleOn={textoVisibleOn(whatsapp, "titulo")}
              text={whatsapp.texto}
              textVisibleOn={textoVisibleOn(whatsapp, "texto")}
              cta={{ label: "Consultar ahora", href: whatsapp.href }}
            />
          </div>
        </SeccionEditable>
      </Contenido>
    ),
  };

  return (
    <main className="flex-1">
      {contenido.orden.map((s) => (
        <Fragment key={s}>{secciones[s]}</Fragment>
      ))}
    </main>
  );
}

/** El ancho del contenido de la home (todas las secciones menos la cinta de marcas). */
function Contenido({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className="mx-auto max-w-contenido px-[clamp(18px,4vw,48px)]">
      {className ? <div className={className}>{children}</div> : children}
    </div>
  );
}
