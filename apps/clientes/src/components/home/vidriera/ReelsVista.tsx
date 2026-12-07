"use client";

import { useState } from "react";
import Image from "next/image";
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
  visibilidad?: SoloEn;
  /** null = sin producto que se pueda vender: el video va solo. */
  producto: Product | null;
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

  return (
    <section className="pt-[clamp(40px,5vw,72px)]">
      <div className="flex items-end justify-between gap-4">
        <div className="min-w-0 flex-1">
          <TituloSeccion textos={contenido} />
        </div>
        {contenido.perfil ? (
          <a
            href={contenido.perfil.href}
            target="_blank"
            rel="noopener noreferrer"
            className="mb-8 hidden shrink-0 border-b-[1.5px] border-text pb-[3px] text-[13px] font-extrabold text-text transition-colors hover:border-accent hover:text-accent md:inline"
          >
            {contenido.perfil.label}
          </a>
        ) : null}
      </div>

      {historias ? (
        <ul className="-mx-[clamp(18px,4vw,48px)] -mt-3 mb-5 flex gap-4 overflow-x-auto px-[clamp(18px,4vw,48px)] pb-1 [scrollbar-width:none] md:hidden" aria-label="Historias">
          {reels.map((r, i) => (
            <li key={`${r.video}-h`} className={`shrink-0 ${clasesVisibilidad(r.visibilidad)}`}>
              <button type="button" onClick={() => setAbierto(i)} className="flex w-[72px] flex-col items-center gap-1.5">
                <span className="block h-[68px] w-[68px] rounded-full border-[2.5px] border-encendido p-[3px]">
                  <span className="relative block h-full w-full overflow-hidden rounded-full bg-elevated">
                    {r.poster || r.producto?.images?.[0]?.url ? (
                      <Image src={(r.poster ?? r.producto?.images?.[0]?.url)!} alt="" fill sizes="68px" className="object-cover" />
                    ) : null}
                  </span>
                </span>
                <span className="line-clamp-1 text-xs font-bold text-text">{r.etiqueta ?? (r.producto ? nombreCorto(r.producto) : "Video")}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <ul className="-mx-[clamp(18px,4vw,48px)] flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-px-[clamp(18px,4vw,48px)] px-[clamp(18px,4vw,48px)] pb-2 [scrollbar-width:thin] md:gap-4">
        {reels.map((r, i) => (
          <li key={r.video} className={`w-[min(62vw,232px)] shrink-0 snap-start md:w-[236px] ${clasesVisibilidad(r.visibilidad)}`}>
            <TarjetaReel reel={r} onAbrir={() => setAbierto(i)} />
          </li>
        ))}
      </ul>

      {contenido.perfil ? (
        <a
          href={contenido.perfil.href}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-4 inline-block border-b-[1.5px] border-text pb-[3px] text-[13px] font-extrabold text-text md:hidden"
        >
          {contenido.perfil.label}
        </a>
      ) : null}

      {abierto !== null ? <VisorHistorias reels={reels} inicio={abierto} onCerrar={() => setAbierto(null)} /> : null}
    </section>
  );
}

function TarjetaReel({ reel, onAbrir }: { reel: ReelVista; onAbrir: () => void }) {
  const p = reel.producto;
  const titulo = p ? nombreCorto(p) : (reel.etiqueta ?? "Video");
  return (
    <article className="flex h-full flex-col overflow-hidden rounded-[22px] bg-surface shadow-[0_6px_18px_-10px_rgba(15,30,46,0.35)]">
      <VideoVertical src={reel.video} poster={reel.poster} titulo={titulo} onClick={onAbrir} className="aspect-[9/14]" />
      {p ? <ChipProducto producto={p} /> : (
        <button type="button" onClick={onAbrir} className="px-3 py-3 text-left text-sm font-bold text-text">
          {titulo}
        </button>
      )}
    </article>
  );
}
