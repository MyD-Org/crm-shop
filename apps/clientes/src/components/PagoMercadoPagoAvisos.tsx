import { Alert, Button } from "@myd-org/ui";
import { useRegistro } from "@/components/MarcaProvider";

/** Avisos del formulario de pago de Mercado Pago, con el `Alert` del DS. */

export function AvisoFormularioNoCargo({ onReintentar }: { onReintentar: () => void }) {
  const r = useRegistro();
  return (
    <Alert tone="danger" title="No se pudo cargar el formulario de pago">
      <p>{r("Revise su conexión e inténtelo de nuevo.", "Revisá tu conexión y probá de nuevo.")}</p>
      <Button variant="secondary" className="mt-3" onClick={onReintentar}>
        Reintentar
      </Button>
    </Alert>
  );
}

/**
 * Rechazo del pago: sólo el motivo, sin botón. El formulario de abajo ya quedó listo para otro intento
 * (se remonta al rechazar: el token de Mercado Pago es de un solo uso).
 */
export function AvisoPagoRechazado({ mensaje }: { mensaje: string }) {
  return (
    <Alert tone="danger" title="No se pudo completar el pago">
      <p>{mensaje}</p>
    </Alert>
  );
}

export function AvisoSinConfigurar() {
  const r = useRegistro();
  return (
    <Alert tone="danger">
      {r(
        "No se pudo iniciar el formulario de pago. Recargue la página o elija otro medio de pago.",
        "No se pudo iniciar el formulario de pago. Recargá la página o elegí otro medio de pago.",
      )}
    </Alert>
  );
}
