import { enviarMensaje } from "@/lib/telegram/api"
import { interpretar, TEXTOS, type Comando } from "@/lib/telegram/comandos"
import {
  botPorId,
  canjearCodigo,
  darDeBaja,
  desactivarDestinoPorChat,
  migrarChat,
  personaActiva,
  vincularGrupo,
  type BotFila,
} from "@/lib/telegram/repo"
import { secureCompare } from "@/lib/secure-compare"

// POST /api/telegram/<botId>: updates del bot de Telegram del tenant (setWebhook con
// secret_token, ver scripts/telegram-bot.ts).
//
// - Auth: el header X-Telegram-Bot-Api-Secret-Token tiene que ser el secreto del bot. Bot
//   inexistente, inactivo o secreto malo → el mismo 404 (no se confirma qué existe).
// - Autenticado, responde SIEMPRE 200: Telegram reintenta lo que no recibe 200 y no hace falta.
// - Quien no está habilitado no recibe respuesta, salvo un /start con un código válido.
// - Logs: bot y tipo de comando. Nunca texto, ids de chat ni de usuario.

type Params = { botId: string }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function POST(req: Request, ctx: { params: Promise<Params> }) {
  const { botId } = await ctx.params
  const secreto = req.headers.get("x-telegram-bot-api-secret-token") ?? ""
  let bot: BotFila | null = null
  try {
    if (UUID_RE.test(botId)) bot = await botPorId(botId)
  } catch {
    return Response.json({ error: "internal_error" }, { status: 500 })
  }
  if (!bot || !bot.activo || !secreto || !secureCompare(secreto, bot.secretoWebhook)) {
    return Response.json({ error: "not_found" }, { status: 404 })
  }

  const update = await req.json().catch(() => null)
  const comando = interpretar(update)
  try {
    await atender(bot, comando)
  } catch {
    console.error(`[telegram] bot=${bot.id} comando=${comando.tipo} accion=error`)
  }
  return Response.json({ ok: true })
}

async function atender(bot: BotFila, c: Comando): Promise<void> {
  const responder = (chatId: number, texto: string) => enviarMensaje(bot.token, chatId, texto)
  switch (c.tipo) {
    case "nada":
      return
    case "expulsado":
      await desactivarDestinoPorChat(bot.id, c.chatId)
      return
    case "migrado":
      await migrarChat(bot.id, c.chatId, c.nuevoChatId)
      return
    case "start": {
      if (c.codigo) {
        const r = await canjearCodigo(bot.id, c.codigo, c.userId, c.chatId, new Date())
        if (r.ok) {
          console.log(`[telegram] bot=${bot.id} comando=start accion=alta`)
          await responder(c.chatId, TEXTOS.altaOk(r.nombre))
          return
        }
      }
      if (await personaActiva(bot.id, c.userId)) await responder(c.chatId, TEXTOS.ayuda)
      return
    }
  }

  const persona = await personaActiva(bot.id, c.userId)
  if (!persona) return

  switch (c.tipo) {
    case "vincular":
      if (persona.rol !== "socio") return
      await vincularGrupo(bot.id, c.chatId, c.titulo)
      console.log(`[telegram] bot=${bot.id} comando=vincular accion=vinculado`)
      await responder(c.chatId, TEXTOS.grupoVinculado)
      return
    case "salir":
      await darDeBaja(bot.id, c.userId)
      await responder(c.chatId, TEXTOS.baja)
      return
    case "ayuda":
      await responder(c.chatId, TEXTOS.ayuda)
      return
    case "texto":
      // Punto de enganche de las preguntas con IA. En grupos no se contesta texto libre.
      if (c.privado) await responder(c.chatId, TEXTOS.soloAvisos)
      return
  }
}
