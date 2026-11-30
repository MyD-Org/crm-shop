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
 * Diseño: barra clara y liviana (fondo translúcido con desenfoque y una línea fina arriba). El
 * ítem activo se marca con el color primario y una pastilla suave detrás del ícono; los demás van
 * en gris. Etiquetas cortas de 11 px, área táctil de toda la columna.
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

  const item = (id: IdItemMenuInferior, href: string, label: string, ariaLabel?: string) => {
    const esActivo = activo === id;
    return (
      <li className="h-full">
        <Link
          href={href}
          aria-current={esActivo ? "page" : undefined}
          aria-label={ariaLabel}
          className={`group flex h-full w-full flex-col items-center justify-center gap-1 text-[11px] leading-none tracking-[0.01em] transition-colors focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-ring ${
            esActivo ? "font-semibold text-primary" : "font-medium text-muted active:text-text"
          }`}
        >
          <span
            className={`relative flex h-8 w-14 items-center justify-center rounded-full transition-colors duration-200 ${
              esActivo ? "bg-primary-soft" : "group-active:bg-elevated"
            }`}
          >
            <Icono activo={esActivo}>{ICONOS[id]}</Icono>
            {id === "carrito" && contador ? (
              <span
                aria-hidden
                className="absolute top-0 right-2 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold tabular-nums text-on-primary ring-2 ring-bg"
              >
                {contador}
              </span>
            ) : null}
          </span>
          {label}
        </Link>
      </li>
    );
  };

  return (
    <div data-menu-inferior className="lg:hidden">
      {/* Reserva el alto del menú (h-16, 4rem = --alto-menu-inferior de globals.css) al final de la
          página: sin esto tapaba el final del footer. Alto literal y no la variable: si el CSS global
          llegara sin ella, el menú no se achica. */}
      <div aria-hidden className="h-[calc(4rem+env(safe-area-inset-bottom))]" />

      <nav
        aria-label="Menú principal"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border/70 bg-bg/90 pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] backdrop-blur-md"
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
            className="absolute right-4 bottom-full mb-3 flex size-11 items-center justify-center rounded-full border border-border bg-bg/95 text-text shadow-2 backdrop-blur-md transition-transform active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M12 19V5M6 11l6-6 6 6" />
            </svg>
          </button>
        ) : null}
        <ul className="mx-auto grid h-16 max-w-md grid-cols-4">
          {item("inicio", "/", "Inicio")}
          {item("catalogo", HREF_CATALOGO, "Catálogo")}
          {item("carrito", HREF_CARRITO, "Carrito", etiquetaCarrito(unidades))}
          {item("cuenta", HREF_CUENTA, "Cuenta")}
        </ul>
      </nav>
    </div>
  );
}
