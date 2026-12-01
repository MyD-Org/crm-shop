"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCart } from "@/context/CartContext";
import { useHidratado } from "@/lib/hidratado";
import { useVolverArribaPedido } from "@/lib/volver-arriba";
import { TEXTOS_INFINITO } from "@/lib/catalogo-infinito";
import {
  HREF_CARRITO,
  HREF_CATALOGO,
  HREF_CUENTA,
  etiquetaCarrito,
  itemActivo,
  ocultaMenuInferior,
  textoContadorCarrito,
  type IdItemMenuInferior,
} from "@/lib/menu-inferior";

/** Íconos de trazo fino (1.75) a 24 px: el activo engrosa el trazo, no cambia de dibujo. */
function Icono({ activo, children }: { activo: boolean; children: ReactNode }) {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={activo ? 2.1 : 1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {children}
    </svg>
  );
}

const ICONOS: Record<IdItemMenuInferior, ReactNode> = {
  inicio: <path d="M3.5 10.5 12 4l8.5 6.5V19a1 1 0 0 1-1 1H15v-5.5h-6V20H4.5a1 1 0 0 1-1-1z" />,
  catalogo: (
    <>
      <rect x="4" y="4" width="6.5" height="6.5" rx="1.75" />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.75" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.75" />
      <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.75" />
    </>
  ),
  carrito: (
    <>
      <path d="M3 4h2.2l2.3 10.6a1 1 0 0 0 1 .8h8.9a1 1 0 0 0 1-.8L20 8H6.1" />
      <circle cx="9.5" cy="19.5" r="1.3" />
      <circle cx="17" cy="19.5" r="1.3" />
    </>
  ),
  cuenta: (
    <>
      <circle cx="12" cy="8.5" r="3.75" />
      <path d="M5 20c1.3-3.4 3.9-5.2 7-5.2s5.7 1.8 7 5.2" />
    </>
  ),
};

/**
 * Menú inferior del celular (debajo de `lg`): Inicio, Catálogo, Carrito (con el contador de
 * unidades) y Cuenta (`/cuenta`). Reemplaza a la píldora «Ver carrito» y a la cuenta y el carrito
 * del header en el celular.
 *
 * Diseño «isla flotante» (elegido el 30/11): una cápsula carbón (`primary`) separada de los bordes
 * y del pie, que flota sobre los productos. La sección activa se enciende en dorado sodio
 * (`--color-encendido`) con su nombre; las demás van sólo con el ícono en claro. 60 px de alto,
 * pastillas de 48 px (área táctil holgada).
 *
 * No se pinta en la ficha, el carrito y el checkout (`ocultaMenuInferior`): ahí la página tiene su
 * barra fija abajo. De respaldo, globals.css lo oculta en cualquier página marcada con
 * `data-barra-compra` o `data-sin-footer-mobile`. El espaciador del final reserva su alto para que
 * el footer y el contenido no queden tapados, y la barra minimizada del chat se apoya encima
 * (regla de `[data-menu-inferior]` en globals.css).
 */
export function MenuInferior() {
  const pathname = usePathname();
  const { count } = useCart();
  const hidratado = useHidratado();
  const volverArriba = useVolverArribaPedido();

  // En el carrito, hasta saber si tiene productos (el carrito vive en el navegador) no se muestra:
  // con productos va su barra de compra; vacío, el menú.
  if (ocultaMenuInferior(pathname, !hidratado || count > 0)) return null;

  // El carrito vive en el navegador: hasta hidratar, sin contador (igual que el HTML del servidor).
  const unidades = hidratado ? count : 0;
  const contador = textoContadorCarrito(unidades);
  const activo = itemActivo(pathname);

  // Cada ítem es una pastilla dentro de la isla. La activa se enciende (dorado sodio, carbón encima)
  // y muestra su nombre; las demás, sólo el ícono en claro (el nombre va en `aria-label`). La activa
  // crece (`flex-grow`) con una transición corta: el cambio de sección se ve, sin rebotes.
  const item = (id: IdItemMenuInferior, href: string, label: string, ariaLabel?: string) => {
    const esActivo = activo === id;
    const badge =
      id === "carrito" && contador ? (
        <span
          aria-hidden
          className={`absolute -top-1 -right-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-bold tabular-nums ring-2 ${
            esActivo ? "bg-primary text-encendido ring-encendido" : "bg-encendido text-primary ring-primary"
          }`}
        >
          {contador}
        </span>
      ) : null;
    return (
      <li className={`flex h-full min-w-0 motion-safe:transition-[flex-grow] motion-safe:duration-300 motion-safe:ease-[cubic-bezier(0.23,1,0.32,1)] ${esActivo ? "grow-[1.7]" : "grow"}`}>
        <Link
          href={href}
          aria-current={esActivo ? "page" : undefined}
          aria-label={ariaLabel ?? label}
          className={`flex h-full w-full items-center justify-center gap-2 rounded-full text-[13px] font-semibold leading-none motion-safe:transition-colors motion-safe:duration-200 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-encendido ${
            esActivo ? "bg-encendido text-primary" : "text-on-primary/70 active:bg-on-primary/10 active:text-on-primary"
          }`}
        >
          <span className="relative flex shrink-0">
            <Icono activo={esActivo}>{ICONOS[id]}</Icono>
            {badge}
          </span>
          {esActivo ? <span className="truncate">{label}</span> : null}
        </Link>
      </li>
    );
  };

  return (
    <div data-menu-inferior className="lg:hidden">
      {/* Reserva el lugar de la isla (5,25rem = --alto-menu-inferior de globals.css) al final de la
          página: sin esto tapaba el final del footer. Alto literal y no la variable: si el CSS global
          llegara sin ella, el menú no se achica. */}
      <div aria-hidden className="h-[calc(5.25rem+env(safe-area-inset-bottom))]" />

      {/* Isla flotante: cápsula carbón separada de los bordes, sobre el contenido. */}
      <nav
        aria-label="Menú principal"
        className="fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-40 mx-auto max-w-md pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]"
      >
        {volverArriba ? (
          // Pegado encima del menú, a la derecha: un círculo chico con la flecha (el texto va en el
          // nombre accesible). Lo pide el catálogo infinito (lib/volver-arriba.ts).
          <button
            type="button"
            data-volver-arriba=""
            aria-label={TEXTOS_INFINITO.volverArriba}
            onClick={() => {
              const reducir = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
              window.scrollTo({ top: 0, behavior: reducir ? "auto" : "smooth" });
            }}
            className="absolute right-1 bottom-full mb-3 flex size-11 items-center justify-center rounded-full border border-border bg-bg/95 text-text shadow-2 backdrop-blur-md transition-transform active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M12 19V5M6 11l6-6 6 6" />
            </svg>
          </button>
        ) : null}
        <ul className="flex h-15 gap-1 rounded-full bg-primary p-1.5 shadow-[0_10px_30px_-8px_rgba(8,9,11,0.45),0_2px_6px_rgba(8,9,11,0.2)]">
          {item("inicio", "/", "Inicio")}
          {item("catalogo", HREF_CATALOGO, "Catálogo")}
          {item("carrito", HREF_CARRITO, "Carrito", etiquetaCarrito(unidades))}
          {item("cuenta", HREF_CUENTA, "Cuenta")}
        </ul>
      </nav>
    </div>
  );
}
