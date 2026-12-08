import { useLayoutEffect, useRef } from "react";

/**
 * La versión más reciente de un valor (en general, un callback de las props) para usarla cuando
 * termina algo asíncrono.
 *
 * Una función que espera (`await`) se queda con las props del render en que empezó. En el editor de
 * la home, la subida de un video tarda más que la de su portada: al terminar, el `onChange` viejo
 * armaba el ítem sin la portada que ya se había cargado y la pisaba (lo mismo con los textos que se
 * escribían mientras tanto). Llamando a `ref.current` se usa el `onChange` del último render, que ya
 * tiene todo lo demás.
 */
export function useUltimo<T>(valor: T): { readonly current: T } {
  const ref = useRef(valor);
  useLayoutEffect(() => {
    ref.current = valor;
  });
  return ref;
}
