import { adminNotFoundResponse, requireAdminPlus } from "@/lib/admin-route-guard"
import { invalidResponse } from "@/lib/catalogo-admin"
import { leerEntradaStockPropio } from "@/lib/precios-fuente-http"
import { guardarStockSoloPropio } from "@/lib/precios-fuente-repo"
import { leerTiendasFuente } from "@/lib/precios-fuente-tiendas"
import { NO_STORE, leerJson, respuestaDeError } from "@/lib/precios-online-http"
import { pingShopRevalidarSucursales } from "@/lib/shop-revalidar"

// /api/admin/tiendas/stock-propio (change `tiendas-separadas`, S1). SÓLO superadmin: cualquier
// otro rol recibe el mismo 404 que un id inexistente. Tenant de la sesión, nunca del body.
//  GET   -> { tiendas: [{ cuentaId, cuenta, tienda, principal, stockSoloPropio, sucursalesPropias }] }
//  PATCH { cuentaId, stockSoloPropio } -> guarda el interruptor de la tienda (0117) y avisa al Shop
//         (fan-out a todos los destinos del tenant) para que relea sucursales sin deploy:
//         { ok, tienda, propagado }. Si el aviso no llegó, el cambio igual quedó guardado y el Shop
//         lo toma cuando venza su caché de sucursales.

async function soloSuperadmin(req: Request) {
  const guard = await requireAdminPlus(req)
  if (!guard.ok) return { ok: false as const, response: guard.response }
  if (guard.user.role !== "superadmin") return { ok: false as const, response: adminNotFoundResponse() }
  return guard
}

export async function GET(req: Request) {
  const guard = await soloSuperadmin(req)
  if (!guard.ok) return guard.response
  const tiendas = await leerTiendasFuente(guard.tenantId)
  return Response.json(
    {
      tiendas: tiendas.map((t) => ({
        cuentaId: t.cuentaId,
        cuenta: t.cuenta,
        tienda: t.tienda,
        principal: t.principal,
        stockSoloPropio: t.stockSoloPropio,
        sucursalesPropias: t.sucursalesPropias,
      })),
    },
    { headers: NO_STORE },
  )
}

export async function PATCH(req: Request) {
  const guard = await soloSuperadmin(req)
  if (!guard.ok) return guard.response
  const body = await leerJson(req)
  if (body instanceof Response) return body
  const entrada = leerEntradaStockPropio(body)
  if (!entrada.ok) return invalidResponse(entrada.error, entrada.campo)
  try {
    const tienda = await guardarStockSoloPropio(
      guard.tenantId,
      entrada.valor.cuentaId,
      entrada.valor.stockSoloPropio,
      guard.user.email || guard.user.id,
    )
    const { propagado } = await pingShopRevalidarSucursales(guard.tenantId)
    return Response.json({ ok: true, tienda, propagado }, { headers: NO_STORE })
  } catch (err) {
    return respuestaDeError(err)
  }
}
