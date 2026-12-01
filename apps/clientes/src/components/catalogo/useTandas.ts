"use client";

import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Product } from "@/data/products";
import type { EstadoCatalogo } from "@/lib/catalogo-url";
import {
  acumular,
  aplicarTanda,
  claveTandas,
  debePedir,
  hayMas,
  hrefTanda,
  urlConHasta,
  type RespuestaTanda,
  type Tandas,
} from "@/lib/catalogo-infinito";

type Fase = Tandas<Product> & { cargando: boolean; error: boolean };

/** Anticipo del observador: la tanda se pide antes de que el final llegue a la pantalla. */
const ANTICIPO = "0px 0px 800px 0px";

/**
 * Scroll infinito del catálogo en el celular (ver `catalogo-infinito.ts`): acumula las tandas
 * siguientes sobre lo que renderizó el servidor y deja la URL con `?hasta=N`.
 *
 * - Un solo pedido en vuelo. Se aborta al cambiar el estado (filtros, orden, búsqueda: otra clave)
 *   y cuando `<Activity>` esconde la ruta (salir a una ficha); al volver, el observador vuelve a
 *   armarse y, si el final sigue a la vista, pide de nuevo.
 * - Un error deja de observar hasta «Reintentar»: nunca un loop de pedidos.
 * - No es una navegación: ni la silueta de la grilla ni la barra de progreso se enteran.
 */
export function useTandas({
  estado,
  productos,
  hastaServidor,
  paginas,
  activo,
  pausado,
}: {
  /** Estado que renderizó el servidor (no el optimista). */
  estado: EstadoCatalogo;
  /** Lo que renderizó el servidor: páginas `estado.pagina..hastaServidor`. */
  productos: Product[];
  hastaServidor: number;
  paginas: number;
  /** Debajo de `lg`; en desktop no observa ni pide (sigue la paginación). */
  activo: boolean;
  /**
   * Hay una navegación del catálogo en curso (filtros, orden, búsqueda, refresco): el pedido en vuelo
   * se aborta en el acto —no espera a que lleguen las props nuevas— y no se pide otro.
   */
  pausado: boolean;
}) {
  const { bfcacheId } = useRouter();
  const clave = claveTandas(estado, hastaServidor, bfcacheId);
  const [guardado, setGuardado] = useState<Fase | null>(null);
  // Las tandas de otra clave (otros filtros, otra entrada a la ruta) se descartan acá, al renderizar:
  // ni un cuadro con la grilla vieja debajo de la nueva.
  const fase: Fase =
    guardado?.clave === clave
      ? guardado
      : { clave, extras: [], hasta: hastaServidor, fin: false, cargando: false, error: false };
  const faseRef = useRef(fase);
  useEffect(() => {
    faseRef.current = fase;
  });

  const enVuelo = useRef<AbortController | null>(null);
  // Al empezar una navegación, al cambiar de clave o al esconderse la ruta, el pedido en curso se
  // aborta (el `catch` de `pedir` saca la fase de "cargando": si no, al volver quedaría así).
  useEffect(() => {
    if (!pausado) return;
    enVuelo.current?.abort();
    enVuelo.current = null;
  }, [pausado]);
  useEffect(
    () => () => {
      enVuelo.current?.abort();
      enVuelo.current = null;
    },
    [clave],
  );

  const pedir = () => {
    const actual = faseRef.current;
    if (pausado || enVuelo.current || !hayMas(actual.hasta, paginas, actual.fin)) return;
    const pedida = actual.hasta + 1;
    const ctl = new AbortController();
    enVuelo.current = ctl;
    const ruta = window.location.pathname;
    setGuardado({ ...actual, cargando: true, error: false });
    fetch(hrefTanda(estado, pedida), { signal: ctl.signal, cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.json()) as RespuestaTanda<Product>;
      })
      .then((r) => {
        // Abortado (otra clave, ruta escondida) o reemplazado: no se toca nada.
        if (enVuelo.current !== ctl) return;
        enVuelo.current = null;
        const base = faseRef.current.clave === actual.clave ? faseRef.current : actual;
        const siguiente = aplicarTanda(base, productos, pedida, r);
        setGuardado({ ...siguiente, cargando: false, error: false });
        if (window.location.pathname === ruta) anotarHasta(siguiente.hasta > estado.pagina ? siguiente.hasta : null);
      })
      .catch(() => {
        if (ctl.signal.aborted) {
          setGuardado((g) => (g?.clave === actual.clave && g.cargando ? { ...g, cargando: false } : g));
          return;
        }
        if (enVuelo.current !== ctl) return;
        enVuelo.current = null;
        setGuardado({ ...faseRef.current, cargando: false, error: true });
      });
  };

  // El final de la grilla (el enlace real a la página siguiente). Se vuelve a observar después de
  // cada tanda: si el final sigue a la vista (pantalla alta, tanda corta), el observador avisa de
  // nuevo al conectarse; mientras está en vuelo o con error, no pide. Es un ref por callback: el
  // final se desmonta mientras se navega (silueta) y, al volver, se observa el elemento nuevo.
  const [centinela, setCentinela] = useState<HTMLDivElement | null>(null);
  const alVerElFinal = useEffectEvent(() => {
    const f = faseRef.current;
    if (debePedir({ activo: activo && !pausado, visible: true, enVuelo: !!enVuelo.current, error: f.error, hasta: f.hasta, paginas, fin: f.fin })) pedir();
  });
  const observar = activo && !pausado && !fase.error && hayMas(fase.hasta, paginas, fase.fin);
  useEffect(() => {
    const el = centinela;
    if (!observar || !el) return;
    const io = new IntersectionObserver((entradas) => {
      if (entradas.some((e) => e.isIntersecting)) alVerElFinal();
    }, { rootMargin: ANTICIPO });
    io.observe(el);
    return () => io.disconnect();
  }, [observar, fase.hasta, clave, centinela]);

  // Misma referencia mientras no llegue nada: los memos de precios y cuotas del catálogo dependen de ella.
  const extras = fase.extras;
  const todos = useMemo(() => (extras.length ? acumular(productos, extras) : productos), [productos, extras]);

  return {
    /** Lo del servidor más las tandas, sin repetidos. */
    productos: todos,
    hasta: fase.hasta,
    hayMas: hayMas(fase.hasta, paginas, fase.fin),
    cargando: fase.cargando,
    error: fase.error,
    pedir,
    /** Ref (por callback) del final de la grilla que mira el observador. */
    centinela: setCentinela,
  };
}

