import { adminNotFoundResponse, requireSeccion } from "@/lib/admin-route-guard"
import { NO_STORE } from "@/lib/precios-online-http"
import { lecturasPorCuenta, traerPreciosTramo } from "@/lib/precios-fuente-traer"
import { getTenantByIdFromDb } from "@/lib/tenants"

// /api/admin/precios-fuente/traer (change `precios-desde-listas-alegra`, E3): "Traer precios de
// Alegra ahora". Misma corrida por tramos que "Sincronizar con Alegra" (lib/alegra-sync-tenant.ts):
// el botón vuelve a llamar mientras `continuar` sea true. 409 si ya hay una lectura en curso.
// Con la sección Catálogo (sin ella -> 404); tenant de la sesión.
//  POST -> un tramo: { ok, continuar, progreso } o, al terminar, { ok, continuar: false, cuentas }.
//  GET  -> última lectura completa por cuenta.

export const maxDuration = 300

export async function POST(req: Request) {
  const guard = await requireSeccion(req, "catalogo")
  if (!guard.ok) return guard.response
  const tenant = await getTenantByIdFromDb(guard.tenantId)
  if (!tenant) return adminNotFoundResponse()
  const r = await traerPreciosTramo(tenant)
  return Response.json(r.cuerpo, { status: r.status, headers: NO_STORE })
}

export async function GET(req: Request) {
  const guard = await requireSeccion(req, "catalogo")
  if (!guard.ok) return guard.response
  return Response.json({ cuentas: await lecturasPorCuenta(guard.tenantId) }, { headers: NO_STORE })
}
