"use client";

import type { Ref } from "react";
import { Button, Progress } from "@myd-org/ui";
import { esClicSimple } from "@/lib/navegacion-pendiente";
import { TEXTOS_INFINITO, textoMostrando } from "@/lib/catalogo-infinito";
import { useRegistro } from "@/components/MarcaProvider";

/**
 * Final de la grilla con scroll infinito (sólo debajo de `lg`; desktop tiene la paginación):
 * «Mostrando 48 de 8.016» con su barra, y el enlace REAL a la página siguiente. Sin JS (y para
 * los buscadores) el enlace lleva a `?pagina=N+1`; con JS es el centinela que mira el observador y
 * un clic común trae la tanda acá mismo en vez de navegar. Si la tanda falla: mensaje y «Reintentar».
 */
export function CatalogoMasProductos({
  mostrados,
  total,
  hrefSiguiente,
  cargando,
  error,
  pedir,
  centinela,
}: {
  mostrados: number;
  total: number;
  /** `null` = no hay más páginas. */
  hrefSiguiente: string | null;
  cargando: boolean;
  error: boolean;
  pedir: () => void;
  centinela: Ref<HTMLDivElement>;
}) {
  const r = useRegistro();
  return (
    <div className="flex flex-col items-center gap-3 lg:hidden">
      <p role="status" className="text-sm font-bold text-muted">
        {textoMostrando(mostrados, total, cargando)}
      </p>
      <Progress value={mostrados} max={total} size="sm" className="w-40" aria-hidden />
      {error ? (
        <div role="alert" className="flex flex-col items-center gap-3 text-center">
          <p className="text-sm text-text">
            {/* La de usted es la de `lib/catalogo-infinito.ts`. */}
            {r(TEXTOS_INFINITO.error, "No se pudieron cargar más productos. Revisá tu conexión y probá de nuevo.")}
          </p>
          <Button variant="secondary" onClick={pedir}>
            {TEXTOS_INFINITO.reintentar}
          </Button>
        </div>
      ) : hrefSiguiente ? (
        <div
          ref={centinela}
          onClickCapture={(e) => {
            if (!esClicSimple(e)) return;
            e.preventDefault();
            pedir();
          }}
        >
          <Button variant="secondary" href={hrefSiguiente}>
            {TEXTOS_INFINITO.verMas}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
