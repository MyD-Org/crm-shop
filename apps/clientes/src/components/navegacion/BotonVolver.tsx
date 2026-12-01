"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { destinoVolver } from "@/lib/menu-inferior";

/**
 * ¿Hubo alguna navegación dentro de la tienda desde que se cargó? Si sí, «Volver» es el atrás del
 * navegador (vuelve a la grilla en el mismo lugar); si no (se entró directo a una ficha desde Google
 * o un link), atrás saldría de la tienda: va a la sección madre (`destinoVolver`).
 */
let rutaInicial: string | null = null;
let navegoDentro = false;

/**
 * Lo llama el header en TODAS las páginas (persiste entre ellas): registra la primera ruta y si
 * después cambió. No alcanza con hacerlo en la flecha, que no está en las pestañas del menú.
 */
export function useRegistrarNavegacion(pathname: string | null) {
  useEffect(() => {
    if (pathname === null) return;
    if (rutaInicial === null) rutaInicial = pathname;
    else if (pathname !== rutaInicial) navegoDentro = true;
  }, [pathname]);
}

/**
 * Flecha «Volver» del header del celular, en las vistas anidadas (`conFlechaVolver`): la ficha, una
 * marca, Mi cuenta, las páginas institucionales. 44 px de área táctil.
 */
export function BotonVolver({ className = "" }: { className?: string }) {
  const pathname = usePathname();
  const router = useRouter();
  return (
    <button
      type="button"
      aria-label="Volver"
      onClick={() => (navegoDentro ? router.back() : router.push(destinoVolver(pathname)))}
      className={`-ml-2 flex size-11 shrink-0 items-center justify-center rounded-full text-text transition-colors active:bg-elevated focus-visible:outline-2 focus-visible:outline-ring ${className}`}
    >
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M19 12H5M11 6l-6 6 6 6" />
      </svg>
    </button>
  );
}
