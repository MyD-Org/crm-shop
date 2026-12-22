"use client";

import { useEffect, useMemo, useState } from "react";
import { Input, Spinner } from "@myd-org/ui";
import { fmtPrecio } from "@/lib/format";
import { useRegistro } from "@/components/MarcaProvider";
import type { OpcionEnvio } from "@/lib/envios/opciones";
import { ENTREGA_TRANSPORTISTA, textoDemora, TITULO_ENTREGA } from "@/lib/envios/textos";
import { sucursalesParaMostrar } from "@/lib/envios/sucursales-lista";
import type { SucursalTransportista } from "@/lib/envios/tipos";

/**
 * Opciones de envío del paso Entrega (change `envios-multiproveedor`). Las arma el servidor en la cotización;
 * acá sólo se elige. Con una a sucursal, abajo se elige la sucursal del transportista.
 */
export function OpcionesEnvio({
  opciones,
  elegida,
  onElegir,
  cp,
  provincia,
  sucursal,
  onSucursal,
}: {
  opciones: OpcionEnvio[];
  elegida: string | null;
  onElegir: (id: string) => void;
  /** Código postal de entrega: ordena las sucursales por cercanía. */
  cp: string;
  provincia: string;
  sucursal: string;
  onSucursal: (codigo: string) => void;
}) {
  return (
    <fieldset className="mt-4" data-opciones-envio>
      <legend className="mb-2 text-sm font-semibold text-text">Opciones de envío</legend>
      <div className="grid gap-2">
        {opciones.map((o) => {
          const activa = o.id === elegida;
          const demora = textoDemora(o);
          // Un transportista ofrece el mismo servicio de dos formas: el título dice cómo se recibe.
          const [titulo, detalle] =
            o.tipo === "transportista" ? [TITULO_ENTREGA[o.entrega], o.nombre] : [o.nombre, ENTREGA_TRANSPORTISTA[o.entrega]];
          return (
            <div
              key={o.id}
              className={`rounded-[20px] bg-surface ${activa ? "border-[1.5px] border-accent shadow-2" : "border border-border hover:border-accent"}`}
            >
              <label className="flex cursor-pointer items-start gap-3 p-4">
                <input
                  type="radio"
                  name="opcion-envio"
                  value={o.id}
                  checked={activa}
                  onChange={() => onElegir(o.id)}
                  className="mt-1 h-4 w-4 shrink-0 accent-primary"
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-text">{titulo}</span>
                  <span className="mt-0.5 block text-xs text-muted">
                    {detalle}
                    {demora ? `. ${demora}` : ""}
                  </span>
                </span>
                <span className={`shrink-0 text-sm font-semibold tabular-nums ${o.costo === 0 ? "text-success" : "text-text"}`}>
                  {o.costo === 0 ? "Gratis" : fmtPrecio(o.costo)}
                </span>
              </label>
              {activa && o.entrega === "sucursal" && o.proveedor && (
                <SelectorSucursal
                  key={`${o.proveedor}:${provincia}`}
                  proveedor={o.proveedor}
                  provincia={provincia}
                  cp={cp}
                  elegida={sucursal}
                  onElegir={onSucursal}
                />
              )}
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}

function SelectorSucursal({
  proveedor,
  provincia,
  cp,
  elegida,
  onElegir,
}: {
  proveedor: string;
  provincia: string;
  cp: string;
  elegida: string;
  onElegir: (codigo: string) => void;
}) {
  const r = useRegistro();
  const [lista, setLista] = useState<SucursalTransportista[] | "error" | null>(null);
  const [filtro, setFiltro] = useState("");

  useEffect(() => {
    const ctrl = new AbortController();
    fetch(`/api/envios/sucursales?${new URLSearchParams({ proveedor, provincia })}`, { signal: ctrl.signal })
      .then(async (res) => {
        const json = res.ok ? await res.json() : null;
        setLista(Array.isArray(json?.sucursales) ? json.sucursales : "error");
      })
      .catch((err: unknown) => {
        if ((err as Error)?.name !== "AbortError") setLista("error");
      });
    return () => ctrl.abort();
  }, [proveedor, provincia]);

  const visibles = useMemo(
    () => (Array.isArray(lista) ? sucursalesParaMostrar(lista, { cp, filtro, elegida }) : []),
    [lista, cp, filtro, elegida],
  );

  return (
    <div className="border-t border-border px-4 pb-4 pt-3">
      {lista === null ? (
        <p className="flex items-center gap-2 text-xs text-muted">
          <Spinner /> Buscando sucursales
        </p>
      ) : lista === "error" || lista.length === 0 ? (
        <p className="text-xs text-text" role="alert">
          {r(
            "No pudimos traer las sucursales. Elija el envío a domicilio o inténtelo de nuevo en unos minutos.",
            "No pudimos traer las sucursales. Elegí el envío a domicilio o intentalo de nuevo en unos minutos.",
          )}
        </p>
      ) : (
        <>
          <p className="mb-2 text-xs font-semibold text-text">
            {r("Elija la sucursal donde va a retirar", "Elegí la sucursal donde vas a retirar")}
          </p>
          <Input
            aria-label="Buscar sucursal por ciudad o calle"
            placeholder="Buscar por ciudad o calle"
            value={filtro}
            onChange={(e) => setFiltro(e.target.value)}
          />
          <ul className="mt-2 grid gap-1">
            {visibles.map((s) => (
              <li key={s.codigo}>
                <label className="flex cursor-pointer items-start gap-2 rounded-lg p-2 text-xs hover:bg-bg">
                  <input
                    type="radio"
                    name="sucursal-envio"
                    value={s.codigo}
                    checked={s.codigo === elegida}
                    onChange={() => onElegir(s.codigo)}
                    className="mt-0.5 shrink-0 accent-primary"
                  />
                  <span>
                    <span className="font-semibold text-text">{s.nombre}</span>
                    <span className="block text-muted">
                      {s.direccion}, {s.ciudad}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          {visibles.length === 0 && <p className="mt-2 text-xs text-muted">Ninguna sucursal coincide con la búsqueda.</p>}
        </>
      )}
    </div>
  );
}
