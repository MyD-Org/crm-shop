/**
 * ¿El Mostrador existe para este tenant? Flag (lib/flags.ts) Y una configuración activa y vigente
 * (`mostrador_config`, el interruptor sin deploy). Sólo se lee en el server. Falla cerrado.
 */
import { mostradorFlag } from "@/lib/flags"
import { hayConfigActiva } from "@/lib/mostrador/config-repo"

export async function mostradorHabilitado(tenantId: string): Promise<boolean> {
  try {
    if ((await mostradorFlag()) !== true) return false
    return await hayConfigActiva(tenantId)
  } catch {
    return false
  }
}
