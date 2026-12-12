"use client";

import { Badge, Card } from "@myd-org/ui";
import { useRegistro } from "@/components/MarcaProvider";
import { documentoEnLinea } from "@/lib/facturacion";

/**
 * Cuenta de cliente vinculada (Mis datos, estado `vinculado`).
 *
 * "Cuenta de cliente" y no "cuenta corriente" a propósito: en Alegra también
 * hay clientes de CONTADO, con historial y facturas.
 *
 * Sin vincular no se muestra nada en su lugar: al cliente de la tienda no se
 * le ofrece vincular.
 */
export function CuentaClienteCard({ razonSocialVinculada, cuit }: { razonSocialVinculada: string; cuit?: string }) {
  const r = useRegistro();
  return (
    <Card title={r("Su cuenta de cliente", "Tu cuenta de cliente")} action={<Badge tone="success">Vinculada</Badge>}>
      <p className="text-sm text-muted">
        {r("Su usuario está vinculado a", "Tu usuario está vinculado a")} <span className="font-medium text-text">{razonSocialVinculada}</span>
        {cuit ? ` (${documentoEnLinea(cuit)})` : ""}.
      </p>
    </Card>
  );
}
