import { after } from "next/server"

/**
 * `after()` que nunca rompe la ruta que lo llama: fuera de un request de Next (tests de
 * integración que invocan el handler directo, scripts) `after` lanza; ahí la alerta simplemente no
 * se programa (la red `revisarPedidosRecientes` la recupera en producción si hiciera falta).
 */
export function despues(fn: () => Promise<void>): void {
  try {
    after(fn)
  } catch {
    // Fuera de un request: no hay a quién avisar.
  }
}
