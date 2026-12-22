import { NO_STORE, noEncontrado } from "@/lib/sucursales-respuestas"

/** 400 validación, 409 conflicto, 404 inexistente o de otro tenant. */
export function errorDeTransportista(
  r: { kind: "invalid" | "conflict"; campo?: string; error: string } | { kind: "not_found" },
): Response {
  if (r.kind === "not_found") return noEncontrado()
  return Response.json({ error: r.error, code: r.kind, campo: r.campo }, { status: r.kind === "invalid" ? 400 : 409, headers: NO_STORE })
}
