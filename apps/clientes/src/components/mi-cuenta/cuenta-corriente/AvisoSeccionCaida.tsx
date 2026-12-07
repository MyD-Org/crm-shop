import { Alert } from "@myd-org/ui";
import { elegirRegistro, type Registro } from "@/lib/registro";

/** Lo que no se pudo obtener, con el trato de la marca (`lib/registro.ts`). */
const QUE = {
  facturas: { usted: "sus facturas", vos: "tus facturas" },
  saldo: { usted: "su saldo", vos: "tu saldo" },
  pagos: { usted: "sus pagos", vos: "tus pagos" },
  presupuestos: { usted: "sus presupuestos", vos: "tus presupuestos" },
  avisos: { usted: "sus avisos", vos: "tus avisos" },
  condiciones: { usted: "sus condiciones comerciales", vos: "tus condiciones comerciales" },
} as const;

export type SeccionCaida = keyof typeof QUE;

/**
 * Una sección caída y una vacía no pueden verse igual: sin este aviso, el
 * cliente lee "Todavía no tiene facturas" y cree que se le perdieron. El resto
 * de Mi cuenta sigue andando. Server-safe: el trato llega por prop (`registro`),
 * no por contexto.
 */
export function AvisoSeccionCaida({ que, registro }: { que: SeccionCaida; registro: Registro }) {
  return (
    <Alert tone="warning">
      {elegirRegistro(
        registro,
        `No pudimos obtener ${QUE[que].usted}. Inténtelo de nuevo en unos minutos.`,
        `No pudimos obtener ${QUE[que].vos}. Probá de nuevo en unos minutos.`,
      )}
    </Alert>
  );
}
