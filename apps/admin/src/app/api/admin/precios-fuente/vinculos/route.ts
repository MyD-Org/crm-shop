import { requireSeccion } from "@/lib/admin-route-guard"
import { invalidResponse } from "@/lib/catalogo-admin"
import { leerEntradaSitio, leerEntradaVinculo } from "@/lib/precios-fuente-http"
import { guardarSitioCuenta, guardarVinculo, leerEstadoFuente } from "@/lib/precios-fuente-repo"
import { NO_STORE, leerJson, respuestaDeError } from "@/lib/precios-online-http"

// /api/admin/precios-fuente/vinculos (change `precios-desde-listas-alegra`, E1). Con la sección
// Catálogo, donde vive la solapa Listas (requireSeccion: sin ella -> 404). Tenant = el de la sesión, nunca del body.
//  GET   -> cuentas (principal + secundarias activas) con modo y sitio, vínculos y listas de Alegra
//           de cada cuenta.
//  POST  { listaId, cuentaId, alegraPriceListId | null } -> guarda o quita el vínculo de una lista
//           web con una lista de Alegra de ESA cuenta. No cambia ningún precio mostrado.
//  PATCH { cuentaId, sitioOrigen } -> sitio guardado de la cuenta: sólo el RESPALDO de la deducción
//           (`resolverSitiosDeCuentas`, paso c). Sin pantalla: el sitio se deduce de las tiendas del tenant.

export async function GET(req: Request) {
  const guard = await requireSeccion(req, "catalogo")
  if (!guard.ok) return guard.response
  return Response.json(await leerEstadoFuente(guard.tenantId), { headers: NO_STORE })
}

export async function POST(req: Request) {
  const guard = await requireSeccion(req, "catalogo")
  if (!guard.ok) return guard.response
  const body = await leerJson(req)
  if (body instanceof Response) return body
  const entrada = leerEntradaVinculo(body)
  if (!entrada.ok) return invalidResponse(entrada.error, entrada.campo)
  try {
    const vinculo = await guardarVinculo(guard.tenantId, guard.user, entrada.valor)
    return Response.json({ vinculo }, { headers: NO_STORE })
  } catch (err) {
    return respuestaDeError(err)
  }
}

export async function PATCH(req: Request) {
  const guard = await requireSeccion(req, "catalogo")
  if (!guard.ok) return guard.response
  const body = await leerJson(req)
  if (body instanceof Response) return body
  const entrada = leerEntradaSitio(body)
  if (!entrada.ok) return invalidResponse(entrada.error, entrada.campo)
  try {
    return Response.json(await guardarSitioCuenta(guard.tenantId, guard.user, entrada.valor), { headers: NO_STORE })
  } catch (err) {
    return respuestaDeError(err)
  }
}
