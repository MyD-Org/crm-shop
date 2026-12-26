// Qué sucursal consultan las rutas de lectura del Mostrador.

import { noEncontrado, NO_STORE } from "@/lib/sucursales-respuestas"
import { configsActivas, type ConfigActiva } from "./config-repo"

export type SucursalMostrador = { ok: true; config: ConfigActiva } | { ok: false; response: Response }

/**
 * Con una sola sucursal activa la elige el servidor; con más, `?sucursal=` es obligatorio. El
 * tenant es el del guard (`requireSeccion(req, "mostrador")`, que ya exige el módulo habilitado).
 */
export async function sucursalMostrador(req: Request, tenantId: string): Promise<SucursalMostrador> {
  const activas = await configsActivas(tenantId)
  const pedida = new URL(req.url).searchParams.get("sucursal")
  if (pedida === null && activas.length > 1) {
    return {
      ok: false,
      response: Response.json(
        { error: "Seleccione la sucursal.", code: "sucursal_requerida", sucursales: activas.map((c) => c.sucursal) },
        { status: 400, headers: NO_STORE },
      ),
    }
  }
  const config = pedida === null ? activas[0] : activas.find((c) => c.sucursal === pedida)
  return config ? { ok: true, config } : { ok: false, response: noEncontrado() }
}