/**
 * Deja `?hasta=N` en la entrada actual del historial, para que una recarga renderice lo ya cargado.
 *
 * Se pasa el `history.state` de Next tal cual (lleva `__NA`): así el `replaceState` parcheado por el
 * router NO despacha `ACTION_RESTORE`. Ese despacho descarta una navegación pendiente
 * (`dispatchAction` en `app-router-instance.js`): si la tanda llegaba justo cuando se tocaba un
 * producto, el toque se perdía. Sin despacho, `useSearchParams` no ve `hasta` (no lo necesita nadie)
 * y el router no se re-renderiza; la entrada del historial conserva el árbol de Next, así que atrás y
 * adelante siguen restaurando la ruta. Si Next vuelve a escribir la URL (un `router.refresh()`),
 * `hasta` se pierde hasta la próxima tanda: una recarga empezaría de nuevo desde `pagina`.
 *
 * Sin el estado de Next en la entrada (una entrada que no armó el router), no se escribe: el
 * `replaceState` despacharía igual. Sólo se pierde la posición al recargar.
 */
function anotarHasta(hasta: number | null) {
  try {
    const estadoNext: unknown = window.history.state;
    if (!estadoNext || typeof estadoNext !== "object" || !("__NA" in estadoNext)) return;
    const url = urlConHasta(window.location.pathname, window.location.search, hasta);
    if (url !== `${window.location.pathname}${window.location.search}`) {
      window.history.replaceState(estadoNext, "", url);
    }
  } catch {
    // Sin historial (navegador raro, iframe sandbox): sólo se pierde la posición al recargar.
  }
}
