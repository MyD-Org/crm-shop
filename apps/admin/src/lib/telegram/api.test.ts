import { describe, expect, it, vi } from "vitest"
import { enviarMensaje, escaparHtml, registrarWebhook } from "./api"

function respuesta(status: number, cuerpo: unknown) {
  return new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } })
}

describe("escaparHtml", () => {
  it("escapa &, < y >", () => {
    expect(escaparHtml("<b>&</b>")).toBe("&lt;b&gt;&amp;&lt;/b&gt;")
  })
})

describe("enviarMensaje", () => {
  it("ok con 200 y manda HTML sin vista previa", async () => {
    const f = vi.fn(async () => respuesta(200, { ok: true, result: {} }))
    expect(await enviarMensaje("T", -100, "<b>hola</b>", f)).toEqual({ ok: true })
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe("https://api.telegram.org/botT/sendMessage")
    const cuerpo = JSON.parse(String(init.body))
    expect(cuerpo).toMatchObject({ chat_id: -100, text: "<b>hola</b>", parse_mode: "HTML", disable_web_page_preview: true })
  })

  it("403 es bloqueado", async () => {
    const f = vi.fn(async () => respuesta(403, { ok: false, description: "Forbidden: bot was kicked" }))
    expect(await enviarMensaje("T", 1, "x", f)).toEqual({ ok: false, motivo: "bloqueado" })
  })

  it("400 chat not found es bloqueado", async () => {
    const f = vi.fn(async () => respuesta(400, { ok: false, description: "Bad Request: chat not found" }))
    expect(await enviarMensaje("T", 1, "x", f)).toEqual({ ok: false, motivo: "bloqueado" })
  })

  it("429 trae el retry_after", async () => {
    const f = vi.fn(async () => respuesta(429, { ok: false, parameters: { retry_after: 7 } }))
    expect(await enviarMensaje("T", 1, "x", f)).toEqual({ ok: false, motivo: "rate_limit", reintentarEnS: 7 })
  })

  it("un error de red no lanza", async () => {
    const f = vi.fn(async () => {
      throw new TypeError("fetch failed")
    })
    expect(await enviarMensaje("T", 1, "x", f)).toEqual({ ok: false, motivo: "red" })
  })

  it("otro error es otro", async () => {
    const f = vi.fn(async () => respuesta(400, { ok: false, description: "Bad Request: can't parse entities" }))
    expect(await enviarMensaje("T", 1, "x", f)).toEqual({ ok: false, motivo: "otro" })
  })
})

describe("registrarWebhook", () => {
  it("manda la url, el secreto y los updates permitidos", async () => {
    const f = vi.fn(async () => respuesta(200, { ok: true, result: true }))
    expect(await registrarWebhook("T", "https://crm.plataforma.example/api/telegram/b1", "s3cr3t", f)).toBe(true)
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe("https://api.telegram.org/botT/setWebhook")
    expect(JSON.parse(String(init.body))).toEqual({
      url: "https://crm.plataforma.example/api/telegram/b1",
      secret_token: "s3cr3t",
      allowed_updates: ["message", "my_chat_member"],
    })
  })
})
