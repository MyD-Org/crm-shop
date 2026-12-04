import { requireSeccion } from "@/lib/admin-route-guard"
import { invalidResponse } from "@/lib/catalogo-admin"
import { cuentaDeUrl, leerEntradaModo } from "@/lib/precios-fuente-http"
import { cambiarModo, estadoFuentePorCuenta, requisitosActivacion } from "@/lib/precios-fuente-modo"
import { NO_STORE, leerJson, respuestaDeError } from "@/lib/precios-online-http"

// /api/admin/precios-fuente/modo (change `precios-desde-listas-alegra`, E3). Con la sección
// Catálogo (sin ella -> 404); tenant de la sesión, nunca del body.
//  GET              -> estado por cuenta (modo, alerta, última lectura completa, aprobación) y
//                      cantidad de costos retenidos.
//  GET ?cuentaId=   -> requisitos para pasar esa cuenta a `alegra` (`faltantes`, vacío = se puede)
//                      y costos retenidos.
//  POST { cuentaId, modo, confirmar: true } -> cambia el modo. `alegra`: con la sombra ya completa
//                      (por tramos, /sombra), valida, compara la huella aprobada y cambia en una
//                      transacción corta (409 con `faltantes` si falta algo, 409 `informe_cambio`
//                      si la huella cambió); después avisa al Shop. `calculo`: sin requisitos.

export const maxDuration = 60

export async function GET(req: Request) {
  const guard = await requireSeccion(req, "catalogo")
  if (!guard.ok) return guard.response
  const cuentaId = cuentaDeUrl(req.url)
  try {
    if (cuentaId) return Response.json(await requisitosActivacion(guard.tenantId, cuentaId), { headers: NO_STORE })
    return Response.json(await estadoFuentePorCuenta(guard.tenantId), { headers: NO_STORE })
  } catch (err) {
    return respuestaDeError(err)
  }
}

export async function POST(req: Request) {
  const guard = await requireSeccion(req, "catalogo")
  if (!guard.ok) return guard.response
  const body = await leerJson(req)
  if (body instanceof Response) return body
  const entrada = leerEntradaModo(body)
  if (!entrada.ok) return invalidResponse(entrada.error, entrada.campo)
  try {
    return Response.json(await cambiarModo(guard.tenantId, guard.user, entrada.valor), { headers: NO_STORE })
  } catch (err) {
    return respuestaDeError(err)
  }
}
