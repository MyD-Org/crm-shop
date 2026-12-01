import { Suspense } from "react";
import { MenuInferior } from "./MenuInferior";

/**
 * Menú inferior del celular en el layout raíz (shell estático, Cache Components). Si
 * `usePathname` suspende en el prerender (rutas con parámetros: ficha, pedido, ingreso), nada
 * hasta que llega la ruta: así la ficha, que no lleva menú, nunca lo muestra un instante.
 */
export function MenuInferiorServidor() {
  return (
    <Suspense fallback={null}>
      <MenuInferior />
    </Suspense>
  );
}
