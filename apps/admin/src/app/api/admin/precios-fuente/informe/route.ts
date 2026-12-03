import { requireSeccion } from "@/lib/admin-route-guard"
import { invalidResponse } from "@/lib/catalogo-admin"
import { cuentaDeUrl, MSG_ELIJA_CUENTA } from "@/lib/precios-fuente-http"
import { generarInforme, informeACsv, leerAprobacion } from "@/lib/precios-fuente-informe"
import { aprobacionVigente } from "@/lib/precios-fuente-informe-calc"
import { getDb } from "@/db"
import { NO_STORE, respuestaDeError } from "@/lib/precios-online-http"

// GET /api/admin/precios-fuente/informe?cuentaId=<uuid>&formato=json|csv (change
// `precios-desde-listas-alegra`, E3). Informe de comparación (sólo lectura) de UNA cuenta: lo que
// muestra hoy su tienda contra los precios tomados de Alegra, con la huella a aprobar y la
// aprobación vigente. Con la sección Catálogo (sin ella -> 404); tenant de la sesión.

export const maxDuration = 60

export async function GET(req: Request) {
  const guard = await requireSeccion(req, "catalogo")
  if (!guard.ok) return guard.response
  const cuentaId = cuentaDeUrl(req.url)
  if (!cuentaId) return invalidResponse(MSG_ELIJA_CUENTA, "cuentaId")
  const formato = new URL(req.url).searchParams.get("formato") === "csv" ? "csv" : "json"
  try {
    const informe = await generarInforme(guard.tenantId, cuentaId)
    if (formato === "csv") {
      return new Response(informeACsv(informe), {
        headers: {
          ...NO_STORE,
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="informe-precios-${informe.cuenta.slug.replace(/[^a-z0-9-]/gi, "")}.csv"`,
        },
      })
    }
    const aprobacion = await leerAprobacion(getDb(), guard.tenantId, cuentaId)
    return Response.json(
      { informe, aprobacion: { ...aprobacion, vigente: aprobacionVigente(aprobacion.huella, informe.huella) } },
      { headers: NO_STORE },
    )
  } catch (err) {
    return respuestaDeError(err)
  }
}
