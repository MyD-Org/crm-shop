/**
 * Configuración del bot de Telegram de un tenant (spec platform
 * docs/superpowers/specs/2026-11-30-bot-telegram-empresa-design.md). Sin pantalla en el admin:
 * todo pasa por acá, como los webhooks de Alegra.
 *
 *   CRM_DATABASE_URL="<conexión>" TELEGRAM_BOT_TOKEN="<token de @BotFather>" \
 *     npx tsx --env-file-if-exists=.env.local scripts/telegram-bot.ts configurar \
 *     --tenant <tenant-id> --nombre "Ventas" --base-url https://<tenant>.plataforma.example [--email avisos@cliente.example]
 *
 *   ... scripts/telegram-bot.ts codigo --bot <bot-id> --rol socio --nombre "Nombre"
 *   ... scripts/telegram-bot.ts destino --id <destino-id> --cuentas <slug>[,<slug>] --sucursales <slug>[,<slug>]
 *   ... scripts/telegram-bot.ts listar --tenant <tenant-id>
 *
 * - configurar: lee el token de TELEGRAM_BOT_TOKEN (nunca de un argumento: quedaría en el
 *   historial), pregunta a Telegram el username, genera el secreto del webhook, guarda el bot y
 *   registra el webhook en <base-url>/api/telegram/<bot-id>. Repetirlo con el mismo bot rota el
 *   secreto y actualiza token y url.
 * - codigo: imprime el link de alta de un solo uso (vence a las 24 h).
 * - destino: qué ventas recibe un grupo (slugs de `alegra_cuentas` y de `sucursales`). Un grupo
 *   se crea solo cuando un socio escribe /vincular en él; nace sin filtros y no recibe nada.
 * - listar: bots, personas y destinos. Token y secreto NUNCA se imprimen.
 * - Las escrituras en una base que no es local piden escribir SI.
 */
import { randomBytes } from "node:crypto"
import { createInterface } from "node:readline/promises"
import { and, eq, inArray } from "drizzle-orm"
import { getDb } from "../src/db"
import { telegramBots, telegramDestinos, telegramPersonas } from "../src/db/schema"
import { registrarWebhook, usernameDelBot } from "../src/lib/telegram/api"
import { crearCodigoAlta, type Rol } from "../src/lib/telegram/repo"
import { getTenantByIdFromDb } from "../src/lib/tenants"

if (process.env.CRM_DATABASE_URL) process.env.DATABASE_URL = process.env.CRM_DATABASE_URL

type Accion = "configurar" | "codigo" | "destino" | "listar"
const ACCIONES: Accion[] = ["configurar", "codigo", "destino", "listar"]

const args = process.argv.slice(2)
const valor = (flag: string) => {
  const i = args.indexOf(flag)
  return i >= 0 ? args[i + 1]?.trim() : undefined
}
const lista = (flag: string) =>
  valor(flag)
    ?.split(",")
    .map((s) => s.trim())
    .filter(Boolean)

const host = (process.env.DATABASE_URL ?? "").replace(/^.*@/, "").replace(/[/?].*$/, "")
const local = /localhost|127\.0\.0\.1/.test(host)

async function confirmar(pregunta: string): Promise<boolean> {
  if (local) return true
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  try {
    return (await rl.question(`${pregunta} (base REMOTA ${host}) Escriba SI para continuar: `)).trim() === "SI"
  } finally {
    rl.close()
  }
}

function salir(msg: string): never {
  console.error(msg)
  process.exit(1)
}

async function configurar() {
  const tenantId = valor("--tenant")
  const nombre = valor("--nombre") ?? "Bot"
  const baseUrl = valor("--base-url")?.replace(/\/+$/, "")
  const email = valor("--email") ?? ""
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim()
  if (!tenantId || !baseUrl) salir("Uso: configurar --tenant <id> --nombre <txt> --base-url <https://…> [--email <x>]")
  if (!/^https:\/\/[^/]+$/.test(baseUrl)) salir("--base-url tiene que ser un origen https sin ruta.")
  if (!token) salir("Falta TELEGRAM_BOT_TOKEN (el token que da @BotFather).")
  if (!(await getTenantByIdFromDb(tenantId))) salir(`No existe el tenant "${tenantId}".`)

  const username = await usernameDelBot(token)
  if (!username) salir("Telegram no reconoce ese token.")
  console.log(`bot: @${username}  tenant: ${tenantId}`)
  if (!(await confirmar("¿Guardar el bot y registrar su webhook?"))) salir("Cancelado. No se tocó nada.")

  const secreto = randomBytes(24).toString("hex")
  const [bot] = await getDb()
    .insert(telegramBots)
    .values({ tenantId, nombre, username, token, secretoWebhook: secreto, emailAvisos: email })
    .onConflictDoUpdate({
      target: [telegramBots.tenantId, telegramBots.username],
      set: { nombre, token, secretoWebhook: secreto, emailAvisos: email, activo: true, updatedAt: new Date() },
    })
    .returning({ id: telegramBots.id })
  const ok = await registrarWebhook(token, `${baseUrl}/api/telegram/${bot.id}`, secreto)
  if (!ok) salir(`Bot guardado (id ${bot.id}) pero Telegram rechazó el webhook. Revise --base-url y vuelva a correr configurar.`)
  console.log(`listo. bot id: ${bot.id}`)
}

