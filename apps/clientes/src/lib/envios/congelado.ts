/**
 * Envío de un pedido ya creado, para recotizarlo al cambiar el medio de pago: el costo es el CONGELADO, el mismo que
 * usa `POST /api/pedidos/[id]/medio`. Recotizarlo con las tarifas de hoy mostraría un total que ese endpoint rechaza.
 */
import type { PlanEnvio } from "../envio-plan";

export interface EnvioCongelado {
  costo: number;
  /** El pedido congeló un método o transportista: con costo 0 fue gratis; sin método, a coordinar. */
  conMetodo: boolean;
}

/** Puro. `base` = el plan sin métodos ni transportistas. */
export function planCongelado(base: PlanEnvio, c: EnvioCongelado): PlanEnvio {
  if (c.costo <= 0 && !c.conMetodo) return base;
  return {
    ...(c.costo > 0 ? { costoEnvioPara: () => c.costo } : {}),
    envioGratisAplica: false,
    sinUbicar: false,
    evaluar: () => ({ disponible: true, gratis: c.costo <= 0, aCoordinar: false, motivo: null, faltante: 0, costo: c.costo }),
  };
}
