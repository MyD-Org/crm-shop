"use client";

import { usePendienteGlobal } from "@/lib/use-navegar-con-carga";

/**
 * Barra fina e indeterminada arriba de todo mientras la tienda navega (página, búsqueda, filtros,
 * orden). Queda por encima del header compacto. Lee el registro de `navegacion-pendiente.ts`.
 *
 * Entra con una demora corta (`animate-progreso-entrada`, por CSS): una navegación casi instantánea
 * no llega a mostrarla y no parpadea.
 */
export function BarraProgresoNavegacion() {
  const { activo } = usePendienteGlobal();
  if (!activo) return null;
  return (
    <div
      role="progressbar"
      aria-label="Cargando"
      className="pointer-events-none fixed inset-x-0 top-0 z-[90] h-0.5 overflow-hidden bg-primary/15 opacity-0 animate-progreso-entrada"
    >
      <div className="h-full w-1/3 bg-primary motion-safe:animate-progreso-indeterminado" />
    </div>
  );
}
