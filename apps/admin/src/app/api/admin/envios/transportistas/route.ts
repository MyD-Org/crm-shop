import { requireSeccion } from "@/lib/admin-route-guard"
import { pingShopRevalidarSucursales } from "@/lib/shop-revalidar"
import { NO_STORE } from "@/lib/sucursales-respuestas"
import { validarTransportista } from "@/lib/transportistas"
import { guardarTransportista, listarTransportistas } from "@/lib/transportistas-repo"
import { errorDeTransportista } from "@/lib/transportistas-respuestas"
import { cuentasConCredenciales } from "@/lib/transportistas-shop"

// GET  /api/admin/envios/transportistas — transportistas dados de alta y qué cuentas tienen credenciales
//      en la tienda (`credenciales: null` = la tienda no contestó).
// POST /api/admin/envios/transportistas — alta (una por transportista y sucursal). Avisa al Shop.
// Sección Envíos; tenant = el del guard.

export async function GET(req: Request) {
  const guard = await requireSeccion(req, "envios")
  if (!guard.ok) return guard.response
  const [transportistas, credenciales] = await Promise.all([listarTransportistas(guard.tenantId), cuentasConCredenciales(guard.tenantId)])
  return Response.json({ transportistas, credenciales }, { headers: NO_STORE })
}

export async function POST(req: Request) {
  const guard = await requireSeccion(req, "envios")
  if (!guard.ok) return guard.response

  const v = validarTransportista(await req.json().catch(() => null))
  if (!v.ok) return errorDeTransportista({ kind: "invalid", campo: v.campo, error: v.error })
  const r = await guardarTransportista(guard.tenantId, null, v.valor)
  if (r.kind !== "ok") return errorDeTransportista(r)

  const { propagado } = await pingShopRevalidarSucursales(guard.tenantId)
  return Response.json({ ok: true, propagado, transportista: r.transportista }, { status: 201, headers: NO_STORE })
}
