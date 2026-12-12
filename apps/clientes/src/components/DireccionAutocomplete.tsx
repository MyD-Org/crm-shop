"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Pais } from "@/lib/facturacion";
import { Field, Input, Spinner } from "@myd-org/ui";
import { useRegistro } from "@/components/MarcaProvider";

/**
 * Autocompletado de direcciones contra /api/geocode (Nominatim), del país que
 * se le pase (Argentina si no se pasa ninguno).
 *
 * Vive acá y no dentro de cada formulario porque lo usan dos: el domicilio
 * fiscal y las direcciones de envío. Duplicar el debounce, el manejo de
 * teclado y el cierre del desplegable es cómo terminan comportándose distinto.
 *
 * El debounce es de 500 ms y el mínimo de 4 caracteres a propósito: Nominatim
 * pide como máximo 1 request por segundo, y un usuario tipeando rápido con
 * 300 ms genera fácil el doble. El bloqueo sería por IP del servidor, así que
 * dejaría sin autocompletado a TODOS los clientes a la vez.
 */

export interface Sugerencia {
  label: string;
  calle: string;
  ciudad: string;
  provincia: string;
  cp: string;
  /**
   * Sólo con el envío por zona prendido: ubicación de la sugerencia y su token firmado por el servidor
   * (es lo único que el servidor acepta como coordenadas; nunca se mandan lat/lon sueltos).
   */
  lat?: number;
  lon?: number;
  precision?: "altura" | "calle";
  geoToken?: string;
}

/** URL de la búsqueda: con localidad y provincia ya elegidas se las pasa para acotar (el servidor decide si las usa). */
export function urlGeocode(texto: string, pais: string, ciudad?: string, provincia?: string): string {
  const base = `/api/geocode?text=${encodeURIComponent(texto)}&pais=${pais}`;
  const c = ciudad?.trim();
  if (!c) return base;
  const p = provincia?.trim();
  return `${base}&ciudad=${encodeURIComponent(c)}${p ? `&provincia=${encodeURIComponent(p)}` : ""}`;
}

const DEBOUNCE_MS = 500;
const MIN_CARACTERES = 4;

