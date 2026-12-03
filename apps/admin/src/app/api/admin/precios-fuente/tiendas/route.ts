import { requireSeccion } from "@/lib/admin-route-guard"
import { NO_STORE } from "@/lib/catalogo-admin"
import { leerTiendasFuente, resumirFuente } from "@/lib/precios-fuente-tiendas"

// GET /api/admin/precios-fuente/tiendas (change `precios-desde-listas-alegra`, E6) — de qué cuenta
// de Alegra salen los precios de cada tienda:
//   { tiendas: [{ cuentaId, cuenta, cuentaNombre, tienda, principal, modo, sitioOrigen }],
//     avisos: ["Los precios de <tienda> salen de Alegra <cuenta>."], tiendasCalculo: [...],
//     calculoBloqueado }
// Lo leen los avisos de Catálogo (precios, campañas) y de Pagos y cuotas (medios). Sólo lectura.
// Con Catálogo o Pagos y cuotas (sin ninguna -> 404). Tenant de la sesión.

export async function GET(req: Request) {
  const guard = await requireSeccion(req, ["catalogo", "cuotas"])
  if (!guard.ok) return guard.response
  try {
    return Response.json(resumirFuente(await leerTiendasFuente(guard.tenantId)), { headers: NO_STORE })
  } catch (e) {
    console.error("[precios-fuente/tiendas] error:", e instanceof Error ? e.message : "error")
    return Response.json({ error: "No se pudo leer la fuente de precios de las tiendas. Inténtelo nuevamente." }, { status: 500, headers: NO_STORE })
  }
}
