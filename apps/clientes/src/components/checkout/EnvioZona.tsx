"use client";

import { useMemo } from "react";
import { Button } from "@myd-org/ui";
import { fmtPrecio } from "@/lib/format";
import type { EnvioEvaluado } from "@/lib/envio";
import type { EnvioConOpciones } from "@/lib/envios/opciones";
import { textoDemora } from "@/lib/envios/textos";
import { useRegistro } from "@/components/MarcaProvider";
import { TEXTOS_ENVIO_ZONA, llegadaEstimada, textoLineaLlegada, textosEnvioZona } from "@/lib/envio-zona-textos";
import { CartelEnvioRapido } from "@/components/envio/CartelEnvioRapido";

/**
 * Piezas del checkout para el envío por zona (flag `envio-por-zona`). Todas dibujan sólo con datos que el
 * servidor ya resolvió (`cotizacion.envio`): la geometría de las zonas nunca llega al navegador.
 */

/** Cuándo llega, según el horario del método y el medio de pago (sin pago en línea nunca es «hoy»). */
function useLlegada(envio: EnvioEvaluado, pagaEnLinea: boolean) {
  const horario = envio.metodo?.horario;
  const horarioEntrega = envio.metodo?.horarioEntrega;
  // Se calcula en el navegador cuando ya hay cotización (nunca en el render del servidor): sin desajuste de hidratación.
  return useMemo(
    () => (horario ? llegadaEstimada(horario, new Date(), pagaEnLinea, horarioEntrega) : null),
    [horario, horarioEntrega, pagaEnLinea],
  );
}

/** Fila «Envío» del resumen con el costo y cuándo llega. */
export function FilaEnvioResumen({ envio, pagaEnLinea }: { envio: EnvioConOpciones; pagaEnLinea: boolean }) {
  const elegida = envio.metodo ? undefined : envio.opciones?.find((o) => o.id === envio.opcionId);
  const demora = elegida ? textoDemora(elegida) : null;
  const llegada = useLlegada(envio, pagaEnLinea);
  const costo = envio.costo ?? 0;
  return (
    <div data-envio-zona="resumen">
      <div className="flex justify-between">
        <span className="text-muted">Envío{envio.metodo ? ` · ${envio.metodo.zona}` : elegida ? ` · ${elegida.nombre}` : ""}</span>
        {envio.gratis || costo === 0 ? (
          <span className="font-medium text-success">Sin cargo</span>
        ) : (
          <span className="font-medium text-text">{fmtPrecio(costo)}</span>
        )}
      </div>
      {demora && <p className="mt-0.5 text-xs text-muted">{demora}.</p>}
      {llegada && (
        <p className="mt-0.5 text-xs text-muted">
          {llegada.texto}
          {!llegada.condicion && !pagaEnLinea ? `, ${TEXTOS_ENVIO_ZONA.pagoConfirmado}` : ""}.
        </p>
      )}
      {llegada?.condicion && <p className="mt-0.5 text-xs text-success">{llegada.condicion}</p>}
      {envio.metodo?.avisoFeriados && <p className="mt-0.5 text-xs text-muted">{envio.metodo.avisoFeriados}</p>}
    </div>
  );
}

/**
 * Avisos del paso Entrega:
 * - la localidad la atiende un método pero falta ubicar la dirección ⇒ pedir elegir una de la lista, con la
 *   salida explícita «Continuar con envío a coordinar» (así un geocodificador caído no frena una venta);
 * - eligió coordinar ⇒ lo dice y deja volver atrás;
 * - la ubicación es aproximada (sólo la calle, sin número) ⇒ lo avisa.
 */
export function AvisoEnvioZona({
  envio,
  pagaEnLinea,
  envioACoordinar,
  onCoordinar,
  onUbicar,
}: {
  envio: EnvioEvaluado;
  pagaEnLinea: boolean;
  envioACoordinar: boolean;
  onCoordinar: () => void;
  onUbicar: () => void;
}) {
  const llegada = useLlegada(envio, pagaEnLinea);
  const T = textosEnvioZona(useRegistro());
  if (envio.sinUbicar) {
    if (envioACoordinar) {
      return (
        <div className="mt-3 rounded-lg bg-bg p-3 text-xs text-text" role="status" data-envio-zona="coordinar">
          <p>{T.aCoordinarElegido}</p>
          <Button type="button" variant="link" size="sm" onClick={onUbicar}>
            {T.volverAUbicar}
          </Button>
        </div>
      );
    }
    return (
      <div className="mt-3 rounded-lg bg-warning/10 p-3 text-xs text-text" role="alert" data-envio-zona="sin-ubicar">
        <p>{T.sinUbicar}</p>
        <Button type="button" variant="outline" size="sm" className="mt-2" onClick={onCoordinar}>
          {T.continuarACoordinar}
        </Button>
      </div>
    );
  }
  if (!envio.metodo) return null;
  return (
    <div className="mt-3 rounded-lg bg-bg p-3 text-xs text-text" data-envio-zona="metodo">
      <CartelEnvioRapido nombre={envio.metodo.nombre} />
      {llegada && (
        <p className="mt-1.5 font-semibold">
          {textoLineaLlegada(llegada.texto, undefined, envio.gratis || (envio.costo ?? 0) === 0 ? undefined : (envio.costo ?? 0))}
          {envio.gratis || (envio.costo ?? 0) === 0 ? " sin cargo" : ""}
          {!llegada.condicion && !pagaEnLinea ? `, ${TEXTOS_ENVIO_ZONA.pagoConfirmado}` : ""}
        </p>
      )}
      {llegada?.condicion && <p className="mt-0.5 text-success">{llegada.condicion}</p>}
      {envio.metodo.avisoFeriados && <p className="mt-0.5 text-muted">{envio.metodo.avisoFeriados}</p>}
      {envio.metodo.precision === "calle" && <p className="mt-1 text-warning">{T.direccionAproximada}</p>}
    </div>
  );
}
