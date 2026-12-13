"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@myd-org/ui";

/**
 * Video vertical de la home (oferta de la semana, videos de Instagram). Se reproduce solo, sin
 * sonido y en bucle mientras está a la vista, y se pausa al salir (una repisa con seis videos no
 * reproduce seis a la vez fuera de pantalla). Con «reducir movimiento» no arranca solo: queda la
 * portada con un botón para reproducirlo.
 *
 * `preload="none"` hasta que se acerca a la pantalla: la home no descarga videos que nadie ve.
 */
export function VideoVertical({
  src,
  poster,
  titulo,
  className,
  conSonido = true,
  onClick,
  activo = true,
}: {
  src: string;
  poster?: string;
  /** Para lectores de pantalla y el botón de reproducir. */
  titulo: string;
  className?: string;
  /** Botón para activar el sonido (sobre el video, abajo a la derecha). */
  conSonido?: boolean;
  /** Tocar el video (fuera del botón de sonido): abre el visor, por ejemplo. */
  onClick?: () => void;
  /**
   * En una repisa de varios videos, si este es el que se reproduce (el primero, o el que tiene el
   * mouse encima). `false`: queda pausado aunque esté a la vista. Sin la prop, se reproduce a la vista.
   */
  activo?: boolean;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [cerca, setCerca] = useState(false);
  const [enVista, setEnVista] = useState(false);
  const [quieto, setQuieto] = useState(false);
  const [pausado, setPausado] = useState(true);
  const [silencio, setSilencio] = useState(true);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    setQuieto(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    // Cerca de la pantalla: empieza a cargar. A la vista (más de la mitad): reproduce.
    const cercania = new IntersectionObserver(([e]) => e.isIntersecting && setCerca(true), { rootMargin: "400px 0px" });
    const vista = new IntersectionObserver(([e]) => setEnVista(e.isIntersecting), { threshold: 0.5 });
    cercania.observe(video);
    vista.observe(video);
    return () => {
      cercania.disconnect();
      vista.disconnect();
    };
  }, []);

  useEffect(() => {
    const video = ref.current;
    if (!video || !cerca || quieto) return;
    if (enVista && activo) video.play().catch(() => setPausado(true));
    else video.pause();
  }, [cerca, enVista, quieto, activo]);

  function alternarSonido() {
    const video = ref.current;
    if (!video) return;
    video.muted = !video.muted;
    setSilencio(video.muted);
    if (video.paused) video.play().catch(() => {});
  }

  function reproducir() {
    ref.current?.play().catch(() => {});
  }

  return (
    <div className={cn("relative overflow-hidden bg-black", className)}>
      { }
      <video
        ref={ref}
        src={cerca ? src : undefined}
        poster={poster}
        muted
        loop
        playsInline
        preload={cerca ? "metadata" : "none"}
        aria-label={titulo}
        onPlay={() => setPausado(false)}
        onPause={() => setPausado(true)}
        onClick={onClick}
        className={cn("h-full w-full object-cover", onClick && "cursor-pointer")}
      />
      {quieto && pausado ? (
        <button
          type="button"
          onClick={reproducir}
          aria-label={`Reproducir: ${titulo}`}
          className="absolute inset-0 m-auto flex h-16 w-16 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-sm"
        >
          <svg aria-hidden viewBox="0 0 24 24" className="ml-1 h-7 w-7" fill="currentColor">
            <path d="M8 5v14l11-7z" />
          </svg>
        </button>
      ) : null}
      {conSonido ? (
        <button
          type="button"
          onClick={alternarSonido}
          aria-label={silencio ? "Activar el sonido" : "Silenciar"}
          aria-pressed={!silencio}
          className="absolute bottom-3 right-3 flex h-11 w-11 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm transition-colors hover:bg-black/70"
        >
          {silencio ? (
            <svg aria-hidden viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M11 5 6 9H3v6h3l5 4z" />
              <path d="m22 9-6 6M16 9l6 6" />
            </svg>
          ) : (
            <svg aria-hidden viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M11 5 6 9H3v6h3l5 4z" />
              <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
            </svg>
          )}
        </button>
      ) : null}
    </div>
  );
}
