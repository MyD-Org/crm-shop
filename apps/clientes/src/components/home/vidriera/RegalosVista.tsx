"use client";

import { useId, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { AccentText } from "@myd-org/ui";
import type { RegalosContent } from "@/data/home-defaults";
import type { Product } from "@/data/products";
import { TarjetaProductoCarrusel } from "@/components/TarjetaProductoCarrusel";
import type { RangoPrecio } from "@/lib/vidriera/vidriera";

/**
 * Repisa por presupuesto: la banda oscura de la marca, pestañas por rango de precio («Hasta
 * $ 30.000») y las cards de siempre del catálogo (precio, cuotas, agregar). Sirve para cualquier
 * ocasión (quien busca un regalo piensa primero cuánto quiere gastar): textos, fecha y foto de fondo
 * son del comercio. La foto se oscurece con el color de la marca para que el texto se lea.
 */
export function RegalosVista({ contenido, rangos }: { contenido: RegalosContent; rangos: RangoPrecio<Product>[] }) {
  const [activo, setActivo] = useState(0);
  const idTitulo = useId();
  const idPanel = useId();
  const rango = rangos[Math.min(activo, rangos.length - 1)];

  return (
    <section
      aria-labelledby={idTitulo}
      className="relative mt-[clamp(56px,7vw,96px)] overflow-hidden rounded-[32px] bg-primary px-[clamp(18px,3.4vw,48px)] py-[clamp(32px,4.4vw,64px)] text-on-primary"
    >
      {contenido.fondo ? (
        <>
          <Image src={contenido.fondo} alt="" aria-hidden fill sizes="100vw" className="pointer-events-none object-cover" />
          <span aria-hidden className="pointer-events-none absolute inset-0 bg-gradient-to-b from-primary/85 via-primary/75 to-primary/90" />
        </>
      ) : (
        // Luz cálida de fondo: un solo halo dorado, quieto, detrás del título.
        <span aria-hidden className="pointer-events-none absolute -right-24 -top-32 h-80 w-80 rounded-full bg-encendido/20 blur-3xl" />
      )}

      <div className="relative flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
        <div className="flex max-w-[56ch] flex-col gap-2">
          {contenido.eyebrow ? <p className="text-xs font-extrabold uppercase tracking-[0.14em] text-encendido">{contenido.eyebrow}</p> : null}
          <h2 id={idTitulo} className="font-display text-[clamp(30px,3.6vw,48px)] font-extrabold leading-[1.05] tracking-[-0.03em] text-white">
            <AccentText text={contenido.titulo ?? ""} mobileText={contenido.tituloMobile} accentClassName="not-italic text-encendido" />
          </h2>
          {contenido.bajada || contenido.bajadaMobile ? (
            <p className="text-[15px] leading-relaxed text-on-primary/75">
              <AccentText text={contenido.bajada ?? ""} mobileText={contenido.bajadaMobile} />
            </p>
          ) : null}
        </div>

        {rangos.length > 1 ? (
          <div role="tablist" aria-label="Presupuesto" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
            {rangos.map((r, i) => (
              <button
                key={r.etiqueta}
                type="button"
                role="tab"
                aria-selected={i === activo}
                aria-controls={idPanel}
                onClick={() => setActivo(i)}
                className={`min-h-11 shrink-0 whitespace-nowrap rounded-full border-[1.5px] px-4 text-sm font-extrabold transition-colors duration-150 ${
                  i === activo ? "border-encendido bg-encendido text-primary" : "border-white/25 text-on-primary hover:border-white/50"
                }`}
              >
                {r.etiqueta}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {/* Celular: carrusel con cards anchas (en dos columnas angostas el sello de campaña tapaba la
          foto). Desde md, la grilla. */}
      <ul
        id={idPanel}
        role="tabpanel"
        aria-label={rango.etiqueta}
        className="relative -mx-[clamp(18px,3.4vw,48px)] mt-7 flex snap-x snap-mandatory scroll-px-[clamp(18px,3.4vw,48px)] gap-3 overflow-x-auto px-[clamp(18px,3.4vw,48px)] pb-2 [scrollbar-width:none] md:mx-0 md:grid md:grid-cols-3 md:gap-4 md:overflow-visible md:px-0 md:pb-0 lg:grid-cols-4"
      >
        {rango.productos.map((p) => (
          <li key={p.id} className="w-[68vw] max-w-[270px] shrink-0 snap-start text-text md:w-auto md:max-w-none">
            <TarjetaProductoCarrusel producto={p} />
          </li>
        ))}
      </ul>

      {contenido.linkTodos ? (
        <Link
          href={contenido.linkTodos}
          className="relative mt-6 inline-flex min-h-12 items-center rounded-xl border-[1.5px] border-white/30 px-5 text-[15px] font-extrabold text-white transition-colors hover:border-white/60"
        >
          {contenido.linkTodosTexto || "Ver más"}
        </Link>
      ) : null}
    </section>
  );
}