export function DireccionAutocomplete({
  label = "Dirección",
  value,
  onChange,
  onSeleccionar,
  onCargarAMano,
  suspendido,
  pais = "AR",
  ciudad,
  provincia,
  ayuda,
  placeholder,
  error,
}: {
  label?: string;
  value: string;
  /** Cambios de texto libre (todavía sin confirmar una sugerencia). */
  onChange: (v: string) => void;
  /** El usuario eligió una sugerencia: trae ciudad, provincia y CP resueltos. */
  onSeleccionar: (s: Sugerencia) => void;
  /**
   * Salida cuando ninguna sugerencia sirve. Se renderiza como última fila del
   * desplegable, y no debajo del input: el desplegable es absoluto y tapa
   * justamente esa zona, así que un link ahí abajo queda inalcanzable en el
   * único momento en que hace falta.
   */
  onCargarAMano?: () => void;
  /**
   * Deja de sugerir. Se activa cuando el usuario eligió cargar a mano: ya dijo
   * que ninguna sugerencia sirve, así que seguir buscando es ruido — y peor, el
   * desplegable se abre sobre los campos que está completando y se los tapa.
   */
  suspendido?: boolean;
  /** País en el que se buscan las sugerencias (el elegido en el formulario). */
  pais?: Pais;
  /** Localidad y provincia ya elegidas: acotan la búsqueda de la dirección (envío por zona). */
  ciudad?: string;
  provincia?: string;
  /**
   * Línea chica debajo del campo, con el estilo del hint del DS pero admite un
   * link (el hint de Field sólo acepta texto). No se muestra si hay error.
   */
  ayuda?: ReactNode;
  /** Sin él, el de siempre con el trato de la marca. */
  placeholder?: string;
  error?: string;
}) {
  const r = useRegistro();
  const [sugerencias, setSugerencias] = useState<Sugerencia[]>([]);
  const [abierto, setAbierto] = useState(false);
  // Al cambiar de país, las sugerencias del anterior ya no sirven (patrón de
  // React: ajustar estado durante el render, no en un efecto).
  const [paisAnterior, setPaisAnterior] = useState(pais);
  if (pais !== paisAnterior) {
    setPaisAnterior(pais);
    setSugerencias([]);
    setAbierto(false);
  }
  const [indice, setIndice] = useState(-1);
  const [buscando, setBuscando] = useState(false);

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // El texto que ya se resolvió: evita re-consultar apenas se elige una opción,
  // porque seleccionar cambia el value y dispararía la búsqueda de nuevo.
  const yaResueltoRef = useRef<string | null>(null);
  const suspendidoAntesRef = useRef(suspendido);

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      abortRef.current?.abort();
    };
  }, []);

  // Quien suspendió (pasó a cargar la dirección a mano) puede volver al modo
  // búsqueda desde afuera (el link "Buscar la dirección" del formulario). Sin
  // este reset, si el texto no cambió desde que se suspendió, la próxima letra
  // que escriba seguiría sin buscar nada: `yaResueltoRef` compara contra ESE
  // texto, no contra "no hay nada resuelto".
  useEffect(() => {
    if (suspendidoAntesRef.current && !suspendido) {
      yaResueltoRef.current = null;
    }
    suspendidoAntesRef.current = suspendido;
  }, [suspendido]);

  function buscar(texto: string) {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    abortRef.current?.abort();

    if (
      suspendido ||
      texto.trim().length < MIN_CARACTERES ||
      yaResueltoRef.current === texto
    ) {
      setSugerencias([]);
      setAbierto(false);
      return;
    }

    debounceRef.current = setTimeout(async () => {
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setBuscando(true);
      try {
        const res = await fetch(
          urlGeocode(texto, pais, ciudad, provincia),
          {
            signal: ctrl.signal,
          },
        );
        if (!res.ok) return;
        const data = (await res.json()) as Sugerencia[];
        setSugerencias(data);
        setAbierto(data.length > 0);
        setIndice(-1);
      } catch {
        // Abortada o sin red: el usuario puede escribir la dirección a mano.
      } finally {
        setBuscando(false);
      }
    }, DEBOUNCE_MS);
  }

  function elegir(s: Sugerencia) {
    yaResueltoRef.current = s.calle;
    onSeleccionar(s);
    setSugerencias([]);
    setAbierto(false);
    setIndice(-1);
    inputRef.current?.blur();
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!abierto || sugerencias.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setIndice((i) => Math.min(i + 1, sugerencias.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setIndice((i) => Math.max(i - 1, -1));
    } else if (e.key === "Enter" && indice >= 0) {
      e.preventDefault();
      elegir(sugerencias[indice]);
    } else if (e.key === "Escape") {
      setAbierto(false);
      setIndice(-1);
    }
  }

  return (
    <div>
      {/* El desplegable se ancla a este bloque (label + input), no al de afuera:
        así sale pegado al campo y no debajo de la línea de ayuda. */}
      <div className="relative">
        <Field label={label} error={error}>
          <Input
            ref={inputRef}
            value={value}
            onChange={(e) => {
              onChange(e.target.value);
              buscar(e.target.value);
            }}
            onKeyDown={onKeyDown}
            // El blur se demora: sin esto, el clic en una sugerencia cierra la
            // lista antes de que el evento llegue y no se selecciona nada.
            onBlur={() => setTimeout(() => setAbierto(false), 150)}
            onFocus={() => sugerencias.length > 0 && setAbierto(true)}
            placeholder={placeholder ?? r("Escriba la calle y el número…", "Escribí la calle y el número…")}
            autoComplete="off"
            role="combobox"
            aria-expanded={abierto}
            aria-autocomplete="list"
          />
        </Field>

        {/*
        `pointer-events-none` para que la ruedita no se coma el clic: queda
        encima del input y sin esto tapa la zona donde el usuario sigue
        escribiendo. El `label` lo lee el lector de pantalla, que necesita algo
        —una animación sola no comunica nada.
      */}
        {buscando && (
          <span className="pointer-events-none absolute right-3 top-9 text-muted">
            <Spinner size="sm" label="Buscando direcciones" />
          </span>
        )}

        {abierto && sugerencias.length > 0 && (
          // Mismo tratamiento que el Select del DS: contenedor con p-1 y radio =
          // el del ítem (sm) + ese padding, para que las curvas sean concéntricas.
          <ul className="absolute left-0 right-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-menu-1 border border-border bg-surface p-1 shadow-lg">
            {sugerencias.map((s, i) => (
              <li key={`${s.label}-${i}`}>
                <button
                  type="button"
                  onMouseDown={() => elegir(s)}
                  className={`w-full rounded-sm px-3 py-2 text-left text-sm transition-colors ${
                    i === indice
                      ? "bg-elevated text-primary"
                      : "text-text hover:bg-elevated"
                  }`}
                >
                  {s.label}
                </button>
              </li>
            ))}

            {/* Última fila: la salida a mano, donde el usuario ya está mirando. */}
            {onCargarAMano && (
              <li className="mt-1 border-t border-border pt-1">
                <button
                  type="button"
                  onMouseDown={() => {
                    setAbierto(false);
                    setSugerencias([]);
                    onCargarAMano();
                  }}
                  className="w-full rounded-sm px-3 py-2 text-left text-sm font-semibold text-primary transition-colors hover:bg-elevated"
                >
                  Ninguna es mi dirección — cargarla a mano
                </button>
              </li>
            )}
          </ul>
        )}
      </div>
      {/* Con el desplegable abierto la salida ya está en su última fila: la
          ayuda se esconde para no repetirla. */}
      {ayuda && !error && !abierto && (
        <div className="mt-1.5 text-xs text-muted">{ayuda}</div>
      )}
    </div>
  );
}
