"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { clasesVisibilidad, type ReelsContent, type SoloEn } from "@/data/home-defaults";
import type { Product } from "@/data/products";
import { TituloSeccion } from "@/components/home/TituloSeccion";
import { useAlOcultar } from "@/lib/use-al-ocultar";
import { ChipProducto, nombreCorto } from "./ChipProducto";
import { VideoVertical } from "./VideoVertical";
import { VisorHistorias } from "./VisorHistorias";

export type ReelVista = {
  video: string;
  poster?: string;
  etiqueta?: string;
  /** A dónde lleva (por ejemplo, el catálogo filtrado). Con producto, como enlace secundario. */
  enlace?: { label: string; href: string };
  visibilidad?: SoloEn;
  /** Los productos del video que se pueden vender, en orden. Vacío: el video va solo. */
  productos: Product[];
};


/**
 * Los videos verticales de Instagram, cada uno con su producto a un toque. En el celular arriba van
 * los círculos de «historias»; tocar un círculo (o un video) abre el visor a pantalla completa con
 * sonido, como en Instagram, con el producto abajo para agregarlo o comprarlo.
 */
export function ReelsVista({ contenido, reels }: { contenido: ReelsContent; reels: ReelVista[] }) {
  const [abierto, setAbierto] = useState<number | null>(null);
  // Al salir de la home (por ejemplo, tocando el producto del visor) el visor se cierra: Next deja la
  // página montada y al volver no tiene que reaparecer abierto con el scroll bloqueado.
  useAlOcultar(() => setAbierto(null));
  const historias = contenido.historias !== false;
  // Se reproduce un solo video a la vez: el primero, el que tiene el mouse encima o, en el celular,
  // el que queda primero al deslizar la repisa.
  const [activo, setActivo] = useState(0);
  const repisa = useRef<HTMLUListElement>(null);
  const [bordes, setBordes] = useState({ inicio: true, fin: true });

  useEffect(() => {
    const ul = repisa.current;
    if (!ul) return;
    let frame = 0;
    const medir = () => {
      frame = 0;
      setBordes({ inicio: ul.scrollLeft <= 4, fin: ul.scrollLeft + ul.clientWidth >= ul.scrollWidth - 4 });
      if (window.matchMedia("(hover: hover)").matches) return;
      const izquierda = ul.getBoundingClientRect().left;
      let mejor = 0;
      let distancia = Infinity;
      [...ul.children].forEach((li, i) => {
        const caja = li.getBoundingClientRect();
        if (caja.width === 0) return;
        const d = Math.abs(caja.left - izquierda - parseFloat(getComputedStyle(ul).paddingLeft));
        if (d < distancia) [mejor, distancia] = [i, d];
      });
      setActivo(mejor);
    };
    const alMover = () => {
      if (!frame) frame = requestAnimationFrame(medir);
    };
    medir();
    ul.addEventListener("scroll", alMover, { passive: true });
    window.addEventListener("resize", alMover);
    return () => {
      cancelAnimationFrame(frame);
      ul.removeEventListener("scroll", alMover);
      window.removeEventListener("resize", alMover);
    };
  }, []);

  function deslizar(sentido: 1 | -1) {
    const ul = repisa.current;
    if (ul) ul.scrollBy({ left: sentido * ul.clientWidth * 0.8, behavior: "smooth" });
  }

  return (
    <section className="pt-[clamp(40px,5vw,72px)]">
      {contenido.perfil ? (
        <EncabezadoPerfil perfil={contenido.perfil} />
      ) : (
        <TituloSeccion textos={contenido} />
      )}

      {historias ? (
        <ul className="-mx-[clamp(18px,4vw,48px)] -mt-3 mb-5 flex gap-4 overflow-x-auto px-[clamp(18px,4vw,48px)] pb-1 [scrollbar-width:none] md:hidden" aria-label="Historias">
          {reels.map((r, i) => (
            <li key={`${r.video}-h`} className={`shrink-0 ${clasesVisibilidad(r.visibilidad)}`}>
              <button type="button" onClick={() => setAbierto(i)} className="flex w-[72px] flex-col items-center gap-1.5">
                <span className="block h-[68px] w-[68px] rounded-full border-[2.5px] border-encendido p-[3px]">
                  <span className="relative block h-full w-full overflow-hidden rounded-full bg-elevated">
                    {r.poster || r.productos[0]?.images?.[0]?.url ? (
                      <Image src={(r.poster ?? r.productos[0]?.images?.[0]?.url)!} alt="" fill sizes="68px" className="object-cover" />
                    ) : null}
                  </span>
                </span>
                <span className="line-clamp-1 text-xs font-bold text-text">{r.etiqueta ?? (r.productos[0] ? nombreCorto(r.productos[0]) : "Video")}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="relative">
        <ul
          ref={repisa}
          className="-mx-[clamp(18px,4vw,48px)] flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-px-[clamp(18px,4vw,48px)] px-[clamp(18px,4vw,48px)] pb-2 [scrollbar-width:none] md:gap-4 [&::-webkit-scrollbar]:hidden"
        >
          {reels.map((r, i) => (
            <li
              key={r.video}
              onMouseEnter={() => setActivo(i)}
              className={`w-[min(62vw,232px)] shrink-0 snap-start md:w-[236px] ${clasesVisibilidad(r.visibilidad)}`}
            >
              <TarjetaReel reel={r} activo={i === activo} onAbrir={() => setAbierto(i)} />
            </li>
          ))}
        </ul>
        {!bordes.inicio ? <Flecha sentido={-1} onClick={() => deslizar(-1)} /> : null}
        {!bordes.fin ? <Flecha sentido={1} onClick={() => deslizar(1)} /> : null}
      </div>

      {abierto !== null ? <VisorHistorias reels={reels} inicio={abierto} onCerrar={() => setAbierto(null)} /> : null}
    </section>
  );
}

/** «@usuario» del enlace al perfil (instagram.com/luzatlantica.mdp → @luzatlantica.mdp). */
export function usuarioDelPerfil(perfil: { label: string; href: string }): string {
  try {
    const usuario = new URL(perfil.href).pathname.split("/").filter(Boolean)[0];
    if (usuario) return `@${usuario}`;
  } catch {}
  return perfil.label;
}

/**
 * Cabecera de la repisa como la de un perfil de Instagram: el ícono en el anillo de las historias,
 * el usuario y «Seguir». Reemplaza al título grande de las demás secciones.
 */
function EncabezadoPerfil({ perfil }: { perfil: { label: string; href: string } }) {
  return (
    <div className="mb-6 flex items-center gap-3">
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-[2.5px] border-encendido bg-surface text-text">
        <svg aria-hidden viewBox="0 0 24 24" className="h-[22px] w-[22px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="3" width="18" height="18" rx="5" />
          <circle cx="12" cy="12" r="4" />
          <circle cx="17.5" cy="6.5" r="0.6" fill="currentColor" />
        </svg>
      </span>
      <h2 className="min-w-0 flex-1 truncate font-display text-[clamp(18px,1.8vw,22px)] font-bold text-text">{usuarioDelPerfil(perfil)}</h2>
      <a
        href={perfil.href}
        target="_blank"
        rel="noopener noreferrer"
        className="shrink-0 rounded-full bg-text px-5 py-2 text-[13px] font-extrabold text-surface transition-colors hover:bg-accent"
      >
        Seguir
      </a>
    </div>
  );
}

/** Flechas de la repisa en desktop (en el celular se desliza con el dedo). */
function Flecha({ sentido, onClick }: { sentido: 1 | -1; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={sentido === 1 ? "Ver más videos" : "Ver videos anteriores"}
      className={`absolute top-[38%] z-10 hidden h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-surface text-text shadow-[0_6px_18px_-6px_rgba(15,30,46,0.45)] transition-colors hover:bg-text hover:text-surface md:flex ${
        sentido === 1 ? "-right-2" : "-left-2"
      }`}
    >
      <svg aria-hidden viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d={sentido === 1 ? "m9 6 6 6-6 6" : "m15 6-6 6 6 6"} />
      </svg>
    </button>
  );
}

function TarjetaReel({ reel, activo, onAbrir }: { reel: ReelVista; activo: boolean; onAbrir: () => void }) {
  const [p, ...resto] = reel.productos;
  const titulo = p ? nombreCorto(p) : (reel.etiqueta ?? "Video");
  return (
    <article className="flex h-full flex-col overflow-hidden rounded-[22px] bg-surface shadow-[0_6px_18px_-10px_rgba(15,30,46,0.35)]">
      <div className="relative">
        <VideoVertical src={reel.video} poster={reel.poster} titulo={titulo} onClick={onAbrir} activo={activo} className="aspect-[9/14]" />
        {resto.length > 0 ? (
          <button
            type="button"
            onClick={onAbrir}
            className="absolute left-3 top-3 rounded-full bg-black/60 px-3 py-1.5 text-xs font-extrabold text-white backdrop-blur-sm"
          >
            {reel.productos.length} productos
          </button>
        ) : null}
      </div>
      {p ? (
        <ChipProducto producto={p} />
      ) : !reel.enlace ? (
        <button type="button" onClick={onAbrir} className="px-3 py-3 text-left text-sm font-bold text-text">
          {titulo}
        </button>
      ) : null}
      {reel.enlace ? (
        <Link
          href={reel.enlace.href}
          className={`flex items-center justify-between gap-2 px-4 text-[13px] font-extrabold text-text transition-colors hover:text-accent ${p ? "-mt-1 pb-3" : "min-h-[68px] py-3"}`}
        >
          <span className="min-w-0 truncate">{reel.enlace.label}</span>
          <span aria-hidden>→</span>
        </Link>
      ) : resto.length > 0 ? (
        <button type="button" onClick={onAbrir} className="-mt-1 px-4 pb-3 text-left text-[13px] font-extrabold text-text hover:text-accent">
          Ver los {reel.productos.length} productos →
        </button>
      ) : null}
    </article>
  );
}
