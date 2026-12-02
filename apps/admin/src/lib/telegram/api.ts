// Cliente mínimo de la Bot API de Telegram (https://core.telegram.org/bots/api). Nunca lanza:
// devuelve un resultado que la entrega sabe interpretar. El token va en la URL de la API y por eso
// jamás se loguea una URL ni un error crudo de fetch.

const BASE = "https://api.telegram.org"
const TIMEOUT_MS = 8_000

export type ResultadoEnvio =
  | { ok: true }
  | { ok: false; motivo: "bloqueado" | "rate_limit" | "red" | "otro"; reintentarEnS?: number }

/** Escape para `parse_mode: "HTML"`: todo texto variable pasa por acá. */
export function escaparHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
}

async function llamar(
  token: string,
  metodo: string,
  cuerpo: unknown,
  fetchImpl: typeof fetch,
): Promise<{ status: number; json: Record<string, unknown> } | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const res = await fetchImpl(`${BASE}/bot${token}/${metodo}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(cuerpo),
      signal: controller.signal,
    })
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
    return { status: res.status, json }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

export async function enviarMensaje(
  token: string,
  chatId: number | string,
  html: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ResultadoEnvio> {
  const r = await llamar(
    token,
    "sendMessage",
    { chat_id: chatId, text: html, parse_mode: "HTML", disable_web_page_preview: true },
    fetchImpl,
  )
  if (!r) return { ok: false, motivo: "red" }
  if (r.status === 200 && r.json.ok === true) return { ok: true }
  const descripcion = typeof r.json.description === "string" ? r.json.description.toLowerCase() : ""
  if (r.status === 403 || (r.status === 400 && descripcion.includes("chat not found"))) {
    return { ok: false, motivo: "bloqueado" }
  }
  if (r.status === 429) {
    const params = r.json.parameters as { retry_after?: unknown } | undefined
    const s = typeof params?.retry_after === "number" ? params.retry_after : undefined
    return { ok: false, motivo: "rate_limit", ...(s !== undefined ? { reintentarEnS: s } : {}) }
  }
  if (r.status >= 500) return { ok: false, motivo: "red" }
  return { ok: false, motivo: "otro" }
}

/** Apunta el bot a la ruta del CRM. `secreto` vuelve en el header X-Telegram-Bot-Api-Secret-Token. */
export async function registrarWebhook(
  token: string,
  url: string,
  secreto: string,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const r = await llamar(
    token,
    "setWebhook",
    { url, secret_token: secreto, allowed_updates: ["message", "my_chat_member"] },
    fetchImpl,
  )
  return r?.status === 200 && r.json.ok === true
}

/** Username del bot (sin "@"), o null si el token no sirve. */
export async function usernameDelBot(token: string, fetchImpl: typeof fetch = fetch): Promise<string | null> {
  const r = await llamar(token, "getMe", {}, fetchImpl)
  const u = (r?.json.result as { username?: unknown } | undefined)?.username
  return r?.status === 200 && typeof u === "string" ? u : null
}
