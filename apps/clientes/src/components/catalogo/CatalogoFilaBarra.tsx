"use client";

import { Select } from "@myd-org/ui";
import type { EstadoCatalogo } from "@/lib/catalogo-url";
import { contarFiltrosActivos, esOrden, ordenesPara, textoProductos } from "@/lib/catalogo-vista";
import { BotonFiltros } from "./CatalogoFiltrosSheet";

/**
 * Segunda fila de la barra que vuelve al subir (header 1A, debajo de `lg`), sólo en el catálogo:
 * "Filtros (n)" abre la MISMA hoja que el botón del encabezado (el estado `abierto` lo tiene
 * `CatalogoClient`), el orden se elige acá con una sola navegación y a la derecha va el total.
 * `CatalogoClient` la manda con un portal al hueco de la barra (lib/hueco-barra.ts).
 */
export function CatalogoFilaBarra({
  estado,
  estadoFiltros,
  total,
  abrirFiltros,
  ir,
}: {
  /** Estado visible (optimista): el orden que se ve elegido. */
  estado: EstadoCatalogo;
  /** El mismo estado que recibe la hoja: de él sale el contador del botón. */
  estadoFiltros: EstadoCatalogo;
  total: number;
  abrirFiltros: () => void;
  ir: (cambios: Partial<EstadoCatalogo>) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <div className="shrink-0">
        <BotonFiltros activos={contarFiltrosActivos(estadoFiltros)} onClick={abrirFiltros} />
      </div>
      <div className="min-w-0 flex-1">
        <Select
          options={ordenesPara(estado)}
          value={estado.orden}
          onValueChange={(v) => {
            if (esOrden(v)) ir({ orden: v });
          }}
          aria-label="Ordenar productos"
        />
      </div>
      <p className="shrink-0 text-sm tabular-nums text-muted">{textoProductos(total)}</p>
    </div>
  );
}