async function codigo() {
  const botId = valor("--bot")
  const rol = valor("--rol") as Rol | undefined
  const nombre = valor("--nombre")
  if (!botId || !nombre || (rol !== "socio" && rol !== "vendedor")) salir("Uso: codigo --bot <id> --rol socio|vendedor --nombre <txt>")
  const [bot] = await getDb().select({ username: telegramBots.username }).from(telegramBots).where(eq(telegramBots.id, botId))
  if (!bot) salir("No existe ese bot.")
  if (!(await confirmar(`¿Crear un código de alta para "${nombre}" (${rol})?`))) salir("Cancelado.")
  const c = await crearCodigoAlta(botId, rol, nombre, new Date())
  console.log(`Link de alta (un solo uso, vence en 24 h): https://t.me/${bot.username}?start=${c}`)
}

async function destino() {
  const id = valor("--id")
  if (!id) salir("Uso: destino --id <destino-id> [--cuentas a,b] [--sucursales a,b] [--alertas venta]")
  const cambios = {
    ...(lista("--cuentas") ? { cuentas: lista("--cuentas") } : {}),
    ...(lista("--sucursales") ? { sucursales: lista("--sucursales") } : {}),
    ...(lista("--alertas") ? { alertas: lista("--alertas") } : {}),
  }
  if (Object.keys(cambios).length === 0) salir("Nada que cambiar.")
  if (!(await confirmar(`¿Actualizar el destino ${id} con ${JSON.stringify(cambios)}?`))) salir("Cancelado.")
  const r = await getDb().update(telegramDestinos).set(cambios).where(eq(telegramDestinos.id, id)).returning({ id: telegramDestinos.id })
  if (r.length === 0) salir("No existe ese destino.")
  console.log("listo.")
}

async function listar() {
  const tenantId = valor("--tenant")
  if (!tenantId) salir("Uso: listar --tenant <id>")
  const bots = await getDb()
    .select({ id: telegramBots.id, nombre: telegramBots.nombre, username: telegramBots.username, activo: telegramBots.activo, email: telegramBots.emailAvisos })
    .from(telegramBots)
    .where(eq(telegramBots.tenantId, tenantId))
  if (bots.length === 0) return console.log("Este tenant no tiene bots.")
  const ids = bots.map((b) => b.id)
  const personas = await getDb().select().from(telegramPersonas).where(inArray(telegramPersonas.botId, ids))
  const destinos = await getDb().select().from(telegramDestinos).where(and(inArray(telegramDestinos.botId, ids)))
  for (const b of bots) {
    console.log(`\nbot ${b.id}  @${b.username}  "${b.nombre}"  ${b.activo ? "activo" : "INACTIVO"}  email avisos: ${b.email || "(ninguno)"}`)
    for (const p of personas.filter((x) => x.botId === b.id)) {
      console.log(`  persona  ${p.nombre.padEnd(20)} ${p.rol.padEnd(8)} ${p.activo ? "activa" : "baja"}`)
    }
    for (const d of destinos.filter((x) => x.botId === b.id)) {
      const filtros = d.cuentas.length || d.sucursales.length ? `cuentas=[${d.cuentas}] sucursales=[${d.sucursales}]` : "SIN FILTROS (no recibe ventas)"
      console.log(`  destino  ${d.id}  "${d.nombre}"  alertas=[${d.alertas}]  ${filtros}  ${d.activo ? "activo" : "INACTIVO"}`)
    }
  }
}

async function main() {
  const accion = args.find((a): a is Accion => (ACCIONES as string[]).includes(a))
  if (!accion) salir(`Uso: scripts/telegram-bot.ts ${ACCIONES.join("|")} ...`)
  console.log(`base del CRM: ${host || "???"}  (${local ? "LOCAL" : "REMOTA"})`)
  if (accion === "configurar") await configurar()
  else if (accion === "codigo") await codigo()
  else if (accion === "destino") await destino()
  else await listar()
  process.exit(0)
}

main().catch((err) => {
  console.error(err instanceof Error ? err.name : "error")
  process.exit(1)
})
