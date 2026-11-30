"use client";

import { Button } from "@myd-org/ui";
import { TEXTOS_INFINITO } from "@/lib/catalogo-infinito";

/**
 * «Volver arriba» del catálogo con scroll infinito (sólo debajo de `lg`, desde la segunda tanda).
 * Fijo abajo a la derecha, por encima del menú inferior: el alto lo pone `globals.css`
 * (`[data-volver-arriba]`, con `--alto-menu-inferior`, la safe-area y la barra minimizada del chat).
 */
export function VolverArriba() {
  return (
    <Button
      data-volver-arriba=""
      variant="primary"
      shape="round"
      className="fixed right-4 z-30 gap-1.5 shadow-2 lg:hidden"
      onClick={() => {
        const reducir = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        window.scrollTo({ top: 0, behavior: reducir ? "auto" : "smooth" });
      }}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M12 19V5M6 11l6-6 6 6" />
      </svg>
      {TEXTOS_INFINITO.volverArriba}
    </Button>
  );
}
