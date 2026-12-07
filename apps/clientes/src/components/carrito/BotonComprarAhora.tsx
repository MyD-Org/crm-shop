"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { cn } from "@myd-org/ui";
import { useCart, type CartItem } from "@/context/CartContext";
import { useAlOcultar } from "@/lib/use-al-ocultar";

/**
 * «Comprar ahora»: suma el producto al carrito (si ya estaba, lo deja como está: no duplica la
 * cantidad que el cliente eligió antes) y va directo al checkout. El checkout lee el carrito local,
 * así que no hace falta esperar a que se sincronice con el servidor. El evento `agregar_carrito`
 * sale de `addItem` y el de `iniciar_checkout`, del checkout: el botón no emite nada propio.
 *
 * Sin estilos del DS a propósito: va sobre fondos distintos (la banda oscura de la oferta, la ficha),
 * y cada lugar le pasa su `className`. Por defecto, el dorado de «lo que se enciende».
 */
export function BotonComprarAhora({
  producto,
  cantidad = 1,
  disabled = false,
  className,
  etiqueta = "Comprar ahora",
}: {
  producto: Omit<CartItem, "qty">;
  cantidad?: number;
  disabled?: boolean;
  className?: string;
  etiqueta?: string;
}) {
  const router = useRouter();
  const { items, addItem } = useCart();
  const [yendo, setYendo] = useState(false);
  // Next deja la página anterior montada (oculta): al volver con «Atrás» el botón tiene que estar
  // listo otra vez, no trabado en «yendo».
  useAlOcultar(() => setYendo(false));
  const sinPrecio = !(producto.price > 0);

  function comprar() {
    if (yendo) return;
    setYendo(true);
    if (!items.some((i) => i.id === producto.id)) addItem(producto, cantidad);
    router.push("/checkout");
  }

  return (
    <button
      type="button"
      onClick={comprar}
      disabled={disabled || sinPrecio || yendo}
      aria-busy={yendo || undefined}
      className={cn(
        "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-encendido px-6 text-base font-extrabold text-primary shadow-[0_8px_24px_-10px_rgba(255,181,71,0.8)] transition-[transform,background-color] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] hover:-translate-y-0.5 hover:bg-[#ffc56e] active:translate-y-0 disabled:pointer-events-none disabled:opacity-60 motion-reduce:transition-none motion-reduce:hover:translate-y-0",
        className,
      )}
    >
      {etiqueta}
      <svg aria-hidden viewBox="0 0 24 24" className={cn("h-5 w-5", yendo && "animate-pulse")} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 12h14M13 6l6 6-6 6" />
      </svg>
    </button>
  );
}
