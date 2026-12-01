import { describe, expect, it } from "vitest"
import { interpretar } from "./comandos"

const msg = (text: string, chat: Record<string, unknown> = { id: 10, type: "private" }) => ({
  message: { text, chat, from: { id: 7 } },
})

describe("interpretar", () => {
  it("/start con y sin código", () => {
    expect(interpretar(msg("/start abc123"))).toEqual({ tipo: "start", codigo: "abc123", userId: 7, chatId: 10 })
    expect(interpretar(msg("/start"))).toEqual({ tipo: "start", codigo: null, userId: 7, chatId: 10 })
  })

  it("/vincular@Bot en un grupo", () => {
    expect(interpretar(msg("/vincular@LuzBot", { id: -100, type: "group", title: "Ventas" }))).toEqual({
      tipo: "vincular",
      userId: 7,
      chatId: -100,
      titulo: "Ventas",
    })
  })

  it("texto libre en privado", () => {
    expect(interpretar(msg("¿cuánto vendimos?"))).toEqual({ tipo: "texto", userId: 7, chatId: 10, privado: true })
  })

  it("/salir y /ayuda", () => {
    expect(interpretar(msg("/salir"))).toEqual({ tipo: "salir", userId: 7, chatId: 10 })
    expect(interpretar(msg("/ayuda", { id: -1, type: "group" }))).toEqual({ tipo: "ayuda", userId: 7, chatId: -1, privado: false })
  })

  it("al bot lo sacan de un grupo", () => {
    expect(interpretar({ my_chat_member: { chat: { id: -100 }, new_chat_member: { status: "kicked" } } })).toEqual({ tipo: "expulsado", chatId: -100 })
    expect(interpretar({ my_chat_member: { chat: { id: -100 }, new_chat_member: { status: "member" } } })).toEqual({ tipo: "nada" })
  })

  it("el grupo pasa a supergrupo", () => {
    expect(interpretar({ message: { chat: { id: -100, type: "group" }, migrate_to_chat_id: -1009 } })).toEqual({
      tipo: "migrado",
      chatId: -100,
      nuevoChatId: -1009,
    })
  })

  it("cualquier otra cosa es nada", () => {
    expect(interpretar({})).toEqual({ tipo: "nada" })
    expect(interpretar(null)).toEqual({ tipo: "nada" })
    expect(interpretar({ message: { chat: { id: 1 }, from: { id: 2 } } })).toEqual({ tipo: "nada" })
  })
})
