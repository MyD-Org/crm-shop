import { requireSeccion } from "@/lib/admin-route-guard"
import { pingShopRevalidarSucursales } from "@/lib/shop-revalidar"
import { NO_STORE, noEncontrado } from "@/lib/sucursales-respuestas"
import { validarTransportista } from "@/lib/transportistas"
import { eliminarTransportista, guardarTransportista } from "@/lib/transportistas-repo"
import { errorDeTransportista } from "@/lib/transportistas-respuestas"

// PUT    /api/admin/envios/transportistas/[id] — reemplaza la configuración (no el transportista ni la sucursal).
// DELETE /api/admin/envios/transportistas/[id] — sólo si está inactivo (409).
// Uno de otro tenant responde 404 sin cambios. Avisa al Shop.

type Ctx = { params: Promise<{ id: string }> }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function PUT(req: Request, { params }: Ctx) {
  const guard = await requireSeccion(req, "envios")
  if (!guard.ok) return guard.response
  const { id } = await params
  if (!UUID.test(id)) return noEncontrado()

  const v = validarTransportista(await req.json().catch(() => null))
  if (!v.ok) return errorDeTransportista({ kind: "invalid", campo: v.campo, error: v.error })
  const r = await guardarTransportista(guard.tenantId, id.toLowerCase(), v.valor)
  if (r.kind !== "ok") return errorDeTransportista(r)

  const { propagado } = await pingShopRevalidarSucursales(guard.tenantId)
  return Response.json({ ok: true, propagado, transportista: r.transportista }, { headers: NO_STORE })
}

export async function DELETE(req: Request, { params }: Ctx) {
  const guard = await requireSeccion(req, "envios")
  if (!guard.ok) return guard.response
  const { id } = await params
  if (!UUID.test(id)) return noEncontrado()

  const r = await eliminarTransportista(guard.tenantId, id.toLowerCase())
  if (r.kind !== "ok") return errorDeTransportista(r)
  const { propagado } = await pingShopRevalidarSucursales(guard.tenantId)
  return Response.json({ ok: true, propagado }, { headers: NO_STORE })
}
