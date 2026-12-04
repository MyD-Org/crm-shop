import { requireSeccion } from "@/lib/admin-route-guard"
import { avanzarSombra, estadoSombra } from "@/lib/precios-alegra-sombra"
import { NO_STORE } from "@/lib/precios-online-http"

// /api/admin/precios-fuente/sombra (0114): recálculo POR TRAMOS de los precios tomados de Alegra
// de cada cuenta configurada (la "sombra"). Guardar un vínculo, cerrar una sync o recalcular todo
// el tenant sólo la deja pendiente; el panel de Listas llama acá mientras `continuar` sea true y
// muestra «Preparando precios de Alegra… N de M». Cada lote corre en su transacción corta: los
// recálculos de los webhooks pasan entre lotes. Con la sección Catálogo (sin ella -> 404); tenant
// de la sesión.
//  POST -> un tramo (~20 s): { continuar, cuentas: [{ cuentaId, pendiente, procesados, total, ... }] }
//  GET  -> el estado, sin recalcular.

export const maxDuration = 60

export async function POST(req: Request) {
  const guard = await requireSeccion(req, "catalogo")
  if (!guard.ok) return guard.response
  const r = await avanzarSombra(guard.tenantId)
  return Response.json({ continuar: r.continuar, cuentas: r.cuentas }, { headers: NO_STORE })
}

export async function GET(req: Request) {
  const guard = await requireSeccion(req, "catalogo")
  if (!guard.ok) return guard.response
  const cuentas = await estadoSombra(guard.tenantId)
  return Response.json({ continuar: cuentas.some((c) => c.pendiente && !c.alerta), cuentas }, { headers: NO_STORE })
}
