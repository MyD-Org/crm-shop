"use client";

import { useMemo } from "react";
import { useMarca } from "@/components/MarcaProvider";
import { textosDe } from "@/lib/registro";
import { textosUbicacion, type TextosUbicacion } from "@/lib/ubicacion";

/**
 * Textos del selector "Enviar a" con el trato de la marca. Memoizados por registro: los usan
 * callbacks y efectos, y `useRegistro()` devuelve una función nueva en cada render.
 */
export function useTextosUbicacion(): TextosUbicacion {
  const { registro } = useMarca();
  return useMemo(() => textosUbicacion(textosDe(registro)), [registro]);
}
