import { guardarEnvio, leerEnvio } from "@/lib/reglas-venta-repo"
import { requireSeccion } from "@/lib/admin-route-guard"
import { NO_STORE } from "@/lib/sucursales-respuestas"
import { pingShopRevalidarSucursales } from "@/lib/shop-revalidar"

// GET /api/admin/envios — configuración de envío del tenant: `{ domicilioActivo }` (default activo
// si todavía no hay fila).
// PUT /api/admin/envios — guarda SÓLO el interruptor de domicilio. Los campos del envío gratis viejo
// que traiga el cuerpo se ignoran: el envío gratis se configura por reglas en
// /api/admin/envios/gratis (change `envio-gratis-por-zona`). Rige para los pedidos NUEVOS. Tras
// persistir se avisa al Shop (best-effort): la respuesta trae `propagado`.
// Sección Envíos (`requireSeccion`, como la página);
// tenant = el del guard.

export async function GET(req: Request) {
  const guard = await requireSeccion(req, "envios")
  if (!guard.ok) return guard.response
  return Response.json({ envio: await leerEnvio(guard.tenantId) }, { headers: NO_STORE })
}

export async function PUT(req: Request) {
  const guard = await requireSeccion(req, "envios")
  if (!guard.ok) return guard.response

  const body = await req.json().catch(() => null)
  const r = await guardarEnvio(guard.tenantId, body)
  if (r.kind === "invalid") {
    return Response.json({ error: r.error, code: "invalid", campo: r.campo }, { status: 400, headers: NO_STORE })
  }

  const { propagado } = await pingShopRevalidarSucursales(guard.tenantId)
  return Response.json({ ok: true, propagado, envio: r.envio }, { headers: NO_STORE })
}
