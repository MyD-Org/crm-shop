import { requireSeccion } from "@/lib/admin-route-guard"
import { guardarConfigMostrador, leerEstadoMostrador, type ResultadoConfig } from "@/lib/mostrador/config-repo"
import { noEncontrado, NO_STORE } from "@/lib/sucursales-respuestas"

// GET/PUT /api/admin/sucursales/[slug]/mostrador — configuración del Mostrador de la sucursal.
// Cuerpo del PUT: { activo, listas: { lista, transferencia_debito?, efectivo?, mayorista? } } (ids
// de listas de Alegra). Sección Sucursales, admin+. Vive acá y no en Mostrador porque sin
// configuración la sección no existe. El Shop no la lee: no hay nada que avisarle.

type Ctx = { params: Promise<{ slug: string }> }

function error(r: Exclude<ResultadoConfig<unknown>, { kind: "ok" }>): Response {
  if (r.kind === "not_found") return noEncontrado()
  const status = r.kind === "invalid" ? 400 : r.kind === "conflict" ? 409 : 502
  const campo = r.kind === "invalid" ? r.campo : undefined
  return Response.json({ error: r.error, code: r.kind, campo }, { status, headers: NO_STORE })
}

export async function GET(req: Request, { params }: Ctx) {
  const guard = await requireSeccion(req, "sucursales", { rolMin: "admin" })
  if (!guard.ok) return guard.response

  const r = await leerEstadoMostrador(guard.tenantId, (await params).slug)
  if (r.kind !== "ok") return error(r)
  return Response.json(r.valor, { headers: NO_STORE })
}

export async function PUT(req: Request, { params }: Ctx) {
  const guard = await requireSeccion(req, "sucursales", { rolMin: "admin" })
  if (!guard.ok) return guard.response

  const body = await req.json().catch(() => null)
  const r = await guardarConfigMostrador(guard.tenantId, (await params).slug, body, guard.user.id)
  if (r.kind !== "ok") return error(r)
  return Response.json({ ok: true, config: r.valor }, { headers: NO_STORE })
}
