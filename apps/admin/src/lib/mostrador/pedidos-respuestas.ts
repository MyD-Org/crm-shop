import { noEncontrado, NO_STORE } from "@/lib/sucursales-respuestas"
import type { ResultadoPedido } from "./pedidos-repo"

export const pedidoInvalido = () =>
  Response.json({ error: "Los datos del pedido no son válidos.", code: "invalid" }, { status: 400, headers: NO_STORE })

const CONFLICTO = {
  productos: "Hay productos que ya no se pueden vender o no tienen precio.",
  cliente: "Ese cliente ya no está disponible. Elija otro o quítelo del pedido.",
  sin_precio: "Hay productos sin precio en la lista elegida.",
  conflicto: "Otra persona cambió este pedido. Revíselo antes de continuar.",
}

export function respuestaPedido(r: ResultadoPedido, status = 200): Response {
  if (r.kind === "ok") return Response.json(r.pedido, { status, headers: NO_STORE })
  if (r.kind === "not_found") return noEncontrado()
  const faltan = r.kind === "productos" ? r.faltan : undefined
  return Response.json({ error: CONFLICTO[r.kind], code: r.kind, faltan }, { status: 409, headers: NO_STORE })
}
