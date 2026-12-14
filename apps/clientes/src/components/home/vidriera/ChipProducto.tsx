"use client";

import Image from "next/image";
import Link from "next/link";
import type { Product } from "@/data/products";
import { useCart } from "@/context/CartContext";
import { nombreConMarca } from "@/lib/formato-nombre";
import { formatMarca } from "@/lib/formato-rubro";
import { rotuloMedio } from "@/lib/precio-medio-texto";
import { lineaCarrito, precioConMedio, precioVisible } from "@/lib/vidriera/vidriera";
import { PrecioGrande } from "./PrecioGrande";
import { useAgregado } from "./useAgregado";

/** Nombre para mostrar (sin la marca repetida), como en la card del catálogo. */
export function nombreCorto(p: Pick<Product, "name" | "brand">): string {
  return nombreConMarca(p.name, p.brand ? formatMarca(p.brand) : undefined).nombre;
}

/** Foto, nombre, precio y un «+» que lo suma al carrito sin salir de la home. */
export function ChipProducto({ producto: p, oscuro = false }: { producto: Product; oscuro?: boolean }) {
  const { addItem } = useCart();
  const { agregado, agregar } = useAgregado();
  const nombre = nombreCorto(p);
  const foto = p.images?.[0]?.url;
  // El precio que se muestra es el de Transferencia (el mismo del cartel de los videos); el de lista
  // queda sólo si el producto no tiene precio con medio destacado.
  const conMedio = precioConMedio(p);
  return (
    <div className="flex items-center gap-2.5 p-2.5">
      <Link href={`/producto/${p.id}`} className="flex min-w-0 flex-1 items-center gap-2.5">
        <span className={`relative h-12 w-12 shrink-0 overflow-hidden rounded-xl ${oscuro ? "bg-white" : "bg-elevated"}`}>
          {foto ? <Image src={foto} alt="" fill sizes="48px" className="object-contain p-1" /> : null}
        </span>
        <span className="flex min-w-0 flex-col">
          <span className={`line-clamp-2 text-[13px] font-bold leading-tight ${oscuro ? "text-white" : "text-text"}`}>{nombre}</span>
          <PrecioGrande monto={conMedio ?? precioVisible(p)} tamano="sm" className={`text-[15px] font-extrabold ${oscuro ? "text-white" : "text-primary"}`} />
          {conMedio !== null && p.precioMedio ? (
            <span className={`text-[11px] font-semibold leading-tight ${oscuro ? "text-white/70" : "text-muted"}`}>{rotuloMedio(p.precioMedio)}</span>
          ) : null}
        </span>
      </Link>
      <button
        type="button"
        onClick={() => agregar(() => addItem(lineaCarrito(p), 1))}
        aria-label={agregado ? `${nombre}: agregado al carrito` : `Agregar ${nombre} al carrito`}
        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-[transform,background-color] duration-200 active:scale-95 ${
          agregado ? "bg-success text-white" : oscuro ? "bg-encendido text-primary" : "bg-primary text-on-primary hover:bg-primary-hover"
        }`}
      >
        {agregado ? (
          <svg aria-hidden viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 6 9 17l-5-5" />
          </svg>
        ) : (
          <svg aria-hidden viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
            <path d="M12 5v14M5 12h14" />
          </svg>
        )}
      </button>
    </div>
  );
}
