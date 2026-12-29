"use client";

import { useEffect, useRef, useState } from "react";
import { Alert, Button } from "@myd-org/ui";
import { URL_SDK_NAVE } from "@/lib/pagos/nave-hosts";

/**
 * Checkout embebido de Nave: el Web Component `<payfac-sdk>` de `@ranty/ranty-sdk` montado en la página,
 * sobre la intención de pago que ya abrió el servidor (`POST /api/pagos/nave` devuelve `embebido`).
 *
 * El SDK no deja elegir medios ni cuotas: las muestra Nave según la tarjeta y la configuración del punto de
 * venta. Sus avisos (`postMessage` a la propia ventana) sólo mueven la pantalla: el pago lo confirma el
 * servidor (webhook y sondeo de la intención), nunca el navegador. Si el SDK no carga o no puede abrir el
 * cobro, queda el botón para pagar en el sitio de Nave (la `checkout_url` de la misma intención).
 *
 * Textos neutros (sin trato).
 */

export interface DatosNaveEmbebido {
  paymentRequestId: string;
  publicKey: string;
  entorno: "sandbox" | "produccion";
}

/** Avisos del SDK que dicen que el cobro no se pudo mostrar (no un rechazo de la tarjeta). */
const AVISOS_DE_FALLA = new Set([
  "AUTH_ERROR",
  "AUTH_PAYMENT_REQUEST",
  "LOAD_DATA_ERROR",
  "PAYMENT_REQUEST_ERROR",
  "WEB_SOCKET_ERROR",
  "BLOCKED",
]);

export type AvisoNave = "aprobado" | "rechazado" | "falla" | null;

/** Traduce un `message` del SDK. Sólo cuenta si viene de esta misma ventana y origen. */
export function avisoDelSdk(e: Pick<MessageEvent, "data" | "origin" | "source">, ventana: Window): AvisoNave {
  if (e.source !== ventana || e.origin !== ventana.location.origin) return null;
  const tipo = (e.data as { type?: unknown } | null)?.type;
  if (typeof tipo !== "string") return null;
  if (tipo === "SUCCESS_PROCESSED") return "aprobado";
  if (tipo === "FAILURE_PROCESSED") return "rechazado";
  return AVISOS_DE_FALLA.has(tipo) ? "falla" : null;
}

/** Carga el script del SDK una sola vez por página y espera a que registre `<payfac-sdk>`. */
let cargaSdk: Promise<void> | null = null;
function cargarSdk(): Promise<void> {
  if (customElements.get("payfac-sdk")) return Promise.resolve();
  cargaSdk ??= new Promise<void>((resolver, rechazar) => {
    const s = document.createElement("script");
    s.type = "module";
    s.src = URL_SDK_NAVE;
    s.crossOrigin = "anonymous";
    s.onerror = () => {
      cargaSdk = null;
      s.remove();
      rechazar(new Error("sdk_nave_no_cargo"));
    };
    document.head.appendChild(s);
    customElements.whenDefined("payfac-sdk").then(() => resolver(), rechazar);
  });
  return cargaSdk;
}

export function NaveEmbebido({
  datos,
  redireccion,
  onAprobado,
  onCambiarPlan,
}: {
  datos: DatosNaveEmbebido;
  /** Checkout de Nave de la misma intención: alternativa si el embebido no funciona. */
  redireccion: string | null;
  /** El SDK informó un pago aprobado: se pasa a confirmar con el servidor. */
  onAprobado: () => void;
  /** Sin plan para cambiar (uno solo), no se ofrece. */
  onCambiarPlan?: () => void;
}) {
  const contenedor = useRef<HTMLDivElement>(null);
  const [falla, setFalla] = useState(false);
  const [rechazado, setRechazado] = useState(false);
  const aprobado = useRef(onAprobado);
  useEffect(() => {
    aprobado.current = onAprobado;
  }, [onAprobado]);

  useEffect(() => {
    let vivo = true;
    let elemento: HTMLElement | null = null;
    const alAviso = (e: MessageEvent) => {
      const aviso = avisoDelSdk(e, window);
      if (aviso === "aprobado") aprobado.current();
      else if (aviso === "rechazado") setRechazado(true);
      else if (aviso === "falla") setFalla(true);
    };
    window.addEventListener("message", alAviso);
    cargarSdk().then(
      () => {
        if (!vivo || !contenedor.current) return;
        elemento = document.createElement("payfac-sdk");
        elemento.setAttribute("paymentRequestId", datos.paymentRequestId);
        elemento.setAttribute("publicKey", datos.publicKey);
        elemento.setAttribute("env", datos.entorno === "produccion" ? "production" : "sandbox");
        // Sin título ni detalle propios (los da el checkout) y sin volver solo a la tienda: el estado lo
        // resuelve esta página.
        (elemento as HTMLElement & { settings?: unknown }).settings = {
          customerProperties: {
            show_title: false,
            show_subtitle: false,
            show_order_detail: false,
            enable_auto_redirect: false,
          },
        };
        contenedor.current.replaceChildren(elemento);
      },
      () => {
        if (vivo) setFalla(true);
      },
    );
    return () => {
      vivo = false;
      window.removeEventListener("message", alAviso);
      elemento?.remove();
    };
  }, [datos.paymentRequestId, datos.publicKey, datos.entorno]);

  return (
    <div className="flex flex-col gap-4">
      {falla ? (
        <Alert tone="danger">
          No se pudo mostrar el formulario de pago.
          {redireccion ? " Se puede pagar igual en el sitio de Nave." : " Se puede intentar de nuevo en unos minutos."}
        </Alert>
      ) : (
        <div ref={contenedor} className="min-h-[32rem] overflow-hidden rounded-xl bg-surface-2" aria-live="polite" />
      )}
      {rechazado && !falla && (
        <p className="text-sm text-muted">El pago fue rechazado. Se puede intentar con otra tarjeta o con otro medio.</p>
      )}
      {falla && redireccion && <Button onClick={() => window.location.assign(redireccion)}>Pagar en el sitio de Nave</Button>}
      {onCambiarPlan && (
        <button type="button" onClick={onCambiarPlan} className="self-start text-sm text-muted underline">
          Cambiar el plan de pago
        </button>
      )}
    </div>
  );
}
