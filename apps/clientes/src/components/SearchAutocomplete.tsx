"use client";

import Image from "next/image";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Skeleton } from "@myd-org/ui";
import type { Product } from "@/data/products";
import { usePreciosCuenta } from "@/hooks/usePreciosCuenta";
import { aplicarEstadoPrecio } from "@/lib/precios-cuenta-estado";
import { fmtPrecio } from "@/lib/format";
import { nombreConMarca } from "@/lib/formato-nombre";
import { formatMarca } from "@/lib/formato-rubro";
import { LightbulbIcon } from "@/components/catalogo/iconos";
import {
  INTERVALO_PLACEHOLDER_MS,
  hrefBusqueda,
  placeholderBuscador,
  vistaDesplegable,
} from "@/lib/busqueda-inteligente/descubrimiento";
import { CONSULTA_MOBILE, useMediaQuery } from "@/lib/media-query";
import { EscanearIcon, EscanerCodigo, puedeEscanear } from "./EscanerCodigo";
import { GuiaBusqueda } from "./GuiaBusqueda";
import { useNavegarConCarga } from "@/lib/use-navegar-con-carga";

function SearchIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

function CruzIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  );
}

function FlechaAtrasIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M19 12H5" />
      <path d="m12 19-7-7 7-7" />
    </svg>
  );
}

/** `puedeEscanear` no cambia mientras dura la página: no hay a qué suscribirse. */
const sinSuscripcion = () => () => {};

function useDebounced<T>(value: T, delay = 150): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(id);
  }, [value, delay]);
  return debounced;
}

/**
 * Buscador del header. Con `busquedaIa` (flag `busqueda-ia`, lo resuelve el
 * hueco del header) suma el descubrimiento de la búsqueda flexible: el
 * placeholder rota entre un código, una necesidad y un uso (quieto con
 * `prefers-reduced-motion`), y al enfocar el campo vacío aparece la guía con
 * ejemplos y búsquedas frecuentes (ver GuiaBusqueda). Sin el flag, el de
 * siempre.
 *
 * El texto lo guarda quien lo usa: el header monta dos buscadores (el suyo y
 * el de la barra compacta) y los dos muestran el mismo texto. El desplegable y
 * sus sugerencias son de cada uno.
 */
