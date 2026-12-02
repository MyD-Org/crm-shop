import { escaparHtml } from "./api"

// Qué pidió un update de Telegram (https://core.telegram.org/bots/api#update). Puro: no decide
// permisos ni responde; eso lo hace la ruta con el repo.

export type Comando =
  | { tipo: "start"; codigo: string | null; userId: number; chatId: number }
  | { tipo: "vincular"; userId: number; chatId: number; titulo: string }
  | { tipo: "salir"; userId: number; chatId: number }
  | { tipo: "ayuda" | "texto"; userId: number; chatId: number; privado: boolean }
  | { tipo: "expulsado"; chatId: number }
  | { tipo: "migrado"; chatId: number; nuevoChatId: number }
  | { tipo: "nada" }

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null)
const num = (v: unknown): number | null => (typeof v === "number" && Number.isSafeInteger(v) ? v : null)

export function interpretar(update: unknown): Comando {
  const u = obj(update)
  if (!u) return { tipo: "nada" }

  const miembro = obj(u.my_chat_member)
  if (miembro) {
    const chatId = num(obj(miembro.chat)?.id)
    const estado = obj(miembro.new_chat_member)?.status
    if (chatId !== null && (estado === "left" || estado === "kicked")) return { tipo: "expulsado", chatId }
    return { tipo: "nada" }
  }

  const m = obj(u.message)
  const chat = obj(m?.chat)
  const chatId = num(chat?.id)
  if (!m || chatId === null) return { tipo: "nada" }

  const nuevo = num(m.migrate_to_chat_id)
  if (nuevo !== null) return { tipo: "migrado", chatId, nuevoChatId: nuevo }

  const userId = num(obj(m.from)?.id)
  if (userId === null || typeof m.text !== "string") return { tipo: "nada" }
  const privado = chat?.type === "private"
  const texto = m.text.trim()

  // "/comando@NombreBot argumentos": en grupos Telegram agrega el @ del bot.
  const cmd = /^\/([a-z_]+)(?:@\w+)?(?:\s+(.*))?$/i.exec(texto)
  if (!cmd) return { tipo: "texto", userId, chatId, privado }
  const nombre = cmd[1].toLowerCase()
  const arg = cmd[2]?.trim() || null
  switch (nombre) {
    case "start":
      return { tipo: "start", codigo: arg, userId, chatId }
    case "vincular":
      return { tipo: "vincular", userId, chatId, titulo: typeof chat?.title === "string" ? chat.title : "Grupo" }
    case "salir":
      return { tipo: "salir", userId, chatId }
    case "ayuda":
    case "help":
      return { tipo: "ayuda", userId, chatId, privado }
    default:
      return { tipo: "texto", userId, chatId, privado }
  }
}

// Textos que ve el usuario del bot (usted, ver CLAUDE.md). Van con parse_mode HTML: lo variable se escapa.
export const TEXTOS = {
  altaOk: (nombre: string) => `Listo, ${escaparHtml(nombre)}. Desde ahora puede recibir avisos de este bot.`,
  grupoVinculado: "Grupo vinculado. Falta configurar qué ventas se avisan acá.",
  baja: "Se dio de baja. Ya no va a recibir avisos.",
  ayuda:
    "Comandos:\n/vincular — usar este grupo para recibir avisos (en el grupo)\n/salir — dejar de recibir avisos\n/ayuda — ver esta ayuda",
  soloAvisos: "Por ahora este bot sólo envía avisos. Pronto va a poder responder preguntas.",
} as const
