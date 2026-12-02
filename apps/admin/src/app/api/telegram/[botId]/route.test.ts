import { beforeEach, describe, expect, it, vi } from "vitest"

const repo = vi.hoisted(() => ({
  botPorId: vi.fn(),
  canjearCodigo: vi.fn(),
  darDeBaja: vi.fn(),
  desactivarDestinoPorChat: vi.fn(),
  migrarChat: vi.fn(),
  personaActiva: vi.fn(),
  vincularGrupo: vi.fn(),
}))
const enviarMensaje = vi.hoisted(() => vi.fn(async () => ({ ok: true })))
vi.mock("@/lib/telegram/repo", () => repo)
vi.mock("@/lib/telegram/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/telegram/api")>()), enviarMensaje }))

import { POST } from "./route"

const BOT = "11111111-1111-4111-8111-111111111111"
const SECRETO = "s".repeat(32)
const bot = { id: BOT, activo: true, token: "token-de-prueba", secretoWebhook: SECRETO }

function req(update: unknown, secreto = SECRETO) {
  return new Request(`https://crm.plataforma.example/api/telegram/${BOT}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": secreto },
    body: JSON.stringify(update),
  })
}
const ctx = { params: Promise.resolve({ botId: BOT }) }
const msg = (text: string, chat: Record<string, unknown> = { id: 10, type: "private" }) => ({ message: { text, chat, from: { id: 7 } } })

beforeEach(() => {
  vi.clearAllMocks()
  repo.botPorId.mockResolvedValue(bot)
  repo.personaActiva.mockResolvedValue(null)
})

describe("POST /api/telegram/[botId]", () => {
  it("secreto incorrecto o bot inactivo → 404", async () => {
    expect((await POST(req(msg("/ayuda"), "otro".repeat(8)), ctx)).status).toBe(404)
    repo.botPorId.mockResolvedValue({ ...bot, activo: false })
    expect((await POST(req(msg("/ayuda")), ctx)).status).toBe(404)
  })

  it("a quien no está habilitado no le responde", async () => {
    const res = await POST(req(msg("hola")), ctx)
    expect(res.status).toBe(200)
    expect(enviarMensaje).not.toHaveBeenCalled()
  })

  it("un /start con código válido da de alta y saluda", async () => {
    repo.canjearCodigo.mockResolvedValue({ ok: true, nombre: "Socio Uno" })
    await POST(req(msg("/start 0123456789abcdef")), ctx)
    expect(repo.canjearCodigo).toHaveBeenCalledWith(BOT, "0123456789abcdef", 7, 10, expect.any(Date))
    expect(enviarMensaje).toHaveBeenCalledWith("token-de-prueba", 10, expect.stringContaining("Socio Uno"))
  })

  it("sólo un socio puede vincular un grupo", async () => {
    repo.personaActiva.mockResolvedValue({ id: "p", rol: "vendedor", nombre: "V" })
    await POST(req(msg("/vincular", { id: -100, type: "group", title: "Ventas" })), ctx)
    expect(repo.vincularGrupo).not.toHaveBeenCalled()

    repo.personaActiva.mockResolvedValue({ id: "p", rol: "socio", nombre: "S" })
    await POST(req(msg("/vincular", { id: -100, type: "group", title: "Ventas" })), ctx)
    expect(repo.vincularGrupo).toHaveBeenCalledWith(BOT, -100, "Ventas")
  })

  it("si algo falla igual responde 200", async () => {
    repo.personaActiva.mockRejectedValue(new Error("db"))
    expect((await POST(req(msg("/ayuda")), ctx)).status).toBe(200)
  })
})
