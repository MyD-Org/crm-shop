"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** Cuánto dura el «Agregado» del botón después de agregar (mismo tiempo que la ficha). */
const MS_AGREGADO = 2200;

/**
 * Confirmación breve de un botón «Agregar»: corre la acción y deja `agregado` en true unos
 * instantes. El carrito del header late solo (contexto del carrito): esto es la respuesta en el
 * lugar donde se tocó.
 */
export function useAgregado(): { agregado: boolean; agregar: (accion: () => void) => void } {
  const [agregado, setAgregado] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const agregar = useCallback((accion: () => void) => {
    accion();
    setAgregado(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setAgregado(false), MS_AGREGADO);
  }, []);
  return { agregado, agregar };
}
