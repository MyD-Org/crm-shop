"use client";

import type { EstadoCatalogo } from "@/lib/catalogo-url";
import { contarFiltrosActivos, textoProductos } from "@/lib/catalogo-vista";
import { BotonFiltros } from "./CatalogoFiltrosSheet";
import { BotonOrdenar } from "./BotonOrdenar";

/**
 * Segunda fila de la barra que vuelve al subir (debajo de `lg`), sólo en el catálogo: Filtros y
 * Ordenar (las mismas pastillas que arriba de la grilla) y el total a la derecha. "Filtros (n)"
 * abre la MISMA hoja que el botón de arriba (el estado `abierto` lo tiene `CatalogoClient`).
 *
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
      <BotonOrdenar estado={estado} ir={ir} />
      <p className="ml-auto shrink-0 pl-1 text-xs tabular-nums text-muted">{textoProductos(total)}</p>
    </div>
  );
}
