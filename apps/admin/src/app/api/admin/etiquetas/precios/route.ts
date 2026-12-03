import { requireSeccion } from "@/lib/admin-route-guard"
import { NO_STORE } from "@/lib/catalogo-admin"
import { DESTINO_PRINCIPAL, MAX_IDS_PRECIOS, preciosEtiquetasDelShop } from "@/lib/etiquetas-precios-shop"

// POST /api/admin/etiquetas/precios — body { ids: string[], destino?: string } (alegraIds de la lista
//   de impresión; `destino` = etiqueta de la tienda elegida, "principal" por defecto)
//   → { precios: { [alegraId]: { precioLista, precioMedio: { nombre, rotulo, precio } | null } } }
// Los precios son los de la card del catálogo del Shop de ESA tienda (ver lib/etiquetas-precios-shop.ts):
// la etiqueta se valida contra la configuración del tenant y se usa el secreto de ese destino. Una
// tienda desconocida → 400; si su Shop falla → error, nunca los precios de otra tienda.
// Con la sección (requireSeccion: sin sesión → 401, sin la sección → 404). Tenant = el del guard, siempre.

const ID_RE = /^(?:\d+|[a-z][a-z0-9-]{1,11}:\d+)$/

const error = (mensaje: string, status: number) => Response.json({ error: mensaje }, { status, headers: NO_STORE })

export async function POST(req: Request) {
  const guard = await requireSeccion(req, "etiquetas")
  if (!guard.ok) return guard.response

  let cuerpo: unknown
  try {
    cuerpo = await req.json()
  } catch {
    return error("La solicitud no es válida.", 400)
  }
  const crudos = (cuerpo as { ids?: unknown } | null)?.ids
  const destino = (cuerpo as { destino?: unknown } | null)?.destino ?? DESTINO_PRINCIPAL
  if (!Array.isArray(crudos) || crudos.length > MAX_IDS_PRECIOS) {
    return error(`Indique hasta ${MAX_IDS_PRECIOS} productos.`, 400)
  }
  const ids = [...new Set(crudos.filter((x): x is string => typeof x === "string" && ID_RE.test(x)))]

  if (typeof destino !== "string") return error("Seleccione una tienda válida.", 400)

  const r = await preciosEtiquetasDelShop(guard.tenantId, ids, destino)
  if (!r.ok) {
    if (r.motivo === "destino-invalido") return error("Seleccione una tienda válida.", 400)
    return r.motivo === "sin-shop"
      ? error("La tienda elegida no tiene una tienda web configurada; no se pueden obtener los precios.", 409)
      : error("No se pudieron obtener los precios de la tienda web elegida. Inténtelo nuevamente.", 502)
  }
  return Response.json({ precios: r.precios }, { headers: NO_STORE })
}
