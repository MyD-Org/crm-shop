"use client";

import { useEffect, useState } from "react";
import type { Facetas } from "@/lib/catalog";

/** Espera entre el último toque y el pedido: tildar varias cosas seguidas cuenta una sola vez. */
const DEMORA_MS = 300;

type Resultado = { url: string; total?: number; facetas?: Facetas; fallo?: boolean };

/**
 * Total y facetas del borrador de la hoja de filtros, sin navegar
 * (`/api/shop/catalogo/vista-previa`). `url` nulo = no hay nada que contar (hoja cerrada o borrador
 * igual a la URL). Un toque nuevo cancela el pedido anterior: gana siempre el último. Si la vista
 * previa falla, no hay número (el botón vuelve a "Aplicar") y el panel sigue con sus facetas.
 */
export function useVistaPrevia(url: string | null): { total?: number; facetas?: Facetas; cargando: boolean } {
  const [resultado, setResultado] = useState<Resultado | null>(null);

  useEffect(() => {
    if (!url) return;
    const control = new AbortController();
    const t = setTimeout(async () => {
      try {
        const r = await fetch(url, { signal: control.signal });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const datos = (await r.json()) as { total: number; facetas: Facetas };
        setResultado({ url, total: datos.total, facetas: datos.facetas });
      } catch {
        if (!control.signal.aborted) setResultado({ url, fallo: true });
      }
    }, DEMORA_MS);
    return () => {
      clearTimeout(t);
      control.abort();
    };
  }, [url]);

  if (!url) return { cargando: false };
  // Un resultado de otra URL (un borrador anterior) no vale para éste.
  if (resultado?.url !== url) return { cargando: true };
  return { total: resultado.total, facetas: resultado.facetas, cargando: false };
}