export function SearchAutocomplete({
  busquedaIa = false,
  extra,
  query,
  setQuery,
}: {
  busquedaIa?: boolean;
  extra?: ReactNode;
  query: string;
  setQuery: (texto: string) => void;
}) {
  // Con carga visible: la barra de arriba corre y, si ya está en el catálogo, la grilla pasa a silueta
  // (la búsqueda tarda unos segundos; antes se cerraba el buscador y no pasaba nada a la vista).
  const { navegar } = useNavegarConCarga();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const guiaRef = useRef<HTMLDivElement>(null);
  const idGuia = useId();

  // Escanear el código de barras o el QR de la etiqueta (en el local, para ver precio y ficha).
  // El botón sale sólo si hay cámara que pedir; se decide en el cliente para no romper la hidratación.
  const conCamara = useSyncExternalStore(sinSuscripcion, puedeEscanear, () => false);
  const [escaneando, setEscaneando] = useState(false);
  const cerrarEscaner = useCallback(() => setEscaneando(false), []);

  // Placeholder que rota (sólo con el flag, con el campo vacío y sin foco, y
  // nunca con `prefers-reduced-motion`).
  const [indicePlaceholder, setIndicePlaceholder] = useState(0);
  const quieto = !busquedaIa || open || query !== "";
  useEffect(() => {
    if (quieto || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = window.setInterval(() => setIndicePlaceholder((i) => i + 1), INTERVALO_PLACEHOLDER_MS);
    return () => window.clearInterval(id);
  }, [quieto]);

  // Búsquedas frecuentes: se piden una vez, la primera vez que se abre la guía.
  const [frecuentes, setFrecuentes] = useState<string[] | null>(null);
  const pidioFrecuentes = useRef(false);

  const debouncedQuery = useDebounced(query, 250);
  // Las sugerencias recuerdan para qué texto se pidieron: el texto puede haber
  // cambiado en el otro buscador mientras este estaba cerrado, y no se muestran
  // las de otra búsqueda (se ve "Buscando…" hasta que llegan las nuevas).
  const [sugeridas, setSugeridas] = useState<{ q: string; items: Product[] }>({ q: "", items: [] });
  const qVigente = debouncedQuery.trim();
  const results = sugeridas.q === qVigente ? sugeridas.items : [];
  // Precio de la lista privada de la cuenta (si la tiene) en las sugerencias.
  const preciosCuenta = usePreciosCuenta(results.map((p) => p.id));
  const loading = sugeridas.q !== qVigente;

  // Búsqueda server-side sobre el catálogo del CRM (misma regla que /catalogo:
  // por términos, con plurales y relevancia; ver `coincideTexto` en catalog.ts).
  // Sólo con el desplegable abierto: el texto es compartido y el otro buscador
  // del header pediría lo mismo. Cerrado, se quedan las últimas sugerencias.
  useEffect(() => {
    if (!open) return;
    const q = debouncedQuery.trim();
    const controller = new AbortController();
    let cancelled = false;

    (async () => {
      if (q.length < 2) {
        setSugeridas({ q, items: [] });
        return;
      }
      try {
        const res = await fetch(
          `/api/shop/catalogo?q=${encodeURIComponent(q)}&limit=8`,
          { signal: controller.signal },
        );
        const data: Product[] = res.ok ? await res.json() : [];
        if (!cancelled) setSugeridas({ q, items: Array.isArray(data) ? data : [] });
      } catch {
        // Abortado: lo resuelve el pedido siguiente. Error de red: sin sugerencias.
        if (!cancelled) setSugeridas({ q, items: [] });
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [debouncedQuery, open]);

  useEffect(() => {
    function onMouseDown(e: MouseEvent) {
      const t = e.target as Node;
      if (!containerRef.current?.contains(t) && !overlayRef.current?.contains(t)) setOpen(false);
    }
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, []);

  const submit = (texto = query) => {
    if (!texto.trim()) return;
    setOpen(false);
    // Sólo la consulta: el catálogo aplica su default ("Solo con stock"), como el desplegable.
    navegar(hrefBusqueda(texto, busquedaIa));
  };

  const vista = vistaDesplegable({ busquedaIa, abierto: open, texto: query, textoDebounced: debouncedQuery });
  const showDropdown = vista === "resultados";
  const guiaAbierta = vista === "guia";

  useEffect(() => {
    if (!guiaAbierta || pidioFrecuentes.current) return;
    pidioFrecuentes.current = true;
    fetch("/api/shop/busquedas-frecuentes")
      .then((r) => (r.ok ? r.json() : { busquedas: [] }))
      .then((d: { busquedas?: unknown }) =>
        setFrecuentes(Array.isArray(d.busquedas) ? d.busquedas.filter((x): x is string => typeof x === "string") : []),
      )
      .catch(() => setFrecuentes([]));
  }, [guiaAbierta]);

  const elegirEjemplo = (texto: string) => {
    setQuery(texto);
    submit(texto);
  };

  // En el celular el buscador se abre a pantalla completa (como Mercado Libre o
  // Amazon): el campo del header comparte la fila con la marca y el carrito, y
  // la guía o las sugerencias quedaban angostas, flotando sobre la página. Va
  // en un portal: la barra compacta del header es `fixed` con translate y
  // backdrop-blur, y adentro de ella un `fixed` se mide contra la barra.
  const esMobile = useMediaQuery(CONSULTA_MOBILE);
  const pantallaCompleta = open && esMobile;
  const overlayRef = useRef<HTMLDivElement>(null);
  const overlayInputRef = useRef<HTMLInputElement>(null);

  // El foco pasa al campo de la pantalla completa en el mismo evento que la
  // abrió (focus es un evento discreto: React aplica el estado y corre este
  // efecto sin soltar el gesto), así iOS no cierra el teclado.
  useLayoutEffect(() => {
    if (pantallaCompleta) overlayInputRef.current?.focus({ preventScroll: true });
  }, [pantallaCompleta]);

  // Sin scroll de la página de fondo mientras está abierta.
  useEffect(() => {
    if (!pantallaCompleta) return;
    const html = document.documentElement;
    const antes = html.style.overflow;
    html.style.overflow = "hidden";
    return () => {
      html.style.overflow = antes;
    };
  }, [pantallaCompleta]);

  const cerrar = () => {
    setOpen(false);
    overlayInputRef.current?.blur();
    inputRef.current?.blur();
  };

  const dentro = (nodo: Node | null) =>
    !!nodo && (!!containerRef.current?.contains(nodo) || !!overlayRef.current?.contains(nodo));

  const campo = (ref: typeof inputRef, conExtra: boolean) => (
    // Blanco (surface) con borde y sombra suave, no el relleno elevated: el
    // campo se lee como campo, y el borde sale de la tinta del tema.
    <div className="flex w-full min-w-0 overflow-hidden rounded-lg border border-[color-mix(in_srgb,var(--color-text)_14%,transparent)] bg-surface shadow-[0_1px_2px_rgba(22,40,63,0.06)] focus-within:border-primary">
      <input
        type="text"
        // En la pantalla completa, la tecla del teclado dice "Buscar".
        enterKeyHint="search"
        value={query}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
        ref={ref}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter") submit();
          // ↓ entra a la guía; Escape la cierra.
          if (e.key === "ArrowDown" && guiaAbierta) {
            e.preventDefault();
            guiaRef.current?.querySelector("button")?.focus();
          }
          if (e.key === "Escape") cerrar();
        }}
        // Corto a propósito: al lado está la lupa, y cualquier texto más
        // largo se cortaba a mitad de palabra en el header angosto. Con la
        // búsqueda inteligente rota entre ejemplos (el que no entra se
        // desvanece con el mask).
        placeholder={placeholderBuscador(busquedaIa, indicePlaceholder)}
        name="q"
        aria-label="Buscar productos"
        // Con el flag, el campo es un combobox: abre la guía o las sugerencias.
        role={busquedaIa ? "combobox" : undefined}
        aria-expanded={busquedaIa ? guiaAbierta || showDropdown : undefined}
        aria-controls={guiaAbierta ? idGuia : undefined}
        // El mask difumina el borde derecho: si el placeholder (o lo tipeado)
        // no entra, se desvanece en vez de cortarse a mitad de palabra.
        // 16px en el celular: con menos, iOS hace zoom al enfocar.
        className="min-w-0 flex-1 bg-transparent px-4 py-2.5 text-base text-text placeholder:text-muted outline-none [mask-image:linear-gradient(to_right,black_calc(100%-16px),transparent)] lg:text-sm"
      />
      {ref === overlayInputRef && query ? (
        <button
          type="button"
          onClick={() => { setQuery(""); overlayInputRef.current?.focus(); }}
          aria-label="Borrar búsqueda"
          className="flex shrink-0 items-center px-2 text-muted transition-colors hover:text-text"
        >
          <CruzIcon />
        </button>
      ) : null}
      {conCamara ? (
        <button
          type="button"
          onClick={() => { setOpen(false); setEscaneando(true); }}
          aria-label="Escanear código"
          title="Escanear código"
          className="flex shrink-0 items-center bg-transparent pl-3 pr-3 text-muted transition-colors hover:text-text lg:pr-1"
        >
          <EscanearIcon />
        </button>
      ) : null}
      <button
        type="button"
        onClick={() => submit()}
        aria-label="Buscar"
        // En el celular no va: se busca con la tecla del teclado (enterKeyHint) y el campo gana lugar.
        className="flex shrink-0 items-center gap-2 bg-transparent px-4 text-sm font-medium text-muted transition-colors hover:text-text max-lg:hidden"
      >
        <SearchIcon />
      </button>
      {/* Acción extra dentro del campo (el botón del asistente), tras un separador. */}
      {conExtra && extra ? (
        <>
          <span aria-hidden className="my-2 w-px shrink-0 bg-border" />
          {extra}
        </>
      ) : null}
    </div>
  );

  // Guía o sugerencias. En el desplegable flotan bajo el campo; en la pantalla
  // completa ocupan el resto de la pantalla, sin caja.
  const caja = pantallaCompleta
    ? "min-h-0 flex-1 overflow-y-auto overscroll-contain"
    : "absolute left-0 right-0 top-[calc(100%+6px)] z-50 overflow-hidden rounded-lg border border-border bg-surface shadow-2";

  const panel = (
    <>
      {guiaAbierta && (
        // Mismo caso que las sugerencias (ver abajo).
        <div onMouseDown={(e) => e.preventDefault()} className={caja}>
          <GuiaBusqueda
            ref={guiaRef}
            id={idGuia}
            frecuentes={frecuentes}
            onElegir={elegirEjemplo}
            onEscape={() => (pantallaCompleta ? overlayInputRef : inputRef).current?.focus()}
          />
        </div>
      )}

      {showDropdown && (
        // En mobile (iOS) tocar un botón no le da foco: el input pierde el foco
        // con relatedTarget null, el onBlur cierra el desplegable antes del
        // click y el toque no navega. preventDefault deja el foco en el input.
        <div onMouseDown={(e) => e.preventDefault()} className={caja}>
          {results.length === 0 ? (
            <div className="px-4 py-3 text-sm text-muted">
              {loading ? (
                <p>Buscando…</p>
              ) : (
                <p>Sin resultados para &quot;{debouncedQuery}&quot;</p>
              )}
            </div>
          ) : (
            <ul>
              {results.map((original) => {
                const p = aplicarEstadoPrecio(original, preciosCuenta.get(original.id));
                // Sólo para mostrar: `p.name` no se toca.
                const marca = p.brand ? formatMarca(p.brand) : undefined;
                const { nombre: nombreParaMostrar } = nombreConMarca(p.name, marca);
                return (
                <li key={p.id}>
                  <button
                    onClick={() => { setOpen(false); navegar(`/producto/${p.id}`); }}
                    className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-elevated"
                  >
                    <span className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-elevated text-muted">
                      {p.images?.[0] ? (
                        <Image
                          src={p.images[0].url}
                          alt={p.images[0].alt ?? nombreParaMostrar}
                          fill
                          sizes="44px"
                          className="object-contain p-1"
                        />
                      ) : (
                        <LightbulbIcon className="h-5 w-5 text-muted/50" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-text">{nombreParaMostrar}</span>
                      <span className="block truncate text-xs text-muted">{marca}</span>
                    </span>
                    <span className="shrink-0 text-sm font-semibold tabular-nums text-text">
                      {p.precioCuenta === "pendiente" ? (
                        <Skeleton className="h-4 w-14" aria-label="Cargando su precio" />
                      ) : p.precioCuenta === "consulte" ? (
                        "Consulte"
                      ) : (
                        fmtPrecio(p.precioFinal ?? p.price)
                      )}
                    </span>
                  </button>
                </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </>
  );

  return (
    <div
      ref={containerRef}
      // Con teclado: si el foco sale del buscador (Tab después del último
      // ejemplo de la guía o de la última sugerencia), el desplegable se cierra.
      // A pantalla completa no: ocultar el teclado no la cierra (se cierra con
      // la flecha, Escape o al buscar). Los eventos del portal también pasan
      // por acá.
      onBlur={(e) => {
        if (pantallaCompleta) return;
        if (!dentro(e.relatedTarget as Node | null)) setOpen(false);
      }}
      className="relative flex w-full max-w-2xl"
    >
      {campo(inputRef, true)}

      {escaneando ? <EscanerCodigo busquedaIa={busquedaIa} onCerrar={cerrarEscaner} /> : null}

      {pantallaCompleta ? null : panel}

      {pantallaCompleta &&
        createPortal(
          <div
            ref={overlayRef}
            role="dialog"
            aria-modal="true"
            aria-label="Buscar productos"
            className="fixed inset-0 z-[70] flex flex-col bg-surface motion-safe:animate-aparecer"
          >
            <div className="flex items-center gap-1 border-b border-border py-2.5 pl-1 pr-3 pt-[calc(0.625rem+env(safe-area-inset-top))]">
              <button
                type="button"
                onClick={cerrar}
                aria-label="Cerrar búsqueda"
                className="flex h-11 w-11 shrink-0 items-center justify-center text-text"
              >
                <FlechaAtrasIcon />
              </button>
              {campo(overlayInputRef, false)}
            </div>
            {panel}
          </div>,
          document.body,
        )}
    </div>
  );
}
