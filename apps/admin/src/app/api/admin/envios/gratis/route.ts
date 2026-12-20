import { guardarRegla, listarReglas } from "@/lib/envio-gratis-repo"
import { pingShopRevalidarSucursales } from "@/lib/shop-revalidar"
import { requireSeccion } from "@/lib/admin-route-guard"
import { NO_STORE } from "@/lib/sucursales-respuestas"
import { errorDeResultadoRegla } from "@/lib/envio-gratis-respuestas"

// GET  /api/admin/envios/gratis — reglas de envío gratis del tenant (activas o no, con sus destinos).
// POST /api/admin/envios/gratis — crea una regla. Valida en servidor (400, mensajes en usted), 409 si
//      un destino ya está en otra regla. Reescribe la proyección a las columnas viejas y avisa al
//      Shop (best-effort: `propagado`).
// Sección Envíos, como el resto de sus rutas; tenant = el del guard (nunca el del body).

export async function GET(req: Request) {
  const guard = await requireSeccion(req, "envios")
  if (!guard.ok) return guard.response
  return Response.json({ reglas: await listarReglas(guard.tenantId) }, { headers: NO_STORE })
}

export async function POST(req: Request) {
  const guard = await requireSeccion(req, "envios")
  if (!guard.ok) return guard.response

  const body = await req.json().catch(() => null)
  const r = await guardarRegla(guard.tenantId, null, body)
  if (r.kind !== "ok") return errorDeResultadoRegla(r)

  const { propagado } = await pingShopRevalidarSucursales(guard.tenantId)
  return Response.json({ ok: true, propagado, regla: r.regla }, { status: 201, headers: NO_STORE })
}
