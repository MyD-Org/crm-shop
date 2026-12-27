"use client";

import { useEffect, useRef, useState } from "react";
import { Alert, Button } from "@myd-org/ui";
import { fmtPrecio } from "@/lib/format";
import {
  AJUSTES_SDK_NAVE,
  ETIQUETA_SDK_NAVE,
  INTEGRIDAD_SDK_NAVE,
  URL_SDK_NAVE,
  accionDeMensajeNave,
  entornoSdkNave,
  leerPagoNave,
  tokenDelFragmento,
  urlDeVuelta,
  type DatosPagoNave,
} from "@/lib/pagos/nave-embebido";

/** Son unos 2 MB: en una conexión lenta tarda. Pasado esto se ofrece el sitio de Nave. */
const ESPERA_SDK_MS = 45_000;

type Estado = "cargando" | "listo" | "error" | "sin_datos";

/** Presentación. El formulario de Nave se monta en `children`. Textos neutros. */
export function MarcoPagoNave({
  estado,
  datos,
  volver,
  children,
}: {
  estado: Estado;
  datos: Pick<DatosPagoNave, "numero" | "total" | "redireccion"> | null;
  volver: string | null;
  children?: React.ReactNode;
}) {
  if (estado === "sin_datos" || !datos) {
    return (
      <main className="mx-auto flex w-full max-w-contenido flex-1 flex-col items-center justify-center gap-4 px-4 py-20 text-center">
        {estado === "sin_datos" ? (
          <>
            <h1 className="font-display text-2xl font-medium text-text">No hay un pago en curso</h1>
            <p className="max-w-md text-sm text-muted">El pago se inicia desde el pedido.</p>
            {/* Navegación completa: esta página tiene su propia política de seguridad. */}
            <Button variant="outline" onClick={() => window.location.assign("/catalogo")}>
              Ver el catálogo
            </Button>
          </>
        ) : (
          <p className="text-sm text-muted">Cargando…</p>
        )}
      </main>
    );
  }
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4 px-4 py-6">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h1 className="font-display text-2xl font-medium text-text">Pago del pedido {datos.numero}</h1>
        <p className="text-lg font-bold text-text">{fmtPrecio(datos.total)}</p>
      </header>
      {estado === "error" && (
        <Alert tone="danger">No se pudo abrir el formulario de pago. El pago se puede hacer en el sitio de Nave.</Alert>
      )}
      {estado === "cargando" && (
        <p role="status" className="text-sm text-muted">
          Abriendo el formulario de pago…
        </p>
      )}
      {estado !== "error" && children}
      <div className="flex flex-wrap items-center gap-3">
        {estado === "error" && (
          <Button onClick={() => window.location.assign(datos.redireccion)}>Pagar en el sitio de Nave</Button>
        )}
        {volver && (
          <Button variant="outline" onClick={() => window.location.assign(volver)}>
            Volver al pedido
          </Button>
        )}
      </div>
    </main>
  );
}

/** Carga el SDK (una vez por página). Con el hash fijo: si el archivo cambió, el navegador lo rechaza. */
function cargarSdk(): Promise<void> {
  if (customElements.get(ETIQUETA_SDK_NAVE)) return Promise.resolve();
  if (!document.querySelector(`script[src="${URL_SDK_NAVE}"]`)) {
    const script = document.createElement("script");
    script.type = "module";
    script.src = URL_SDK_NAVE;
    script.integrity = INTEGRIDAD_SDK_NAVE;
    script.crossOrigin = "anonymous";
    document.head.appendChild(script);
  }
  return new Promise((listo, fallo) => {
    const timer = window.setTimeout(() => fallo(new Error("El SDK de Nave no cargó a tiempo")), ESPERA_SDK_MS);
    document.querySelector(`script[src="${URL_SDK_NAVE}"]`)?.addEventListener("error", () => {
      window.clearTimeout(timer);
      fallo(new Error("El SDK de Nave no cargó"));
    });
    void customElements.whenDefined(ETIQUETA_SDK_NAVE).then(() => {
      window.clearTimeout(timer);
      listo();
    });
  });
}

/** Página `/checkout/nave`: monta el SDK de Nave sobre la intención que abrió el paso de pago. */
export function PagoNaveEnTienda() {
  const contenedor = useRef<HTMLDivElement>(null);
  const token = useRef<string | null>(null);
  const [estado, setEstado] = useState<Estado>("cargando");
  const [pago, setPago] = useState<{ datos: DatosPagoNave; volver: string | null } | null>(null);

  // Los datos viven en el navegador: se leen al montar, no en el render del servidor.
  useEffect(() => {
    token.current ??= tokenDelFragmento(window.location.hash);
    // El token no queda en la barra ni a la vista de los scripts del SDK.
    if (window.location.hash) window.history.replaceState(window.history.state, "", window.location.pathname);
    let datos: DatosPagoNave | null = null;
    try {
      datos = leerPagoNave(window.sessionStorage);
    } catch {
      // sin acceso al almacenamiento
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- dato del navegador, una vez al montar
    if (datos) setPago({ datos, volver: urlDeVuelta(datos, token.current) });
    else setEstado("sin_datos");
  }, []);

  useEffect(() => {
    const nodo = contenedor.current;
    if (!pago || !nodo) return;
    const { datos, volver } = pago;
    let vigente = true;
    const alMensaje = (e: MessageEvent) => {
      if (e.source !== window || e.origin !== window.location.origin) return;
      const accion = accionDeMensajeNave(e.data);
      if (accion === "error") setEstado("error");
      // Sin adónde volver (invitado que recargó), queda la pantalla del SDK con su botón de vuelta.
      if (accion === "volver" && volver) window.location.assign(volver);
    };
    window.addEventListener("message", alMensaje);
    cargarSdk().then(
      () => {
        if (!vigente) return;
        const sdk = document.createElement(ETIQUETA_SDK_NAVE);
        Object.assign(sdk, {
          paymentRequestId: datos.referencia,
          publicKey: datos.publicKey,
          env: entornoSdkNave(datos.entorno),
          settings: AJUSTES_SDK_NAVE,
        });
        nodo.replaceChildren(sdk);
        setEstado("listo");
      },
      (err) => {
        console.error("[nave]", err);
        if (vigente) setEstado("error");
      },
    );
    return () => {
      vigente = false;
      window.removeEventListener("message", alMensaje);
      nodo.replaceChildren();
    };
  }, [pago]);

  return (
    <MarcoPagoNave estado={estado} datos={pago?.datos ?? null} volver={pago?.volver ?? null}>
      {/* Alto y fondo que recomienda Nave para su formulario. */}
      <div ref={contenedor} className="overflow-hidden rounded-xl" style={estado === "listo" ? { minHeight: "80vh", background: "#F4F4F4" } : undefined} />
    </MarcoPagoNave>
  );
}
