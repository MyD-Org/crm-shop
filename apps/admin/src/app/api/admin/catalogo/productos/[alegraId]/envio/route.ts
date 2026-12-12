import { adminNotFoundResponse, requireSeccion } from "@/lib/admin-route-guard"
import { NO_STORE, validacionResponse } from "@/lib/catalogo-admin"
import { origenPesoAlGuardar, validarDatosEnvioManual } from "@/lib/catalogo-datos-envio"
import { guardarDatosEnvio, leerDatosEnvio } from "@/lib/catalogo-datos-envio-repo"
import { detalleProducto } from "@/lib/catalogo-overlay-repo"
import { idDeRuta } from "@/lib/shop-media"

// GET /api/admin/catalogo/productos/[alegraId]/envio — datos de envío del producto (peso y medidas
//     con embalaje, unidad mínima, unidades por caja master). `{ datosEnvio: null }` = sin datos.
// PUT /api/admin/catalogo/productos/[alegraId]/envio — carga manual desde la ficha. Reemplaza la
//     fila entera (lo que no viene queda en null) y la deja `fuente = 'manual'`: la carga de Coresa
//     ya no la pisa. El peso sin cambios conserva su origen (un estimado sigue estimado). 422 si
//     no valida. Responde `{ datosEnvio }` releído.
//
// No se exponen en la tienda: no avisa al Shop ni toca el overlay. Cada variante es un artículo
// físico con su caja, así que también se edita sobre una variante agrupada.
//
// Con la sección "catalogo" (sin ella → 404), como el resto de la ficha. Tenant = el del guard.

interface Params {
  params: Promise<{ alegraId: string }>
}

export async function GET(req: Request, { params }: Params) {
  const guard = await requireSeccion(req, "catalogo")
  if (!guard.ok) return guard.response
  const alegraId = idDeRuta((await params).alegraId)
  if (!(await detalleProducto(guard.tenantId, alegraId))) return adminNotFoundResponse()
  return Response.json({ datosEnvio: await leerDatosEnvio(guard.tenantId, alegraId) }, { headers: NO_STORE })
}

export async function PUT(req: Request, { params }: Params) {
  const guard = await requireSeccion(req, "catalogo")
  if (!guard.ok) return guard.response
  const alegraId = idDeRuta((await params).alegraId)
  if (!(await detalleProducto(guard.tenantId, alegraId))) return adminNotFoundResponse()

  const body = await req.json().catch(() => null)
  const v = validarDatosEnvioManual(body)
  if (!v.ok) return validacionResponse(v.error, v.campo)

  const anterior = await leerDatosEnvio(guard.tenantId, alegraId)
  await guardarDatosEnvio(guard.tenantId, [
    {
      alegraId,
      datos: { ...v.datos, fuente: "manual", pesoOrigen: origenPesoAlGuardar(anterior, v.datos.pesoKg) },
    },
  ])
  return Response.json({ datosEnvio: await leerDatosEnvio(guard.tenantId, alegraId) }, { headers: NO_STORE })
}
