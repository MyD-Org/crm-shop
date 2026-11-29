"use client";

import { useCallback, useEffect, useId, useRef, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import { NINGUNA, registroNavegacion, type Pendiente } from "@/lib/navegacion-pendiente";

type OpcionesPush = { scroll?: boolean };

/**
 * Navegar con `router.push` dentro de una transición que se anota en el registro de la tienda
 * (`navegacion-pendiente.ts`) mientras está pendiente: la barra de progreso de arriba se prende y,
 * si el destino es una grilla, el catálogo muestra su esqueleto.
 *
 * - `navegar(href)`: el caso común.
 * - `transicion(href, fn)`: para quien necesita hacer algo más dentro de la misma transición
 *   (marcar un filtro con `useOptimistic`, por ejemplo); `fn` es la que llama a `router.push`.
 */
export function useNavegarConCarga() {
  const router = useRouter();
  const [pendiente, startTransition] = useTransition();
  const id = useId();
  const destino = useRef<string | null>(null);

  useEffect(() => {
    if (pendiente && destino.current) registroNavegacion.iniciar(id, destino.current);
    else registroNavegacion.terminar(id);
  }, [pendiente, id]);
  // Si el componente se va con la navegación en curso (salir del catálogo), la barra no queda prendida.
  useEffect(() => () => registroNavegacion.terminar(id), [id]);

  const transicion = useCallback((href: string, fn: () => void) => {
    destino.current = href;
    startTransition(fn);
  }, []);

  const navegar = useCallback(
    (href: string, opciones?: OpcionesPush) => transicion(href, () => router.push(href, opciones)),
    [router, transicion],
  );

  return { navegar, transicion, pendiente };
}

/** Lo que está navegando en toda la tienda ahora. */
export function usePendienteGlobal(): Pendiente {
  return useSyncExternalStore(registroNavegacion.suscribir, registroNavegacion.leer, () => NINGUNA);
}
