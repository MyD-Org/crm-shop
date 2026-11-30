"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Dialog, Skeleton } from "@myd-org/ui";
import { useCart } from "@/context/CartContext";
import { useHidratado } from "@/lib/hidratado";
import { formatRubro } from "@/lib/formato-rubro";
import {
  HREF_CARRITO,
  HREF_CATALOGO,
  HREF_CUENTA,
  etiquetaCarrito,
  hrefCategoria,
  itemActivo,
  ocultaMenuInferior,
  textoContadorCarrito,
  type IdItemMenuInferior,
} from "@/lib/menu-inferior";

function IconoInicio() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden>
      <path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z" />
    </svg>
  );
}

function IconoCategorias() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <rect x="4" y="4" width="7" height="7" rx="1.5" />
      <rect x="13" y="4" width="7" height="7" rx="1.5" />
      <rect x="4" y="13" width="7" height="7" rx="1.5" />
      <rect x="13" y="13" width="7" height="7" rx="1.5" />
    </svg>
  );
}

function IconoCarrito() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden>
      <path d="M3 4h2l2.4 11h10.2L20 8H6.2" />
      <circle cx="9" cy="19.5" r="1.5" />
      <circle cx="17" cy="19.5" r="1.5" />
    </svg>
  );
}

function IconoCuenta() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" />
    </svg>
  );
}

function Chevron() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden className="ml-auto shrink-0 text-muted">
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

/** Clases de cada ítem: 4 columnas iguales, todo el alto de la barra como área táctil. */
function clasesItem(activo: boolean) {
  return `relative flex h-full w-full flex-col items-center justify-center gap-0.5 text-[11px] font-bold transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent ${
    activo
      ? "text-text after:absolute after:inset-x-[30%] after:top-0 after:h-[3px] after:rounded-b-sm after:bg-primary"
      : "text-muted hover:text-text"
  }`;
}

/**
 * Menú inferior del celular (debajo de `lg`, diseño 2B): Inicio, Categorías
 * (hoja con las categorías del nav), Carrito (con el contador de unidades) y
 * Cuenta (`/cuenta`). Reemplaza a la píldora «Ver carrito» y a la cuenta y el
 * carrito del header en el celular.
 *
 * No se pinta en la ficha, el carrito y el checkout (`ocultaMenuInferior`):
 * ahí la página tiene su barra fija abajo. De respaldo, globals.css lo oculta
 * en cualquier página marcada con `data-barra-compra` o
 * `data-sin-footer-mobile`. El espaciador del final reserva su alto para que
 * el footer y el contenido no queden tapados, y la barra minimizada del chat
 * se apoya encima (regla de `[data-menu-inferior]` en globals.css).
 *
 * `categorias`: las del nav, del hueco por request (MenuInferiorServidor);
 * null = todavía no llegaron (shell estático): la hoja muestra siluetas.
 */
export function MenuInferior({ categorias }: { categorias: string[] | null }) {
  const pathname = usePathname();
  const { count } = useCart();
  const hidratado = useHidratado();
  const [hojaAbierta, setHojaAbierta] = useState(false);

  if (ocultaMenuInferior(pathname)) return null;

  // El carrito vive en el navegador: hasta hidratar, sin contador (igual que el HTML del servidor).
  const unidades = hidratado ? count : 0;
  const contador = textoContadorCarrito(unidades);
  const activo = itemActivo(pathname);
  const actual = (id: IdItemMenuInferior) => (activo === id ? ("page" as const) : undefined);
  const cerrarHoja = () => setHojaAbierta(false);

  const enlace = (id: IdItemMenuInferior, href: string, label: string, icono: ReactNode, extra?: ReactNode, ariaLabel?: string) => (
    <li className="h-full">
      <Link href={href} aria-current={actual(id)} aria-label={ariaLabel} className={clasesItem(activo === id)}>
        {icono}
        {extra}
        {label}
      </Link>
    </li>
  );

  return (
    <div data-menu-inferior className="lg:hidden">
      {/* Reserva el alto del menú al final de la página: sin esto tapaba el final del footer. */}
      <div aria-hidden className="h-[calc(var(--alto-menu-inferior)+env(safe-area-inset-bottom))]" />

      <nav
        aria-label="Menú principal"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]"
      >
        <ul className="grid h-(--alto-menu-inferior) grid-cols-4">
          {enlace("inicio", "/", "Inicio", <IconoInicio />)}
          <li className="h-full">
            <button
              type="button"
              onClick={() => setHojaAbierta(true)}
              aria-haspopup="dialog"
              aria-expanded={hojaAbierta}
              aria-current={actual("categorias")}
              className={clasesItem(activo === "categorias")}
            >
              <IconoCategorias />
              Categorías
            </button>
          </li>
          {enlace(
            "carrito",
            HREF_CARRITO,
            "Carrito",
            <IconoCarrito />,
            contador ? (
              <span
                aria-hidden
                className="absolute top-1.5 left-[calc(50%+4px)] flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-highlight px-1 text-[11px] font-extrabold tabular-nums text-primary"
              >
                {contador}
              </span>
            ) : null,
            etiquetaCarrito(unidades),
          )}
          {enlace("cuenta", HREF_CUENTA, "Cuenta", <IconoCuenta />)}
        </ul>
      </nav>

      <Dialog open={hojaAbierta} onOpenChange={setHojaAbierta} placement="sheet" title="Categorías">
        <ul className="-mx-2 flex flex-col">
          <li>
            <Link
              href={HREF_CATALOGO}
              onClick={cerrarHoja}
              className="flex min-h-12 items-center gap-3 rounded-md px-2 text-[15px] font-bold text-text transition-colors hover:bg-elevated"
            >
              Ver todo el catálogo
              <Chevron />
            </Link>
          </li>
          {categorias === null
            ? Array.from({ length: 6 }, (_, i) => (
                <li key={i} aria-hidden className="flex min-h-12 items-center px-2">
                  <Skeleton className="h-4 w-2/3" />
                </li>
              ))
            : categorias.map((cat) => (
                <li key={cat} className="border-t border-border">
                  <Link
                    href={hrefCategoria(cat)}
                    onClick={cerrarHoja}
                    className="flex min-h-12 items-center gap-3 rounded-md px-2 text-[15px] font-semibold text-text transition-colors hover:bg-elevated"
                  >
                    {formatRubro(cat)}
                    <Chevron />
                  </Link>
                </li>
              ))}
        </ul>
      </Dialog>
    </div>
  );
}
