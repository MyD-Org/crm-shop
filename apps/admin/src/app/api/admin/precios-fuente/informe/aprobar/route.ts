import { requireSeccion } from "@/lib/admin-route-guard"
import { invalidResponse } from "@/lib/catalogo-admin"
import { leerEntradaAprobar } from "@/lib/precios-fuente-http"
import { aprobarInforme } from "@/lib/precios-fuente-informe"
import { NO_STORE, leerJson, respuestaDeError } from "@/lib/precios-online-http"

// POST /api/admin/precios-fuente/informe/aprobar { cuentaId, huella } (change
// `precios-desde-listas-alegra`, E3). Registra que el usuario aprobó el informe que vio (usuario,
// fecha, huella) y deja historial `fuente_informe_aprobado`. 409 si el resultado ya cambió. No
// cambia ningún precio. Con la sección Catálogo (sin ella -> 404); tenant de la sesión.

export async function POST(req: Request) {
  const guard = await requireSeccion(req, "catalogo")
  if (!guard.ok) return guard.response
  const body = await leerJson(req)
  if (body instanceof Response) return body
  const entrada = leerEntradaAprobar(body)
  if (!entrada.ok) return invalidResponse(entrada.error, entrada.campo)
  try {
    return Response.json({ aprobacion: await aprobarInforme(guard.tenantId, guard.user, entrada.valor) }, { headers: NO_STORE })
  } catch (err) {
    return respuestaDeError(err)
  }
}
