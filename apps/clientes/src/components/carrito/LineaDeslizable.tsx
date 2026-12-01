"use client";

import { useRef, useState, type ReactNode } from "react";
import { debeQuitarLinea, umbralQuitarLinea } from "@/lib/gestos";
import { useGesto, vibrarApenas } from "@/lib/use-gesto";

/**
 * Línea del carrito que se quita deslizándola a la izquierda (en el celular; el mouse no la mueve).
 * Detrás aparece el fondo rojo con «Quitar»; pasado el umbral el ícono crece y vibra (Android), y
 * al soltar la tarjeta sale por la izquierda y se llama a `onQuitar` (el mismo quitar con Deshacer
 * de la papelera). Si no llega, vuelve a su lugar. La papelera sigue estando: el gesto es un atajo.
 *
 * Deja el eje vertical al navegador (`touch-pan-y`): el scroll del carrito no cambia.
 */
export function LineaDeslizable({
  onQuitar,
  deshabilitada,
  children,
}: {
  onQuitar: () => void;
  deshabilitada?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [dx, setDx] = useState(0);
  const [arrastrando, setArrastrando] = useState(false);
  const [pasado, setPasado] = useState(false);
  const ancho = () => ref.current?.offsetWidth ?? 320;

  const gesto = useGesto({
    eje: "x",
    alEmpezar: () => setArrastrando(true),
    alMover: ({ dx: d }) => {
      // Hacia la derecha no va (apenas, con resistencia).
      const x = d < 0 ? d : d / 8;
      setDx(x);
      const ahora = -x >= umbralQuitarLinea(ancho());
      if (ahora !== pasado) {
        setPasado(ahora);
        if (ahora) vibrarApenas();
      }
    },
    alSoltar: ({ dx: d, vx }) => {
      setArrastrando(false);
      setPasado(false);
      if (debeQuitarLinea(d, ancho(), vx)) {
        setDx(-ancho() - 24);
        onQuitar();
      } else setDx(0);
    },
    alCancelar: () => {
      setArrastrando(false);
      setPasado(false);
      setDx(0);
    },
  });

  const handlers = deshabilitada ? {} : gesto;

  return (
    <div className="relative touch-pan-y">
      {/* El fondo sólo existe mientras la tarjeta se corre: quieta, no asoma por las esquinas. */}
      {dx < 0 && (
        <div
          aria-hidden
          className="absolute inset-0 flex items-center justify-end gap-2 rounded-[22px] bg-danger pr-6 text-sm font-bold text-white"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`motion-safe:transition-transform motion-safe:duration-150 ${pasado ? "scale-125" : ""}`}
          >
            <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" />
          </svg>
          Quitar
        </div>
      )}
      <div
        ref={ref}
        {...handlers}
        style={dx !== 0 ? { transform: `translateX(${dx}px)` } : undefined}
        className={`relative ${arrastrando ? "" : "motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-[cubic-bezier(0.23,1,0.32,1)]"}`}
      >
        {children}
      </div>
    </div>
  );
}
