"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { BotonComprarAhora } from "@/components/carrito/BotonComprarAhora";
import { lineaCarrito } from "@/lib/vidriera/vidriera";
import { ChipProducto, nombreCorto } from "./ChipProducto";
import type { ReelVista } from "./ReelsVista";

/**
 * Visor de videos a pantalla completa, como las historias de Instagram: barras de avance arriba,
 * tocar a la derecha pasa al siguiente y a la izquierda vuelve, deslizar hacia abajo (o Esc) cierra.
 * Arranca con sonido (lo abrió un toque del cliente, así que el navegador lo permite; si no, sigue
 * sin sonido). Abajo, el producto del video para sumarlo o comprarlo ahí mismo.
 *
 * Va en un portal al `<body>`: la home anima sus secciones con `transform` (Reveal), y un `fixed`
 * dentro de un ancestro transformado no cubre la pantalla.
 */
export function VisorHistorias({ reels, inicio, onCerrar }: { reels: ReelVista[]; inicio: number; onCerrar: () => void }) {
  const [i, setI] = useState(inicio);
  const [avance, setAvance] = useState(0);
  const [silencio, setSilencio] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const cerrar = useRef<HTMLButtonElement>(null);
  const inicioToque = useRef<{ x: number; y: number } | null>(null);
  const reel = reels[i];

  const siguiente = useCallback(() => {
    setAvance(0);
    setI((n) => {
      if (n + 1 >= reels.length) {
        onCerrar();
        return n;
      }
      return n + 1;
    });
  }, [reels.length, onCerrar]);
  const anterior = useCallback(() => {
    setAvance(0);
    setI((n) => Math.max(0, n - 1));
  }, []);

  // Bloquea el scroll de la página, enfoca «Cerrar» y devuelve el foco al salir.
  useEffect(() => {
    const previo = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    cerrar.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      previo?.focus?.();
    };
  }, []);

  useEffect(() => {
    function tecla(e: KeyboardEvent) {
      if (e.key === "Escape") onCerrar();
      else if (e.key === "ArrowRight") siguiente();
      else if (e.key === "ArrowLeft") anterior();
    }
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [onCerrar, siguiente, anterior]);

  // Cada video arranca desde el principio, con sonido si el navegador lo deja.
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    v.currentTime = 0;
    v.muted = silencio;
    v.play().catch(() => {
      v.muted = true;
      setSilencio(true);
      v.play().catch(() => {});
    });
    // `silencio` no reinicia el video: sólo el cambio de historia.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i]);

  function tocar(e: PointerEvent<HTMLDivElement>) {
    const inicio = inicioToque.current;
    inicioToque.current = null;
    if (!inicio) return;
    const dy = e.clientY - inicio.y;
    const dx = e.clientX - inicio.x;
    if (dy > 90 && Math.abs(dy) > Math.abs(dx)) return onCerrar();
    if (Math.abs(dx) > 60) return dx < 0 ? siguiente() : anterior();
    const r = e.currentTarget.getBoundingClientRect();
    if (e.clientX - r.left < r.width / 3) anterior();
    else siguiente();
  }

  if (typeof document === "undefined") return null;
  const productos = reel.productos;
  const p = productos[0];
  const titulo = p ? nombreCorto(p) : (reel.etiqueta ?? "Video");

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Videos" className="fixed inset-0 z-[80] bg-black/95 backdrop-blur-sm">
      <div className="relative mx-auto flex h-full max-w-[460px] flex-col">
        {/* Barras de avance */}
        <div className="absolute inset-x-3 top-3 z-20 flex gap-1" aria-hidden>
          {reels.map((r, n) => (
            <span key={r.video} className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/30">
              <span className="block h-full rounded-full bg-white" style={{ width: n < i ? "100%" : n === i ? `${avance * 100}%` : "0%" }} />
            </span>
          ))}
        </div>

        <div className="absolute inset-x-3 top-7 z-20 flex items-center justify-between">
          <span className="text-sm font-bold text-white drop-shadow">{reel.etiqueta ?? titulo}</span>
          <div className="flex gap-1">
            <button
              type="button"
              onClick={() => {
                const v = video.current;
                if (!v) return;
                v.muted = !v.muted;
                setSilencio(v.muted);
              }}
              aria-label={silencio ? "Activar el sonido" : "Silenciar"}
              aria-pressed={!silencio}
              className="flex h-11 w-11 items-center justify-center rounded-full text-white hover:bg-white/10"
            >
              <svg aria-hidden viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M11 5 6 9H3v6h3l5 4z" />
                {silencio ? <path d="m22 9-6 6M16 9l6 6" /> : <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />}
              </svg>
            </button>
            <button ref={cerrar} type="button" onClick={onCerrar} aria-label="Cerrar" className="flex h-11 w-11 items-center justify-center rounded-full text-white hover:bg-white/10">
              <svg aria-hidden viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </div>
        </div>

        <div
          className="relative min-h-0 flex-1 touch-none select-none"
          onPointerDown={(e) => {
            inicioToque.current = { x: e.clientX, y: e.clientY };
          }}
          onPointerUp={tocar}
        >
          { }
          <video
            key={reel.video}
            ref={video}
            src={reel.video}
            poster={reel.poster}
            playsInline
            preload="auto"
            aria-label={titulo}
            onTimeUpdate={(e) => {
              const v = e.currentTarget;
              if (v.duration > 0) setAvance(v.currentTime / v.duration);
            }}
            onEnded={siguiente}
            className="absolute inset-0 h-full w-full object-cover md:rounded-2xl"
          />
        </div>

        {productos.length === 1 ? (
          <div className="z-20 m-3 flex flex-col gap-2 rounded-2xl bg-black/70 p-1 ring-1 ring-white/10 backdrop-blur-md">
            <ChipProducto producto={p} oscuro />
            <BotonComprarAhora producto={lineaCarrito(p)} className="mx-2.5 mb-2.5 min-h-11" />
            {reel.enlace ? <EnlaceVisor enlace={reel.enlace} onCerrar={onCerrar} /> : null}
          </div>
        ) : productos.length > 1 ? (
          <div className="z-20 my-3 flex flex-col gap-2">
            {/* Productos del video: se deslizan, como las etiquetas de productos de Instagram. */}
            <ul className="flex snap-x snap-mandatory gap-2 overflow-x-auto px-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="Productos del video">
              {productos.map((prod) => (
                <li key={prod.id} className="w-[82%] shrink-0 snap-center rounded-2xl bg-black/70 ring-1 ring-white/10 backdrop-blur-md">
                  <ChipProducto producto={prod} oscuro />
                </li>
              ))}
            </ul>
            {reel.enlace ? <EnlaceVisor enlace={reel.enlace} onCerrar={onCerrar} /> : null}
          </div>
        ) : reel.enlace ? (
          <Link
            href={reel.enlace.href}
            onClick={onCerrar}
            className="z-20 m-3 flex min-h-12 items-center justify-center gap-2 rounded-xl bg-encendido px-6 text-base font-extrabold text-primary transition-colors hover:bg-[#ffc56e]"
          >
            {reel.enlace.label}
            <svg aria-hidden viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </Link>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}

/** Enlace al catálogo filtrado debajo de los productos del visor («Ver todos los protectores»). */
function EnlaceVisor({ enlace, onCerrar }: { enlace: { label: string; href: string }; onCerrar: () => void }) {
  return (
    <Link href={enlace.href} onClick={onCerrar} className="mb-2 text-center text-sm font-bold text-white underline underline-offset-4 hover:text-encendido">
      {enlace.label} →
    </Link>
  );
}
