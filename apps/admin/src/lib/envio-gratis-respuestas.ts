import type { ResultadoRegla } from "@/lib/envio-gratis-repo"
import { noEncontrado, NO_STORE } from "@/lib/sucursales-respuestas"

// 400 / 404 / 409 de un resultado del repo de reglas de envío gratis que no es `ok`.
export function errorDeResultadoRegla(r: Exclude<ResultadoRegla, { kind: "ok" }>): Response {
  if (r.kind === "not_found") return noEncontrado()
  const status = r.kind === "invalid" ? 400 : 409
  return Response.json({ error: r.error, code: r.kind, campo: r.campo }, { status, headers: NO_STORE })
}
