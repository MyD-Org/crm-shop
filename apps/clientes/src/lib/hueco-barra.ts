"use client";

import { useLayoutEffect, useState, useSyncExternalStore } from "react";

/**
 * Hueco de la barra que vuelve al subir (header 1A, ver HeaderUI.tsx): la barra vive en el layout,
 * pero la fila del catálogo (Filtros / Ordenar / total) la arma `CatalogoClient`, que tiene el
 * estado y la hoja de filtros. La manda con un portal a este hueco: así la barra es una sola y su
 * alto y su animación son uno.
 *
 * Por qué un contenedor propio y no el hueco directo: con Cache Components la página del catálogo
 * no se desmonta al salir, queda escondida con `<Activity>` (y su re-render escondido es diferido).
 * El portal colgado directo del hueco seguiría a la vista sobre la ficha del producto. Cada página
 * ocupa el hueco con un `<div>` suyo que se engancha y se suelta en efectos de layout —que sí
 * corren en el acto al esconderse—, y el hueco se oculta vacío (`empty:hidden`).
 */

let hueco: HTMLElement | null = null;
const ocupantes = new Set<HTMLElement>();
const oyentes = new Set<() => void>();

function avisar() {
  for (const oyente of oyentes) oyente();
}

function suscribir(oyente: () => void) {
  oyentes.add(oyente);
  return () => {
    oyentes.delete(oyente);
  };
}

/**
 * Ref del hueco (en la barra). Estable: se pasa tal cual como `ref`. El header puede montarse dos
 * veces seguidas (el shell y después el hueco del servidor): manda el último y la limpieza de uno
 * viejo no borra al nuevo.
 */
export function fijarHuecoBarra(el: HTMLElement | null) {
  if (!el) return;
  hueco = el;
  for (const o of ocupantes) el.appendChild(o);
  avisar();
  return () => {
    if (hueco !== el) return;
    hueco = null;
    avisar();
  };
}

/**
 * Contenedor para `createPortal` hacia la barra, o `null` si todavía no hay barra (en el servidor,
 * al hidratar o antes de que llegue el header). Se engancha mientras el componente está a la vista.
 */
export function useContenedorBarra(): HTMLElement | null {
  const [contenedor] = useState<HTMLElement | null>(() =>
    typeof document === "undefined" ? null : document.createElement("div"),
  );
  const hayHueco = useSyncExternalStore(
    suscribir,
    () => hueco !== null,
    () => false,
  );
  useLayoutEffect(() => {
    if (!contenedor) return;
    ocupantes.add(contenedor);
    hueco?.appendChild(contenedor);
    return () => {
      ocupantes.delete(contenedor);
      contenedor.remove();
    };
  }, [contenedor]);
  return hayHueco ? contenedor : null;
}
