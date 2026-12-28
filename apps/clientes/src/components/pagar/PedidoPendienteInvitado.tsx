"use client";

import { useState } from "react";
import Link from "next/link";
import { Alert, Button, Dialog } from "@myd-org/ui";
import { useRegistro } from "@/components/MarcaProvider";
import { textosPagar } from "@/lib/pagar-textos";

/**
 * Pedido de invitado pendiente de pago en línea, abierto desde el link «Pagar su pedido» del mail
 * (`/pagar/[token]`): pagarlo (al checkout con un token de compra recién acuñado) o cancelarlo, con
 * confirmación. La cancelación la autoriza el MISMO token del link (`POST /api/pagar/cancelar`); el
 * servidor decide y, si no se puede (pago en curso, ya pagado), la respuesta lo explica acá.
 */
export function PedidoPendienteInvitado({ token, pagarHref }: { token: string; pagarHref: string }) {
  const T = textosPagar(useRegistro());
  const [abierto, setAbierto] = useState(false);
  const [cancelando, setCancelando] = useState(false);
  const [cancelado, setCancelado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirmar() {
    setCancelando(true);
    setError(null);
    try {
      const res = await fetch("/api/pagar/cancelar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      if (res.ok) {
        setAbierto(false);
        setCancelado(true);
        return;
      }
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      setError((res.status === 409 || res.status === 429) && json?.error ? json.error : T.errorCancelar);
    } catch {
      setError(T.sinConexion);
    } finally {
      setCancelando(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-contenido flex-1 flex-col items-center justify-center gap-4 px-4 py-20 text-center">
      <h1 className="font-display text-2xl font-medium text-text">
        {cancelado ? T.canceladoTitulo : T.pendienteTitulo}
      </h1>
      <p role={cancelado ? "status" : undefined} className="max-w-md text-sm text-muted">
        {cancelado ? T.cancelado : T.pendiente}
      </p>
      {cancelado ? (
        <Link href="/catalogo">
          <Button variant="outline">{T.verCatalogo}</Button>
        </Link>
      ) : (
        <div className="flex flex-col items-center gap-3 sm:flex-row">
          <Link href={pagarHref} prefetch={false}>
            <Button>{T.pagar}</Button>
          </Link>
          <Button
            variant="outline"
            onClick={() => {
              setError(null);
              setAbierto(true);
            }}
          >
            {T.cancelar}
          </Button>
        </div>
      )}
      <Dialog
        open={abierto}
        onOpenChange={(o) => {
          if (!cancelando) setAbierto(o);
        }}
        title={T.confirmarTitulo}
        description={T.confirmar}
        footer={
          <>
            <Button variant="ghost" onClick={() => setAbierto(false)} disabled={cancelando}>
              {T.volver}
            </Button>
            <Button variant="danger" loading={cancelando} onClick={confirmar}>
              {T.cancelar}
            </Button>
          </>
        }
      >
        {error && <Alert tone="danger">{error}</Alert>}
      </Dialog>
    </main>
  );
}
