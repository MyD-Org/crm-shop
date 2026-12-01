"use client";

import { useEffect, useSyncExternalStore } from "react";

/**
 * «Volver arriba» del celular. Lo pide una página (el catálogo con scroll infinito, desde la segunda
 * tanda) y lo pinta el menú inferior, pegado justo encima de él (navegacion/MenuInferior.tsx): así
 * su lugar no depende de cuentas de CSS con el alto del menú y la safe-area, que en algunos
 * navegadores lo dejaban en el medio de la pantalla.
 */
let pedidos = 0;
const oyentes = new Set<() => void>();
const avisar = () => oyentes.forEach((f) => f());

/** Mientras el componente que lo llama está montado, el menú muestra «Volver arriba». */
export function usePedirVolverArriba() {
  useEffect(() => {
    pedidos += 1;
    avisar();
    return () => {
      pedidos -= 1;
      avisar();
    };
  }, []);
}

/** ¿Alguna página pidió «Volver arriba»? (false en el servidor y al hidratar). */
export function useVolverArribaPedido(): boolean {
  return useSyncExternalStore(
    (f) => {
      oyentes.add(f);
      return () => oyentes.delete(f);
    },
    () => pedidos > 0,
    () => false,
  );
}
