"use client";

import { usePedirVolverArriba } from "@/lib/volver-arriba";

/**
 * Pide «Volver arriba» mientras está montado (catálogo con scroll infinito, debajo de `lg`, desde
 * la segunda tanda). El botón lo pinta el menú inferior, pegado encima de él (lib/volver-arriba.ts).
 */
export function VolverArriba() {
  usePedirVolverArriba();
  return null;
}
