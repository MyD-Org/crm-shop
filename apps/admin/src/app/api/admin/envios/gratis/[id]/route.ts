import { activarRegla, borrarRegla, guardarRegla } from "@/lib/envio-gratis-repo"
import { pingShopRevalidarSucursales } from "@/lib/shop-revalidar"
import { requireSeccion } from "@/lib/admin-route-guard"
import { noEncontrado, NO_STORE } from "@/lib/sucursales-respuestas"
import { errorDeResultadoRegla } from "@/lib/envio-gratis-respuestas"

// PUT    /api/admin/envios/gratis/[id] — reemplaza la regla COMPLETA (datos y destinos).
// PATCH  /api/admin/envios/gratis/[id] — { activo }: la activa o desactiva sin tocar sus destinos.
// DELETE /api/admin/envios/gratis/[id] — la borra.
// Una regla de otro tenant responde 404 sin cambios. Cada cambio reescribe la proyección a las
// columnas viejas y avisa al Shop.

type Ctx = { params: Promise<{ id: string }> }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function PUT(req: Request, { params }: Ctx) {
  const guard = await requireSeccion(req, "envios")
  if (!guard.ok) return guard.response

  const { id } = await params
  if (!UUID.test(id)) return noEncontrado()
  const body = await req.json().catch(() => null)
  const r = await guardarRegla(guard.tenantId, id.toLowerCase(), body)
  if (r.kind !== "ok") return errorDeResultadoRegla(r)

  const { propagado } = await pingShopRevalidarSucursales(guard.tenantId)
  return Response.json({ ok: true, propagado, regla: r.regla }, { headers: NO_STORE })
}

export async function PATCH(req: Request, { params }: Ctx) {
  const guard = await requireSeccion(req, "envios")
  if (!guard.ok) return guard.response

  const { id } = await params
  if (!UUID.test(id)) return noEncontrado()
  const body = (await req.json().catch(() => null)) as { activo?: unknown } | null
  if (!body || typeof body.activo !== "boolean") {
    return Response.json({ error: "El valor indicado no es válido.", code: "invalid", campo: "activo" }, { status: 400, headers: NO_STORE })
  }
  const r = await activarRegla(guard.tenantId, id.toLowerCase(), body.activo)
  if (r.kind !== "ok") return errorDeResultadoRegla(r)

  const { propagado } = await pingShopRevalidarSucursales(guard.tenantId)
  return Response.json({ ok: true, propagado, regla: r.regla }, { headers: NO_STORE })
}

export async function DELETE(req: Request, { params }: Ctx) {
  const guard = await requireSeccion(req, "envios")
  if (!guard.ok) return guard.response

  const { id } = await params
  if (!UUID.test(id)) return noEncontrado()
  const r = await borrarRegla(guard.tenantId, id.toLowerCase())
  if (r.kind === "not_found") return noEncontrado()

  const { propagado } = await pingShopRevalidarSucursales(guard.tenantId)
  return Response.json({ ok: true, propagado }, { headers: NO_STORE })
}
