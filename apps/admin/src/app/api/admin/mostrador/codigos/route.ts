import { after } from "next/server"
import { requireSeccion } from "@/lib/admin-route-guard"
import { codigoAsociable } from "@/lib/mostrador/barras"
import { validarEntradaAsociar } from "@/lib/mostrador/codigos"
import { enviarCodigosPendientes } from "@/lib/mostrador/codigos-alegra"
import { asociarCodigo, leerAsociacion } from "@/lib/mostrador/codigos-repo"
import { sucursalMostrador } from "@/lib/mostrador/contexto"
import { NO_STORE } from "@/lib/sucursales-respuestas"

// /api/admin/mostrador/codigos?sucursal= — GET ?c=: quién asoció ese código y cómo quedó en Alegra.
// POST { id, codigo, producto, desde }: el código pasa a ser de `producto` (null: de ninguno).
// `desde` es el producto que abría al escanearlo (null: ninguno). Queda guardado al responder; a
// Alegra se lleva después.

export const maxDuration = 60

const ERROR = {
  producto: "Ese producto ya no está a la venta en la sucursal.",
  en_uso: "Otra persona cambió este código recién. Vuelva a escanearlo.",
}

export async function GET(req: Request) {
  const guard = await requireSeccion(req, "mostrador")
  if (!guard.ok) return guard.response
  const sucursal = await sucursalMostrador(req, guard.tenantId)
  if (!sucursal.ok) return sucursal.response
  const codigo = codigoAsociable(new URL(req.url).searchParams.get("c") ?? "")?.codigo
  const asociacion = codigo ? await leerAsociacion(guard.tenantId, sucursal.config, codigo) : null
  return Response.json({ asociacion }, { headers: NO_STORE })
}

export async function POST(req: Request) {
  const guard = await requireSeccion(req, "mostrador")
  if (!guard.ok) return guard.response
  const sucursal = await sucursalMostrador(req, guard.tenantId)
  if (!sucursal.ok) return sucursal.response

  const entrada = validarEntradaAsociar(await req.json().catch(() => null))
  if (!entrada) {
    return Response.json({ error: "Los datos del código no son válidos.", code: "invalid" }, { status: 400, headers: NO_STORE })
  }
  const { tenantId } = guard
  const { cuentaId } = sucursal.config
  const r = await asociarCodigo(tenantId, sucursal.config, entrada, guard.user.id)
  if (r.kind !== "ok") return Response.json({ error: ERROR[r.kind], code: r.kind }, { status: 409, headers: NO_STORE })
  after(() => enviarCodigosPendientes(tenantId, cuentaId))
  return Response.json({ ok: true }, { headers: NO_STORE })
}
