"use client";

import { useId, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { AccentText } from "@myd-org/ui";
import type { OfertaSemanaContent } from "@/data/home-defaults";
import type { Product } from "@/data/products";
import { BotonComprarAhora } from "@/components/carrito/BotonComprarAhora";
import { CuotasLinea } from "@/components/CuotasLinea";
import { CuentaRegresiva } from "@/components/promociones/CuentaRegresiva";
import { useCart } from "@/context/CartContext";
import { usePreciosCuenta } from "@/hooks/usePreciosCuenta";
import { etiquetaStock } from "@/lib/catalogo-vista";
import { mejorCuotaProducto } from "@/lib/cuotas-sin-interes";
import { nombreConMarca } from "@/lib/formato-nombre";
import { fmtPrecio } from "@/lib/format";
import { formatMarca } from "@/lib/formato-rubro";
import { rotuloMedio } from "@/lib/precio-medio-texto";
import { aplicarEstadoPrecio } from "@/lib/precios-cuenta-estado";
import { lineaCarrito, precioConMedio, precioVisible } from "@/lib/vidriera/vidriera";
import { PrecioGrande } from "./PrecioGrande";
import { VideoVertical } from "./VideoVertical";
import { useAgregado } from "./useAgregado";

export type VarianteVista = { etiqueta?: string; producto: Product };

/**
 * La oferta de la semana: la banda oscura de la marca con el video vertical (el mismo de la pauta)
 * a la izquierda y la compra a la derecha. Quien llega desde el anuncio ve lo mismo que lo trajo y
 * lo puede comprar sin buscarlo. Las variantes (potencias, colores) van en pastillas: cambiar de
 * una a otra cambia foto, precio y lo que se compra.
 *
 * En el celular: encabezado, video, compra (en ese orden), sin nada encima del video salvo el
 * botón de sonido.
 */
export function OfertaSemanaVista({ contenido, variantes }: { contenido: OfertaSemanaContent; variantes: VarianteVista[] }) {
  const [elegida, setElegida] = useState(0);
  const estados = usePreciosCuenta(variantes.map((v) => v.producto.id));
  const actual = variantes[Math.min(elegida, variantes.length - 1)];
  const p = aplicarEstadoPrecio(actual.producto, estados.get(actual.producto.id));
  const marca = p.brand ? formatMarca(p.brand) : undefined;
  const { nombre } = nombreConMarca(p.name, marca);
  const foto = p.images?.[0]?.url;
  const sinPrecio = p.precioCuenta === "pendiente" || p.precioCuenta === "consulte" || !(p.price > 0);
  const conMedio = sinPrecio ? null : precioConMedio(p);
  const stock = etiquetaStock(p) ?? (p.stock === "out" ? "Sin stock por ahora" : "En stock");
  const idTitulo = useId();
  const linea = lineaCarrito(p);
  const { agregado, agregar } = useAgregado();
  const { addItem } = useCart();
  // Sin video ni portada, la foto del producto ya va en grande: la miniatura junto al precio sobra
  // y el recuadro de la foto no necesita el alto de un video vertical.
  const conVideo = !!(contenido.video || contenido.poster);

  const encabezado = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      {contenido.eyebrow ? (
        <p className="text-xs font-extrabold uppercase tracking-[0.14em] text-encendido">{contenido.eyebrow}</p>
      ) : (
        <span />
      )}
      {contenido.hasta ? <CuentaRegresiva fin={contenido.hasta} variante="pastilla" className="bg-encendido/15 text-[#ffd08a] ring-encendido/25" /> : null}
    </div>
  );

  return (
    <section
      aria-labelledby={idTitulo}
      className="mt-[clamp(20px,3vw,36px)] overflow-hidden rounded-[28px] bg-primary text-on-primary shadow-[0_30px_60px_-30px_rgba(15,30,46,0.6)] md:grid md:grid-cols-[minmax(0,360px)_minmax(0,1fr)] lg:grid-cols-[minmax(0,400px)_minmax(0,1fr)]"
    >
      <div className="px-5 pb-3 pt-5 md:hidden">{encabezado}</div>

      <div className={`relative bg-black/30 md:aspect-auto md:min-h-[560px] ${conVideo ? "aspect-[9/13]" : "aspect-[5/4]"}`}>
        {contenido.video ? (
          <VideoVertical src={contenido.video} poster={contenido.poster ?? foto} titulo={nombre} className="absolute inset-0" />
        ) : contenido.poster ? (
          <Image src={contenido.poster} alt="" fill sizes="(max-width: 768px) 100vw, 400px" className="object-cover" />
        ) : foto ? (
          // Sin video ni portada: la foto del producto sobre blanco, como en la ficha.
          <div className="absolute inset-4 rounded-2xl bg-white md:inset-6">
            <Image src={foto} alt="" fill sizes="(max-width: 768px) 90vw, 360px" className="object-contain p-6" />
          </div>
        ) : null}
      </div>

      <div className="flex flex-col gap-5 p-5 md:gap-6 md:p-[clamp(28px,3.6vw,52px)]">
        <div className="hidden md:block">{encabezado}</div>

        <div className="flex flex-col gap-2">
          <h2 id={idTitulo} className="font-display text-[clamp(28px,3.6vw,52px)] font-extrabold leading-[1.02] tracking-[-0.03em] text-white">
            <AccentText text={contenido.titulo || nombre} mobileText={contenido.tituloMobile} accentClassName="not-italic text-encendido" />
          </h2>
          {contenido.bajada || contenido.bajadaMobile ? (
            <p className="max-w-[46ch] text-[15px] leading-relaxed text-on-primary/75 md:text-base">
              <AccentText text={contenido.bajada ?? ""} mobileText={contenido.bajadaMobile} />
            </p>
          ) : null}
        </div>

        {variantes.length > 1 ? (
          <div role="group" aria-label="Opciones" className="grid gap-2" style={{ gridTemplateColumns: `repeat(${variantes.length}, minmax(0, 1fr))` }}>
            {variantes.map((v, i) => {
              const activa = i === elegida;
              return (
                <button
                  key={v.producto.id}
                  type="button"
                  onClick={() => setElegida(i)}
                  aria-pressed={activa}
                  className={`min-h-11 rounded-xl border-[1.5px] px-3 text-[15px] font-extrabold transition-colors duration-150 ${
                    activa
                      ? "border-encendido bg-encendido text-primary"
                      : "border-white/25 bg-transparent text-on-primary hover:border-white/50"
                  }`}
                >
                  {v.etiqueta || nombreConMarca(v.producto.name, v.producto.brand ? formatMarca(v.producto.brand) : undefined).nombre}
                </button>
              );
            })}
          </div>
        ) : null}

        <div className="flex items-center gap-4">
          {conVideo ? (
            <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-2xl bg-white md:h-24 md:w-24">
              {foto ? <Image src={foto} alt={nombre} fill sizes="96px" className="object-contain p-2" /> : null}
            </div>
          ) : null}
          <div className="flex min-w-0 flex-col gap-0.5">
            {sinPrecio ? (
              <span className="text-lg font-bold text-white">Consultar precio</span>
            ) : (
              <>
                {p.oldPrice && p.oldPrice > precioVisible(p) ? (
                  // Con campaña de precios: el precio de antes tachado (lo calcula el catálogo, no la vista).
                  <span className="text-sm text-on-primary/60 line-through tabular-nums">{fmtPrecio(p.oldPrice)}</span>
                ) : null}
                <PrecioGrande monto={precioVisible(p)} className="text-white" tamano="lg" />
                {conMedio !== null && p.precioMedio ? (
                  <span className="text-base font-extrabold text-[#ffd08a] tabular-nums">
                    <PrecioGrande monto={conMedio} tamano="sm" /> {rotuloMedio(p.precioMedio)}
                  </span>
                ) : null}
                <CuotasLinea opcion={mejorCuotaProducto(p.cuotasSinInteres)} tono="oscuro" tamano="sm" />
              </>
            )}
          </div>
        </div>

        <p className="flex items-center gap-2 text-sm font-semibold text-on-primary/90">
          {p.stock === "out" ? null : (
            <svg aria-hidden viewBox="0 0 24 24" className="h-[18px] w-[18px] text-success-sobre-oscuro" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 6 9 17l-5-5" />
            </svg>
          )}
          {stock}
        </p>

        <div className="mt-auto flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          <BotonComprarAhora producto={linea} disabled={sinPrecio || p.stock === "out"} className="w-full sm:w-auto sm:min-w-[220px]" />
          <button
            type="button"
            disabled={sinPrecio || p.stock === "out"}
            onClick={() => agregar(() => addItem(linea, 1))}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border-[1.5px] border-white/30 px-6 text-[15px] font-extrabold text-white transition-colors hover:border-white/60 hover:bg-white/5 disabled:opacity-50"
          >
            {agregado ? "Agregado al carrito" : "Agregar al carrito"}
          </button>
          <Link href={`/producto/${p.id}`} className="text-center text-sm font-bold text-on-primary/80 underline-offset-4 hover:text-white hover:underline sm:ml-1">
            Ver detalle
          </Link>
        </div>
      </div>
    </section>
  );
}
