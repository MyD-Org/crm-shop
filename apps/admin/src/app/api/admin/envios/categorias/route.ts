import { requireSeccion } from "@/lib/admin-route-guard"
import { validarValoresTipicos } from "@/lib/categoria-datos-envio"
import { guardarValoresTipicos, listarValoresTipicos } from "@/lib/categoria-datos-envio-repo"
import { NO_STORE, noEncontrado } from "@/lib/sucursales-respuestas"

// GET /api/admin/envios/categorias — categorías de la tienda con su peso y medidas típicos.
// PUT /api/admin/envios/categorias — { categoriaId, valores }: guarda el valor propio de una categoría;
//     `valores: null` lo borra (vuelve a heredar de la categoría superior). 404 si es de otro tenant.
// El Shop los lee sin caché al cotizar: no hace falta avisarle. Sección Envíos; tenant = el del guard.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET(req: Request) {
  const guard = await requireSeccion(req, "envios")
  if (!guard.ok) return guard.response
  return Response.json({ categorias: await listarValoresTipicos(guard.tenantId) }, { headers: NO_STORE })
}

export async function PUT(req: Request) {
  const guard = await requireSeccion(req, "envios")
  if (!guard.ok) return guard.response

  const body = (await req.json().catch(() => null)) as { categoriaId?: unknown; valores?: unknown } | null
  if (typeof body?.categoriaId !== "string" || !UUID.test(body.categoriaId)) return noEncontrado()
  // `undefined` no es "borrar": un cuerpo mal armado no puede eliminar un valor cargado.
  if (body.valores === undefined) {
    return Response.json({ error: "Los datos enviados no son válidos.", code: "invalid", campo: "body" }, { status: 400, headers: NO_STORE })
  }
  let valores = null
  if (body.valores !== null) {
    const v = validarValoresTipicos(body.valores)
    if (!v.ok) return Response.json({ error: v.error, code: "invalid", campo: v.campo }, { status: 400, headers: NO_STORE })
    valores = v.valores
  }
  if (!(await guardarValoresTipicos(guard.tenantId, body.categoriaId.toLowerCase(), valores))) return noEncontrado()
  return Response.json({ categorias: await listarValoresTipicos(guard.tenantId) }, { headers: NO_STORE })
}
