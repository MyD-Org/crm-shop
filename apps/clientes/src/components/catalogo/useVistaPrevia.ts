"use client";

import { useEffect, useState } from "react";
import type { Facetas } from "@/lib/catalog";

/** Espera entre el último toque y el pedido: tildar varias cosas seguidas cuenta una sola vez. */
const DEMORA_MS = 300;

type Resultado = { url: string; sesion: number; total?: number; facetas?: Facetas; fallo?: boolean };

/**
 * Total y facetas del borrador de la hoja de filtros, sin navegar
 * (`/api/shop/catalogo/vista-previa`). `url` nulo = no hay nada que contar (hoja cerrada o borrador
 * igual a la URL). Un toque nuevo cancela el pedido anterior: gana siempre el último. Si la vista
 * previa falla, no hay número (el botón vuelve a "Aplicar") y el panel sigue con sus facetas.
 *
 * Mientras cuenta un toque nuevo, las facetas siguen siendo las de la última respuesta de esta
 * apertura de la hoja (`sesion`): si no, el panel volvía un instante a las de la URL y escondía las
 * características de la categoría recién elegida en cada toque.
 */
export function useVistaPrevia(
  url: string | null,
  sesion: number,
): { total?: number; facetas?: Facetas; cargando: boolean } {
  const [resultado, setResultado] = useState<Resultado | null>(null);

  useEffect(() => {
    if (!url) return;
    const control = new AbortController();
    const t = setTimeout(async () => {
      try {
        const r = await fetch(url, { signal: control.signal });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const datos = (await r.json()) as { total: number; facetas: Facetas };
        setResultado({ url, sesion, total: datos.total, facetas: datos.facetas });
      } catch {
        if (!control.signal.aborted) setResultado({ url, sesion, fallo: true });
      }
    }, DEMORA_MS);
    return () => {
      clearTimeout(t);
      control.abort();
    };
  }, [url, sesion]);

  const deEstaSesion = resultado?.sesion === sesion ? resultado : null;
  // Sin nada que contar (borrador igual a la URL), valen las facetas de la URL.
  if (!url) return { cargando: false };
  // El número de otra URL (un borrador anterior) no vale para éste; sus facetas, mientras tanto, sí.
  if (deEstaSesion?.url !== url) return { cargando: true, facetas: deEstaSesion?.facetas };
  return { total: deEstaSesion.total, facetas: deEstaSesion.facetas, cargando: false };
}
