import { describe, it, expect, beforeEach, afterAll } from "vitest"
import { sql } from "drizzle-orm"
import { getDb } from "@/db"
import { telegramBots, telegramDestinos, telegramPersonas, telegramSalida } from "@/db/schema"
import {
  canjearCodigo,
  crearCodigoAlta,
  destinosPara,
  encolar,
  marcarEnvio,
  migrarChat,
  tomarPendientes,
  personaActiva,
  vincularGrupo,
} from "@/lib/telegram/repo"
import { seedTenant, truncateAll } from "./helpers"

// Repo del bot de Telegram contra Postgres real (crm_test). Datos inventados.

const T = "tenant-tg"
let botId = ""

beforeEach(async () => {
  await truncateAll()
  await seedTenant(T)
  const [b] = await getDb()
    .insert(telegramBots)
    .values({ tenantId: T, nombre: "Bot de prueba", username: "prueba_bot", token: "token-de-prueba", secretoWebhook: "s".repeat(32) })
    .returning()
  botId = b.id
})

afterAll(async () => {
  await truncateAll()
})

describe("códigos de alta", () => {
  it("un código vale una sola vez y deja a la persona habilitada", async () => {
    const ahora = new Date()
    const codigo = await crearCodigoAlta(botId, "socio", "Socio Uno", ahora)
    expect(await canjearCodigo(botId, codigo, 111, 111, ahora)).toEqual({ ok: true, nombre: "Socio Uno" })
    expect(await canjearCodigo(botId, codigo, 222, 222, ahora)).toEqual({ ok: false })
    expect(await personaActiva(botId, 111)).toMatchObject({ rol: "socio", nombre: "Socio Uno" })
    expect(await personaActiva(botId, 222)).toBeNull()
  })

  it("un código vencido no sirve", async () => {
    const codigo = await crearCodigoAlta(botId, "socio", "Socio", new Date(Date.now() - 48 * 3600_000))
    expect(await canjearCodigo(botId, codigo, 111, 111, new Date())).toEqual({ ok: false })
  })
})

describe("destinos", () => {
  it("filtra por cuenta o sucursal y los filtros vacíos no reciben nada", async () => {
    const { destinoId } = await vincularGrupo(botId, -1001, "Ventas")
    expect(await destinosPara(T, "venta", { cuenta: "mdp" })).toEqual([])
    await getDb().update(telegramDestinos).set({ cuentas: ["mdp"], sucursales: ["mar-del-plata"] }).where(sql`id = ${destinoId}`)
    expect((await destinosPara(T, "venta", { cuenta: "mdp" })).map((d) => d.id)).toEqual([destinoId])
    expect((await destinosPara(T, "venta", { sucursal: "mar-del-plata" })).map((d) => d.id)).toEqual([destinoId])
    expect(await destinosPara(T, "venta", { cuenta: "igz" })).toEqual([])
    expect(await destinosPara("otro-tenant", "venta", { cuenta: "mdp" })).toEqual([])
  })

  it("un grupo migrado a supergrupo conserva su destino", async () => {
    const { destinoId } = await vincularGrupo(botId, -1001, "Ventas")
    await migrarChat(botId, -1001, -1009999)
    const [d] = await getDb().select().from(telegramDestinos).where(sql`id = ${destinoId}`)
    expect(d.chatId).toBe(-1009999)
  })
})

describe("bandeja de salida", () => {
  it("la misma clave se encola una sola vez, lo tomado no se toma dos veces y lo enviado deja de estar pendiente", async () => {
    const { destinoId } = await vincularGrupo(botId, -1001, "Ventas")
    expect(await encolar(destinoId, "venta:x", "hola")).toBe(true)
    expect(await encolar(destinoId, "venta:x", "hola")).toBe(false)
    const pend = await tomarPendientes(T, { desde: new Date(0), limite: 10 })
    expect(pend).toHaveLength(1)
    // Tomado: otra corrida a la vez no lo ve (no se manda dos veces).
    expect(await tomarPendientes(T, { desde: new Date(0), limite: 10 })).toEqual([])
    await marcarEnvio(pend[0].id, { ok: true }, "enviada", 1)
    expect(await tomarPendientes(T, { desde: new Date(0), limite: 10 })).toEqual([])
    expect(await getDb().select().from(telegramSalida)).toHaveLength(1)
  })
})

// Las personas y destinos se borran con el bot (cascade desde tenants).
it("truncateAll limpia las tablas del bot", async () => {
  await truncateAll()
  expect(await getDb().select().from(telegramPersonas)).toEqual([])
})
