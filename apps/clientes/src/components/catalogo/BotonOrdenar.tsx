"use client";

import { useState } from "react";
import { Button, Dialog } from "@myd-org/ui";
import type { EstadoCatalogo } from "@/lib/catalogo-url";
import { ORDEN_CORTO, esOrden, ordenesPara } from "@/lib/catalogo-vista";
import { OrdenarIcon, TildeIcon } from "./iconos";

/**
 * Pastilla «Ordenar» del celular: muestra el orden elegido y abre una hoja chica con las opciones;
 * tocar una navega una sola vez y la cierra. Va al lado de Filtros, arriba de la grilla y en la
 * barra que vuelve al subir (CatalogoFilaBarra). Reemplaza al `<select>` nativo, que en el celular
 * pisaba el texto con su flecha y no se parecía al resto.
 */
export function BotonOrdenar({
  estado,
  ir,
}: {
  /** Estado visible (optimista): el orden que se ve elegido. */
  estado: EstadoCatalogo;
  ir: (cambios: Partial<EstadoCatalogo>) => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const opciones = ordenesPara(estado);
  const actual = opciones.find((o) => o.value === estado.orden)?.label ?? "Ordenar";
  const corto = esOrden(estado.orden) ? ORDEN_CORTO[estado.orden] : actual;

  return (
    <>
      <Button
        variant="outline"
        size="md"
        shape="round"
        onClick={() => setAbierto(true)}
        aria-haspopup="dialog"
        aria-label={`Ordenar por: ${actual}`}
        className="min-w-0 shrink gap-1 px-3"
      >
        <OrdenarIcon />
        <span className="truncate">{corto}</span>
      </Button>

      <Dialog open={abierto} onOpenChange={setAbierto} placement="sheet" title="Ordenar por">
        <ul role="listbox" aria-label="Ordenar por" className="-mx-2 flex flex-col">
          {opciones.map((o) => {
            const elegido = o.value === estado.orden;
            return (
              <li key={o.value}>
                <button
                  type="button"
                  role="option"
                  aria-selected={elegido}
                  onClick={() => {
                    setAbierto(false);
                    if (!elegido && esOrden(o.value)) ir({ orden: o.value });
                  }}
                  className={`flex min-h-12 w-full items-center justify-between gap-3 rounded-md px-2 text-left text-base transition-colors hover:bg-elevated focus-visible:outline-2 focus-visible:outline-ring ${
                    elegido ? "font-semibold text-primary" : "text-text"
                  }`}
                >
                  {o.label}
                  {elegido ? <TildeIcon /> : null}
                </button>
              </li>
            );
          })}
        </ul>
      </Dialog>
    </>
  );
}
