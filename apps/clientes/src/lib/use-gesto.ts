"use client";

import { useRef, type MouseEvent, type PointerEvent } from "react";
import { decidirEje, type Eje } from "./gestos";

export type MovimientoGesto = { dx: number; dy: number; x: number; y: number };
export type FinGesto = MovimientoGesto & { vx: number; vy: number };

type Opciones = {
  /** El eje que le pertenece a este gesto: si el dedo arranca por el otro, el gesto no es nuestro. */
  eje: Eje;
  /** Ignorar el mouse (default): el gesto es del celular, en la compu se usan los botones. */
  soloTactil?: boolean;
  alEmpezar?: (m: MovimientoGesto) => void;
  alMover: (m: MovimientoGesto) => void;
  alSoltar: (f: FinGesto) => void;
  /** El navegador se quedó con el gesto (o se interrumpió): volver al estado quieto. */
  alCancelar: () => void;
};

type Seguimiento = {
  id: number;
  x0: number;
  y0: number;
  fase: "espera" | "propio" | "ajeno";
  x: number;
  y: number;
  t: number;
  vx: number;
  vy: number;
};

/** Un toque que empieza en un campo de texto es para escribir, no para deslizar. */
const CAMPOS = "input, textarea, select, [contenteditable]";

/**
 * Escucha un deslizamiento con Pointer Events y lo entrega en un solo eje. El elemento que recibe
 * los handlers (o un ancestro) debe dejarle al navegador el OTRO eje con `touch-action`
 * (`touch-pan-y` para un gesto horizontal, `touch-pan-x` para uno vertical): así el scroll nativo
 * sigue igual y el navegador cancela el puntero (`alCancelar`) cuando lo toma él.
 *
 * Si el gesto fue nuestro, el `click` que el navegador dispara al soltar se descarta: soltar
 * después de deslizar sobre un link no lo abre.
 */
export function useGesto({ eje, soloTactil = true, alEmpezar, alMover, alSoltar, alCancelar }: Opciones) {
  const seguimiento = useRef<Seguimiento | null>(null);
  const descartarClickHasta = useRef(0);

  function onPointerDown(e: PointerEvent<HTMLElement>) {
    if (soloTactil && e.pointerType === "mouse") return;
    if (!e.isPrimary || e.button !== 0) return;
    if ((e.target as Element).closest?.(CAMPOS)) return;
    seguimiento.current = {
      id: e.pointerId,
      x0: e.clientX,
      y0: e.clientY,
      fase: "espera",
      x: e.clientX,
      y: e.clientY,
      t: e.timeStamp,
      vx: 0,
      vy: 0,
    };
  }

  function onPointerMove(e: PointerEvent<HTMLElement>) {
    const s = seguimiento.current;
    if (!s || e.pointerId !== s.id || s.fase === "ajeno") return;
    const dx = e.clientX - s.x0;
    const dy = e.clientY - s.y0;
    const m = { dx, dy, x: e.clientX, y: e.clientY };
    if (s.fase === "espera") {
      const decidido = decidirEje(dx, dy);
      if (!decidido) return;
      if (decidido !== eje) {
        s.fase = "ajeno";
        return;
      }
      s.fase = "propio";
      // Desde acá el dedo es nuestro aunque salga del elemento.
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Un puntero ya liberado no se puede capturar: el gesto sigue igual.
      }
      alEmpezar?.(m);
    }
    // Velocidad con la última muestra (px/ms), suavizada para que un temblor al soltar no mande.
    const dt = e.timeStamp - s.t;
    if (dt > 0) {
      s.vx = 0.6 * ((e.clientX - s.x) / dt) + 0.4 * s.vx;
      s.vy = 0.6 * ((e.clientY - s.y) / dt) + 0.4 * s.vy;
    }
    s.x = e.clientX;
    s.y = e.clientY;
    s.t = e.timeStamp;
    alMover(m);
  }

  function onPointerUp(e: PointerEvent<HTMLElement>) {
    const s = seguimiento.current;
    if (!s || e.pointerId !== s.id) return;
    seguimiento.current = null;
    if (s.fase !== "propio") return;
    descartarClickHasta.current = performance.now() + 400;
    // Una pausa antes de soltar anula el tirón.
    const quieto = e.timeStamp - s.t > 80;
    alSoltar({
      dx: e.clientX - s.x0,
      dy: e.clientY - s.y0,
      x: e.clientX,
      y: e.clientY,
      vx: quieto ? 0 : s.vx,
      vy: quieto ? 0 : s.vy,
    });
  }

  function onPointerCancel(e: PointerEvent<HTMLElement>) {
    const s = seguimiento.current;
    if (!s || e.pointerId !== s.id) return;
    seguimiento.current = null;
    if (s.fase === "propio") alCancelar();
  }

  function onClickCapture(e: MouseEvent<HTMLElement>) {
    if (performance.now() < descartarClickHasta.current) {
      e.preventDefault();
      e.stopPropagation();
    }
  }

  return { onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onClickCapture };
}

/** Un toque de vibración donde el navegador la permite (Android); en iPhone no hace nada. */
export function vibrarApenas() {
  try {
    navigator.vibrate?.(8);
  } catch {
    // Sin vibración: el gesto se ve igual.
  }
}
