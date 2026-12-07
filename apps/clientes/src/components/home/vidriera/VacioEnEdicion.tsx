"use client";

import { useModoEdicion } from "@/components/home/ModoEdicion";

/**
 * Lo que dibuja una sección de vidriera que hoy no tiene nada para mostrar: para el visitante,
 * nada; en modo edición, un recuadro que dice por qué (sin videos, oferta vencida, sin stock), así
 * la sección no queda invisible y el botón «Editar» tiene dónde apoyarse. Texto del editor:
 * herramienta interna, registro neutro.
 */
export function VacioEnEdicion({ motivo }: { motivo: string }) {
  const { puedeEditar, activo } = useModoEdicion();
  if (!puedeEditar || !activo) return null;
  return (
    <div className="mt-[clamp(40px,5vw,72px)] flex min-h-24 items-center rounded-2xl border-2 border-dashed border-border px-5 py-4 pr-48 text-sm text-muted">
      {motivo}
    </div>
  );
}
