"use client";

import { fetchConToken } from "@/lib/invitado-token-cliente";

import { useEffect, useRef, useState } from "react";
import { Alert, Button } from "@myd-org/ui";
import { IconoSalida } from "./PagoIconos";
import { useMarca } from "@/components/MarcaProvider";
import { textosDe } from "@/lib/registro";

/**
 * Pagar con la cuenta de Mercado Pago (sólo dinero disponible: la preferencia excluye las tarjetas): el contenido de esa
 * opción en "¿Cómo quiere pagar?". Se lleva al comprador al sitio de Mercado Pago y vuelve a
 * `/checkout?pedido=<id>` al terminar (ver `/api/pagos/mercadopago/preferencia`). El botón dice a dónde
 * va, cosa que el Brick no permite.
 */
export function PagoCuentaMercadoPago({
  pedidoId,
  antesDeIr,
  irAlMontar = false,
}: {
  pedidoId: string;
  /** Deja el pedido listo para este cobro (en 1 pago); devuelve el error a mostrar, o null. */
  antesDeIr?: () => Promise<string | null>;
  /**
   * El comprador ya eligió "Mercado Pago" en el paso Pago: se lo lleva sin esperar el clic. Una sola
   * vez por montaje; si falla, queda el botón con el error.
   */
  irAlMontar?: boolean;
}) {
  const r = textosDe(useMarca().registro);
  const [yendo, setYendo] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Volver con "atrás" desde Mercado Pago restaura la página de la memoria del navegador (bfcache) con
  // el botón todavía en "Abriendo Mercado Pago…": se lo devuelve a su estado.
  useEffect(() => {
    const alVolver = (e: PageTransitionEvent) => {
      if (e.persisted) setYendo(false);
    };
    window.addEventListener("pageshow", alVolver);
    return () => window.removeEventListener("pageshow", alVolver);
  }, []);

  async function irAMercadoPago() {
    setYendo(true);
    setError(null);
    const errorAntes = antesDeIr ? await antesDeIr() : null;
    if (errorAntes) {
      setError(errorAntes);
      setYendo(false);
      return;
    }
    try {
      const res = await fetchConToken("/api/pagos/mercadopago/preferencia", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pedidoId }),
        signal: AbortSignal.timeout(15_000),
      });
      const json = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !json.url) {
        setError(json.error ?? r("No pudimos abrir Mercado Pago. Inténtelo de nuevo o pague con tarjeta.", "No pudimos abrir Mercado Pago. Probá de nuevo o pagá con tarjeta."));
        setYendo(false);
        return;
      }
      // Sigue "yendo" hasta que el navegador cambie de página.
      window.location.assign(json.url);
    } catch {
      setError(r("No pudimos conectarnos. Revise su conexión e inténtelo de nuevo.", "No pudimos conectarnos. Revisá tu conexión y probá de nuevo."));
      setYendo(false);
    }
  }

  // Después de `irAMercadoPago`: el efecto la llama al montar (y usa el trato de la marca).
  const yaFue = useRef(false);
  useEffect(() => {
    if (!irAlMontar || yaFue.current) return;
    yaFue.current = true;
    void irAMercadoPago();
    // Sólo al montar: `irAMercadoPago` cambia en cada render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [irAlMontar]);

  return (
    <div className="flex flex-col gap-4">
      <p className="flex items-start gap-2 text-sm text-muted">
        <IconoSalida />
        <span>
          {r(
            "Lo llevamos a Mercado Pago para completar el pago. Al terminar, vuelve a esta página con su pedido.",
            "Te llevamos a Mercado Pago para completar el pago. Al terminar, volvés a esta página con tu pedido.",
          )}
        </span>
      </p>
      {error && <Alert tone="danger">{error}</Alert>}
      <Button onClick={irAMercadoPago} loading={yendo} disabled={yendo}>
        {yendo ? "Abriendo Mercado Pago…" : "Ir a Mercado Pago"}
      </Button>
    </div>
  );
}
