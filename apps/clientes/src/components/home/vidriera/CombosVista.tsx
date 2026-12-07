"use client";

import Image from "next/image";
import Link from "next/link";
import { clasesVisibilidad, type CombosContent, type ItemCombo } from "@/data/home-defaults";
import type { Product } from "@/data/products";
import { TituloSeccion } from "@/components/home/TituloSeccion";
import { useCart } from "@/context/CartContext";
import { fmtPrecio } from "@/lib/format";
import { lineaCarrito, totalCombo, type LineaResuelta } from "@/lib/vidriera/vidriera";
import { nombreCorto } from "./ChipProducto";
import { PrecioGrande } from "./PrecioGrande";
import { useAgregado } from "./useAgregado";

export type ComboVista = Omit<ItemCombo, "lineas"> & { lineas: LineaResuelta<Product>[] };

/** Cuántas líneas se listan antes de «y N más». */
const LINEAS_A_LA_VISTA = 3;

/**
 * Combos: varios productos (con su cantidad) que entran al carrito de un toque. El total es el
 * mismo que va a cotizar el carrito (precio de cada producto por su cantidad, con el descuento por
 * cantidad de la campaña si la cantidad lo alcanza): no hay un «precio de combo» aparte que pueda
 * diferir del checkout.
 */
export function CombosVista({ contenido, combos }: { contenido: CombosContent; combos: ComboVista[] }) {
  return (
    <section className="pt-[clamp(56px,7vw,96px)]">
      <TituloSeccion textos={contenido} linkTodos={contenido.linkTodos} />
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-5">
        {combos.map((c) => (
          <li key={c.titulo} className={clasesVisibilidad(c.visibilidad)}>
            <TarjetaCombo combo={c} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function TarjetaCombo({ combo }: { combo: ComboVista }) {
  const { addItems } = useCart();
  const { agregado, agregar } = useAgregado();
  const t = totalCombo(combo.lineas);
  // Una foto por producto (hasta 3); un combo de un solo producto («3 lámparas») repite la suya.
  const unicas = combo.lineas.flatMap((l) => (l.producto.images?.[0]?.url ? [l.producto.images[0].url] : []));
  const fotos =
    unicas.length === 1 && combo.lineas[0].cantidad > 1
      ? Array.from({ length: Math.min(3, combo.lineas[0].cantidad) }, () => unicas[0])
      : unicas.slice(0, 3);
  const resto = combo.lineas.length - LINEAS_A_LA_VISTA;

  return (
    <article className="flex h-full flex-col gap-4 rounded-[24px] bg-surface p-4 shadow-[0_6px_18px_-12px_rgba(15,30,46,0.35)] ring-1 ring-black/5 md:p-5">
      <div className="relative h-[156px] overflow-hidden rounded-[18px] bg-elevated">
        {combo.imagen ? (
          <Image src={combo.imagen} alt="" fill sizes="(max-width: 640px) 100vw, 33vw" className="object-cover" />
        ) : (
          // Sin foto propia: las de los productos, superpuestas en abanico.
          <div className="absolute inset-0 flex items-center justify-center">
            {fotos.map((f, n) => (
              <span
                key={`${f}-${n}`}
                className="relative -mx-3 h-[118px] w-[118px] overflow-hidden rounded-2xl bg-white shadow-[0_6px_16px_-8px_rgba(15,30,46,0.45)] ring-1 ring-black/5"
                style={{ transform: `rotate(${(n - (fotos.length - 1) / 2) * 7}deg) translateY(${n === 1 ? -6 : 4}px)`, zIndex: n === 1 ? 2 : 1 }}
              >
                <Image src={f} alt="" fill sizes="118px" className="object-contain p-2" />
              </span>
            ))}
          </div>
        )}
        {t.unidades > 1 ? (
          <span className="absolute right-3 top-3 z-10 rounded-full bg-primary px-2.5 py-1 text-xs font-extrabold text-on-primary shadow-sm">
            {t.unidades} productos
          </span>
        ) : null}
      </div>

      <div className="flex flex-col gap-1.5">
        {combo.eyebrow ? <p className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-accent">{combo.eyebrow}</p> : null}
        <h3 className="font-display text-[19px] font-bold leading-snug text-text">{combo.titulo}</h3>
        {combo.bajada ? <p className="text-sm leading-relaxed text-muted">{combo.bajada}</p> : null}
      </div>

      <ul className="flex flex-col gap-1 border-t border-black/5 pt-3 text-[13px] text-text">
        {combo.lineas.slice(0, LINEAS_A_LA_VISTA).map((l) => (
          <li key={l.producto.id} className="flex gap-2">
            <span className="shrink-0 font-bold tabular-nums text-muted">{l.cantidad} ×</span>
            <Link href={`/producto/${l.producto.id}`} className="line-clamp-1 hover:text-accent hover:underline">
              {nombreCorto(l.producto)}
            </Link>
          </li>
        ))}
        {resto > 0 ? <li className="pl-6 text-muted">y {resto} {resto === 1 ? "producto más" : "productos más"}</li> : null}
      </ul>

      <div className="mt-auto flex items-end justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          {t.sinDescuento !== null ? <span className="text-xs text-muted line-through tabular-nums">{fmtPrecio(t.sinDescuento)}</span> : null}
          <PrecioGrande monto={t.total} className="text-primary" />
          {t.totalMedio !== null && t.medio ? (
            <span className="text-[13px] font-extrabold text-accent tabular-nums">
              {fmtPrecio(t.totalMedio)} con {t.medio}
            </span>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => agregar(() => addItems(combo.lineas.map((l) => ({ item: lineaCarrito(l.producto), qty: l.cantidad }))))}
          className={`inline-flex min-h-12 shrink-0 items-center gap-2 rounded-xl px-4 text-[15px] font-extrabold transition-colors duration-200 ${
            agregado ? "bg-success text-white" : "bg-primary text-on-primary hover:bg-primary-hover"
          }`}
        >
          {agregado ? (
            <>
              <svg aria-hidden viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 6 9 17l-5-5" />
              </svg>
              Agregado
            </>
          ) : (
            "Agregar combo"
          )}
        </button>
      </div>
    </article>
  );
}
