"use client";

import Image from "next/image";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Skeleton } from "@myd-org/ui";
import type { Product } from "@/data/products";
import { usePreciosCuenta } from "@/hooks/usePreciosCuenta";
import { aplicarEstadoPrecio, precioDeSugerencia } from "@/lib/precios-cuenta-estado";
import { fmtPrecio } from "@/lib/format";
import { nombreConMarca } from "@/lib/formato-nombre";
import { formatMarca, formatRubro } from "@/lib/formato-rubro";
import { LightbulbIcon } from "@/components/catalogo/iconos";
import {
  INTERVALO_PLACEHOLDER_MS,
  hrefBusqueda,
  placeholderBuscador,
  vistaDesplegable,
} from "@/lib/busqueda-inteligente/descubrimiento";
import { TEXTOS_SUGERENCIAS } from "@/lib/busqueda-inteligente/textos";
import {
  PRODUCTOS_EN_DESPLEGABLE,
  categoriaSugerida,
  moverActiva,
  opcionesBuscador,
  type NombresCategoria,
  type OpcionBuscador,
  type PorNombre,
} from "@/lib/buscador-sugerencias";
import { CONSULTA_MOBILE, useMediaQuery } from "@/lib/media-query";
import { EscanearIcon, EscanerCodigo, puedeEscanear } from "./EscanerCodigo";
import { GuiaBusqueda } from "./GuiaBusqueda";
import { useNavegarConCarga } from "@/lib/use-navegar-con-carga";
import { useRegistro } from "@/components/MarcaProvider";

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

function GrillaIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <rect x="4" y="4" width="7" height="7" rx="1.5" />
      <rect x="13" y="4" width="7" height="7" rx="1.5" />
      <rect x="4" y="13" width="7" height="7" rx="1.5" />
      <rect x="13" y="13" width="7" height="7" rx="1.5" />
    </svg>
  );
}

function EtiquetaIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M3.5 12.6V5a1.5 1.5 0 0 1 1.5-1.5h7.6l8 8a1.5 1.5 0 0 1 0 2.1l-7.1 7.1a1.5 1.5 0 0 1-2.1 0z" />
      <circle cx="8" cy="8" r="1.3" />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="m9 6 6 6-6 6" />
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
 * Con texto escrito, el desplegable (combobox + listbox) muestra arriba hasta
 * 4 sugerencias que completan lo escrito (búsquedas frecuentes, con el flag, y
 * la categoría que más aparece entre los productos encontrados), la fila «Ver
 * todos los resultados» (el mismo destino que Enter) y 3 productos. Las
 * flechas recorren esas opciones con el foco quieto en el campo
 * (`aria-activedescendant`); Enter abre la activa o, sin activa, busca lo
 * escrito. El armado vive en lib/buscador-sugerencias.ts.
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
  aplicada = "",
  hrefSinBusqueda = null,
}: {
  busquedaIa?: boolean;
  extra?: ReactNode;
  query: string;
  setQuery: (texto: string) => void;
  /** Búsqueda que filtra la página (la de la URL): el campo vuelve a ella al cerrarse sin buscar. */
  aplicada?: string;
  /** Catálogo sin la búsqueda aplicada (la × del campo); `null` sin búsqueda aplicada. */
  hrefSinBusqueda?: string | null;
}) {
  const r = useRegistro();
  // Con carga visible: la barra de arriba corre y, si ya está en el catálogo, la grilla pasa a silueta
  // (la búsqueda tarda unos segundos; antes se cerraba el buscador y no pasaba nada a la vista).
  const { navegar } = useNavegarConCarga();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const guiaRef = useRef<HTMLDivElement>(null);
  const idGuia = useId();
  const idLista = useId();
  // Opción del desplegable marcada con las flechas (por id: si llegan otras
  // opciones, una que ya no está cuenta como ninguna). `null` = el campo.
  const [activa, setActiva] = useState<string | null>(null);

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
  // Se piden 8 (mejor muestra para la categoría sugerida) y se muestran 3.
  const mostrados = results.slice(0, PRODUCTOS_EN_DESPLEGABLE);
  // Precio de la lista privada de la cuenta (si la tiene) en los productos mostrados.
  const preciosCuenta = usePreciosCuenta(mostrados.map((p) => p.id));
  const loading = sugeridas.q !== qVigente;
  // Búsquedas que completan lo escrito, categorías y marcas por nombre (`/api/shop/sugerencias`),
  // también atadas al texto para el que se pidieron.
  const [porTexto, setPorTexto] = useState<{ q: string; completas: string[]; porNombre: PorNombre }>({
    q: "",
    completas: [],
    porNombre: { categorias: [], marcas: [] },
  });
  const porTextoVigente = porTexto.q === qVigente ? porTexto : null;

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
      // Las sugerencias por texto van en paralelo y no frenan a los productos.
      fetch(`/api/shop/sugerencias?q=${encodeURIComponent(q)}`, { signal: controller.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { busquedas?: unknown; categorias?: unknown; marcas?: unknown } | null) => {
          if (cancelled) return;
          const lista = (x: unknown) => (Array.isArray(x) ? x.filter((v): v is string => typeof v === "string") : []);
          setPorTexto({ q, completas: lista(d?.busquedas), porNombre: { categorias: lista(d?.categorias), marcas: lista(d?.marcas) } });
        })
        .catch(() => {});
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

  // Cerrar SIN buscar (flecha, Escape, tocar afuera, perder el foco): lo escrito y no enviado se
  // descarta y el campo vuelve a la búsqueda que filtra la página. Si no, quedaba el campo vacío (o con
  // otro texto) y la búsqueda vieja aplicada, sin forma de saber qué filtraba. Sólo si ESTE buscador
  // estaba abierto: el header monta dos y comparten el texto.
  const abiertoRef = useRef(open);
  const aplicadaRef = useRef(aplicada);
  useEffect(() => {
    abiertoRef.current = open;
    aplicadaRef.current = aplicada;
  }, [open, aplicada]);
  const cerrarSinBuscar = useCallback(() => {
    if (!abiertoRef.current) return;
    abiertoRef.current = false;
    setOpen(false);
    setActiva(null);
    setQuery(aplicadaRef.current);
  }, [setQuery]);

  useEffect(() => {
    function onMouseDown(e: MouseEvent) {
      const t = e.target as Node;
      if (!containerRef.current?.contains(t) && !overlayRef.current?.contains(t)) cerrarSinBuscar();
    }
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [cerrarSinBuscar]);

  const submit = (texto = query) => {
    if (!texto.trim()) return;
    setOpen(false);
    setActiva(null);
    // Sólo la consulta: el catálogo aplica su default ("Solo con stock"), como el desplegable.
    navegar(hrefBusqueda(texto, busquedaIa));
  };

  const vista = vistaDesplegable({ busquedaIa, abierto: open, texto: query, textoDebounced: debouncedQuery });
  const showDropdown = vista === "resultados";
  const guiaAbierta = vista === "guia";

  // Con el flag, también al escribir directo (sin pasar por la guía): las
  // frecuentes son las sugerencias que completan lo escrito. Sin el flag la ruta da 404.
  useEffect(() => {
    if (!busquedaIa || !(guiaAbierta || showDropdown) || pidioFrecuentes.current) return;
    pidioFrecuentes.current = true;
    fetch("/api/shop/busquedas-frecuentes")
      .then((r) => (r.ok ? r.json() : { busquedas: [] }))
      .then((d: { busquedas?: unknown }) =>
        setFrecuentes(Array.isArray(d.busquedas) ? d.busquedas.filter((x): x is string => typeof x === "string") : []),
      )
      .catch(() => setFrecuentes([]));
  }, [busquedaIa, guiaAbierta, showDropdown]);

  // Nombres de las categorías propias (lo que filtra `?categoria=`), una vez,
  // al mostrar sugerencias por primera vez. Sin ellos no se sugiere categoría.
  const [nombresCategoria, setNombresCategoria] = useState<NombresCategoria>(null);
  const pidioNombres = useRef(false);
  useEffect(() => {
    if (!showDropdown || pidioNombres.current) return;
    pidioNombres.current = true;
    fetch("/api/shop/categorias-propias")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { nombres?: unknown } | null) => {
        const n = d?.nombres;
        if (n && typeof n === "object" && !Array.isArray(n)) setNombresCategoria(n as Record<string, string>);
      })
      .catch(() => {});
  }, [showDropdown]);

  const vigentes = sugeridas.q === qVigente;
  const opciones = showDropdown
    ? opcionesBuscador({
        texto: query,
        textoProductos: vigentes ? qVigente : "",
        completas: porTextoVigente?.completas ?? null,
        categoria: vigentes ? categoriaSugerida(results, nombresCategoria) : undefined,
        porNombre: porTextoVigente?.porNombre ?? null,
        productos: mostrados,
        busquedaIa,
        conVerTodos: loading || results.length > 0,
      })
    : [];
  const indiceActiva = activa == null ? -1 : opciones.findIndex((o) => o.id === activa);
  const idOpcion = (i: number) => `${idLista}-${i}`;

  // Con las flechas, la opción marcada queda a la vista (la pantalla completa scrollea).
  useEffect(() => {
    if (indiceActiva < 0) return;
    document.getElementById(`${idLista}-${indiceActiva}`)?.scrollIntoView({ block: "nearest" });
  }, [idLista, indiceActiva]);

  const activar = (o: OpcionBuscador) => {
    if (o.tipo === "todos") {
      submit();
      return;
    }
    // Una sugerencia pasa a ser lo buscado (el campo la muestra mientras carga).
    if (o.tipo === "sugerencia") setQuery(o.texto);
    setOpen(false);
    setActiva(null);
    navegar(o.href);
  };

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
    cerrarSinBuscar();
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
        onChange={(e) => { setQuery(e.target.value); setOpen(true); setActiva(null); }}
        ref={ref}
        onFocus={() => { setOpen(true); setActiva(null); }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            // Con una opción marcada, Enter la abre; si no, busca lo escrito.
            const o = indiceActiva >= 0 ? opciones[indiceActiva] : undefined;
            if (o) activar(o);
            else submit();
            return;
          }
          // ↓ entra a la guía (sus botones toman el foco); Escape la cierra.
          if (e.key === "ArrowDown" && guiaAbierta) {
            e.preventDefault();
            guiaRef.current?.querySelector("button")?.focus();
            return;
          }
          // Con texto, ↑/↓ recorren sugerencias, «Ver todos» y productos sin sacar el foco del campo.
          if ((e.key === "ArrowDown" || e.key === "ArrowUp") && showDropdown && opciones.length) {
            e.preventDefault();
            setActiva(moverActiva(opciones, indiceActiva >= 0 ? activa : null, e.key));
            return;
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
        // Combobox: abre la guía (con el flag) o las sugerencias.
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={guiaAbierta || showDropdown}
        aria-controls={guiaAbierta ? idGuia : showDropdown && opciones.length > 0 ? idLista : undefined}
        aria-activedescendant={showDropdown && indiceActiva >= 0 ? idOpcion(indiceActiva) : undefined}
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
      {ref === inputRef && hrefSinBusqueda && aplicada && query === aplicada && !open ? (
        // La búsqueda que se ve es la que filtra la página: la × la quita (con el resto de los filtros).
        <button
          type="button"
          onClick={() => {
            setQuery("");
            navegar(hrefSinBusqueda);
          }}
          aria-label={`Quitar la búsqueda «${aplicada}»`}
          className="flex shrink-0 items-center px-2 text-muted transition-colors hover:text-text"
        >
          <span className="flex size-6 items-center justify-center rounded-full bg-elevated">
            <CruzIcon />
          </span>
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
    : // Desde lg el campo puede ser angosto (barra compacta, pantallas de 1024): el desplegable mide al
      // menos 26rem para que los nombres de producto y «Ver todos» no se corten. Alineado a la derecha
      // del campo: en la barra compacta el buscador va pegado a las acciones y no se sale de pantalla.
      "absolute right-0 top-[calc(100%+6px)] z-50 w-full min-w-[26rem] overflow-hidden rounded-lg border border-border bg-surface shadow-2";

  // Una fila del desplegable. Las opciones no son botones (el foco queda en el
  // campo): se tocan con click y se recorren con las flechas desde el campo.
  const productosPorId = new Map(mostrados.map((p) => [p.id, p]));
  const renderOpcion = (o: OpcionBuscador, i: number) => {
    const marcada = i === indiceActiva;
    const comun = {
      id: idOpcion(i),
      role: "option" as const,
      "aria-selected": marcada,
      onClick: () => activar(o),
    };
    // Filas de texto: ícono a la izquierda, una o dos líneas (la segunda, tenue: dónde lleva).
    // Nada se corta en el medio de lo importante: el texto ocupa el ancho y sólo se trunca al final.
    const fila = (icono: ReactNode, principal: ReactNode, secundaria?: ReactNode, derecha?: ReactNode) => (
      <div
        key={o.id}
        {...comun}
        className={`flex min-h-12 cursor-pointer items-center gap-3 px-4 py-2 text-text transition-colors hover:bg-elevated lg:min-h-10 ${marcada ? "bg-elevated" : ""}`}
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-elevated text-muted">{icono}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] leading-5 lg:text-sm">{principal}</span>
          {secundaria ? <span className="block truncate text-xs leading-4 text-muted">{secundaria}</span> : null}
        </span>
        {derecha}
      </div>
    );
    if (o.tipo === "todos") {
      return fila(
        <SearchIcon />,
        <span className="font-semibold">{o.texto}</span>,
        undefined,
        <span className="flex shrink-0 items-center gap-0.5 text-xs font-medium text-primary">
          {TEXTOS_SUGERENCIAS.verTodos}
          <ChevronIcon />
        </span>,
      );
    }
    if (o.tipo === "sugerencia") {
      return fila(
        <SearchIcon />,
        <>
          {o.escrito}
          <span className="font-semibold">{o.agregado}</span>
        </>,
      );
    }
    if (o.tipo === "categoria") {
      return fila(<GrillaIcon />, o.texto, TEXTOS_SUGERENCIAS.enCategoria(formatRubro(o.categoria)));
    }
    if (o.tipo === "filtro") {
      return o.clase === "categoria"
        ? fila(<GrillaIcon />, formatRubro(o.nombre), TEXTOS_SUGERENCIAS.etiquetaCategoria)
        : fila(<EtiquetaIcon />, formatMarca(o.nombre), TEXTOS_SUGERENCIAS.etiquetaMarca);
    }
    const original = productosPorId.get(o.productoId);
    if (!original) return null;
    const p = aplicarEstadoPrecio(original, preciosCuenta.get(original.id));
    const precio = precioDeSugerencia(p);
    // Sólo para mostrar: `p.name` no se toca.
    const marca = p.brand ? formatMarca(p.brand) : undefined;
    const { nombre: nombreParaMostrar } = nombreConMarca(p.name, marca);
    return (
      <div
        key={o.id}
        {...comun}
        className={`flex cursor-pointer items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-elevated ${marcada ? "bg-elevated" : ""}`}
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
          {precio.tipo === "sin_stock" ? (
            // Fuera de la cuenta de precios de esta tienda (E5): agotado y sin precio.
            <span className="font-medium text-muted">Sin stock</span>
          ) : precio.tipo === "pendiente" ? (
            <Skeleton className="h-4 w-14" aria-label="Cargando el precio" />
          ) : precio.tipo === "consulte" ? (
            r("Consulte", "Consultá")
          ) : (
            fmtPrecio(precio.valor)
          )}
        </span>
      </div>
    );
  };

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
        // En mobile (iOS) tocar una opción no le da foco: el input pierde el foco
        // con relatedTarget null, el onBlur cierra el desplegable antes del
        // click y el toque no navega. preventDefault deja el foco en el input.
        <div onMouseDown={(e) => e.preventDefault()} className={caja}>
          {opciones.length > 0 && (
            <div id={idLista} role="listbox" aria-label={TEXTOS_SUGERENCIAS.lista} className="py-1.5">
              {opciones.map((o, i) => o.tipo === "producto" ? null : renderOpcion(o, i))}
              {mostrados.length > 0 && (
                <div role="group" aria-labelledby={`${idLista}-productos`}>
                  <div
                    id={`${idLista}-productos`}
                    role="presentation"
                    className="mt-1 border-t border-border px-4 pt-3 pb-1 text-xs font-semibold text-muted"
                  >
                    {TEXTOS_SUGERENCIAS.productos}
                  </div>
                  {opciones.map((o, i) => (o.tipo === "producto" ? renderOpcion(o, i) : null))}
                </div>
              )}
            </div>
          )}
          {results.length === 0 && (
            <div className="px-4 py-3 text-sm text-muted">
              <p>{loading ? TEXTOS_SUGERENCIAS.buscando : TEXTOS_SUGERENCIAS.sinResultados(debouncedQuery.trim())}</p>
            </div>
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
        if (!dentro(e.relatedTarget as Node | null)) cerrarSinBuscar();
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
