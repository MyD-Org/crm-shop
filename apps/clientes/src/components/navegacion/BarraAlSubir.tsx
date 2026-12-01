"use client";

import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { decidirBarra, estadoInicialBarra } from "@/lib/barra-al-subir";
import { fijarHuecoBarra } from "@/lib/hueco-barra";
import { CONSULTA_MOBILE, useMediaQuery } from "@/lib/media-query";

/**
 * Algo tiene tomada la barra o el scroll y la barra no tiene que moverse (ver `bloqueada` en
 * lib/barra-al-subir.ts):
 * - el buscador de la barra con foco (el teclado del celular hace scroll);
 * - un diálogo del DS o el `Select` abierto (Radix bloquea el scroll: `body[data-scroll-locked]`),
 *   la hoja de filtros entre ellos;
 * - el buscador a pantalla completa o el chat (bloquean el scroll con `overflow: hidden` y son
 *   `aria-modal`).
 */
function bloqueada(barra: HTMLElement): boolean {
  const activo = document.activeElement;
  if (activo && barra.contains(activo) && activo.matches("input, textarea")) return true;
  if (document.body.hasAttribute("data-scroll-locked")) return true;
  if (document.documentElement.style.overflow === "hidden" || document.body.style.overflow === "hidden") return true;
  return document.querySelector('[aria-modal="true"]') !== null;
}

/**
 * Barra que vuelve al subir (header 1A), sólo debajo de `lg`: al bajar el header se va con el
 * scroll; apenas se sube un poco aparece esta barra fija con el buscador (el mismo texto que el del
 * header) y, en el catálogo, la fila de Filtros / Ordenar / total que manda `CatalogoClient` al
 * hueco. Al bajar se esconde. Arriba de todo no se muestra: está el header real.
 *
 * Sin re-render por píxel: el scroll se lee una vez por cuadro (`requestAnimationFrame`) y sólo
 * cuando cambia la decisión se tocan `data-visible` e `inert` directo en el DOM. La animación es de
 * `translate` (`motion-safe`). Debajo de los diálogos del DS (z-50), del buscador a pantalla
 * completa (z-[70]) y de la barra de progreso (z-[90]); al mismo nivel que el menú inferior, abajo.
 *
 * No se monta en desktop (ni en el servidor): ahí está la barra compacta del DS, y como arranca
 * escondida no hay nada que pintar de entrada.
 */
export function BarraAlSubir({
  buscador,
  refHeader,
  volver,
}: {
  buscador: ReactNode;
  refHeader: RefObject<HTMLElement | null>;
  /** Flecha «Volver» a la izquierda del buscador, en las vistas anidadas (la ficha). */
  volver?: ReactNode;
}) {
  const esMobile = useMediaQuery(CONSULTA_MOBILE);
  return esMobile ? <Barra buscador={buscador} refHeader={refHeader} volver={volver} /> : null;
}

function Barra({
  buscador,
  refHeader,
  volver,
}: {
  buscador: ReactNode;
  refHeader: RefObject<HTMLElement | null>;
  volver?: ReactNode;
}) {
  const barraRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const barra = barraRef.current;
    if (!barra) return;
    let estado = estadoInicialBarra(window.scrollY);
    let cuadro = 0;

    const mostrar = (visible: boolean) => {
      barra.toggleAttribute("data-visible", visible);
      barra.inert = !visible;
    };

    const leer = () => {
      cuadro = 0;
      const header = refHeader.current;
      // Borde inferior del header en el documento: arriba van la barra de redes y el anuncio, y en
      // la home el nav de categorías; por eso se mide y no se fija.
      const inicio = header ? header.getBoundingClientRect().bottom + window.scrollY : 0;
      const siguiente = decidirBarra(estado, {
        y: window.scrollY,
        max: document.documentElement.scrollHeight - window.innerHeight,
        inicio,
        bloqueada: bloqueada(barra),
      });
      if (siguiente.visible !== estado.visible) mostrar(siguiente.visible);
      estado = siguiente;
    };

    const alScroll = () => {
      if (!cuadro) cuadro = requestAnimationFrame(leer);
    };

    window.addEventListener("scroll", alScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", alScroll);
      if (cuadro) cancelAnimationFrame(cuadro);
      mostrar(false);
    };
  }, [refHeader]);

  return (
    <div
      ref={barraRef}
      inert
      className="invisible fixed inset-x-0 top-0 z-40 -translate-y-full border-b border-border bg-bg pt-[env(safe-area-inset-top)] shadow-2 data-[visible]:visible data-[visible]:translate-y-0 motion-safe:transition-[translate,visibility] motion-safe:duration-200 motion-safe:ease-[cubic-bezier(0.23,1,0.32,1)] lg:hidden"
    >
      <div className="flex flex-col gap-2 px-4 pt-2 pb-2.5">
        {volver ? (
          <div className="flex items-center gap-1">
            {volver}
            <div className="min-w-0 flex-1">{buscador}</div>
          </div>
        ) : (
          buscador
        )}
        {/* Hueco de la fila del catálogo (Filtros / Ordenar / total): vacío fuera del catálogo. */}
        <div ref={fijarHuecoBarra} className="empty:hidden" />
      </div>
    </div>
  );
}
