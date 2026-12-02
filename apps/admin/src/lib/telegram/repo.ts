import { randomBytes } from "node:crypto"
import { and, arrayContains, desc, eq, gte, inArray, isNull, lt, or, sql } from "drizzle-orm"
import { getDb } from "@/db"
import { telegramBots, telegramCodigosAlta, telegramDestinos, telegramPersonas, telegramSalida } from "@/db/schema"
import type { ResultadoEnvio } from "./api"
import type { EstadoFinal, MensajeSalida } from "./entrega"

// Acceso a las tablas del bot (migración 0110). Ningún valor de estas tablas se loguea.

type Db = ReturnType<typeof getDb>
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0]

export type BotFila = typeof telegramBots.$inferSelect
export type Rol = "socio" | "vendedor"
export type TipoAlerta = "venta"

/** Un código de alta vale 24 h y una sola vez. */
const VIGENCIA_CODIGO_MS = 24 * 60 * 60 * 1000
/** Intentos acumulados antes de dar un mensaje por fallido. */
export const MAX_INTENTOS = 8

export async function botPorId(id: string): Promise<BotFila | null> {
  const [b] = await getDb().select().from(telegramBots).where(eq(telegramBots.id, id))
  return b ?? null
}

export async function personaActiva(
  botId: string,
  telegramUserId: number,
): Promise<{ id: string; rol: Rol; nombre: string } | null> {
  const [p] = await getDb()
    .select({ id: telegramPersonas.id, rol: telegramPersonas.rol, nombre: telegramPersonas.nombre })
    .from(telegramPersonas)
    .where(
      and(
        eq(telegramPersonas.botId, botId),
        eq(telegramPersonas.telegramUserId, telegramUserId),
        eq(telegramPersonas.activo, true),
      ),
    )
  return p ? { ...p, rol: p.rol as Rol } : null
}

export async function crearCodigoAlta(botId: string, rol: Rol, nombre: string, ahora: Date): Promise<string> {
  const codigo = randomBytes(8).toString("hex")
  await getDb()
    .insert(telegramCodigosAlta)
    .values({ codigo, botId, rol, nombre, venceAt: new Date(ahora.getTime() + VIGENCIA_CODIGO_MS) })
  return codigo
}

/** Canjea un código de un solo uso y deja habilitada a la persona (la reactiva si existía). */
export async function canjearCodigo(
  botId: string,
  codigo: string,
  telegramUserId: number,
  chatId: number,
  ahora: Date,
): Promise<{ ok: true; nombre: string } | { ok: false }> {
  if (!/^[0-9a-f]{16}$/.test(codigo)) return { ok: false }
  return getDb().transaction(async (tx) => {
    const [c] = await tx
      .update(telegramCodigosAlta)
      .set({ usadoAt: ahora })
      .where(
        and(
          eq(telegramCodigosAlta.codigo, codigo),
          eq(telegramCodigosAlta.botId, botId),
          isNull(telegramCodigosAlta.usadoAt),
          gte(telegramCodigosAlta.venceAt, ahora),
        ),
      )
      .returning()
    if (!c) return { ok: false as const }
    await tx
      .insert(telegramPersonas)
      .values({ botId, telegramUserId, nombre: c.nombre, rol: c.rol, chatIdPrivado: chatId, activo: true })
      .onConflictDoUpdate({
        target: [telegramPersonas.botId, telegramPersonas.telegramUserId],
        set: { nombre: c.nombre, rol: c.rol, chatIdPrivado: chatId, activo: true },
      })
    return { ok: true as const, nombre: c.nombre }
  })
}

export async function darDeBaja(botId: string, telegramUserId: number): Promise<void> {
  await getDb()
    .update(telegramPersonas)
    .set({ activo: false })
    .where(and(eq(telegramPersonas.botId, botId), eq(telegramPersonas.telegramUserId, telegramUserId)))
}

/** Registra (o reactiva) un grupo como destino. Nace sin filtros: no recibe ventas hasta configurarlo. */
export async function vincularGrupo(botId: string, chatId: number, nombre: string): Promise<{ destinoId: string }> {
  const [d] = await getDb()
    .insert(telegramDestinos)
    .values({ botId, chatId, nombre })
    .onConflictDoUpdate({
      target: [telegramDestinos.botId, telegramDestinos.chatId],
      set: { nombre, activo: true },
    })
    .returning({ id: telegramDestinos.id })
  return { destinoId: d.id }
}

export async function desactivarDestinoPorChat(botId: string, chatId: number): Promise<void> {
  await getDb()
    .update(telegramDestinos)
    .set({ activo: false })
    .where(and(eq(telegramDestinos.botId, botId), eq(telegramDestinos.chatId, chatId)))
}

export async function desactivarDestino(destinoId: string): Promise<void> {
  await getDb().update(telegramDestinos).set({ activo: false }).where(eq(telegramDestinos.id, destinoId))
}

/** Un grupo que pasa a supergrupo cambia de id: el destino lo sigue. */
export async function migrarChat(botId: string, chatViejo: number, chatNuevo: number): Promise<void> {
  await getDb()
    .update(telegramDestinos)
    .set({ chatId: chatNuevo })
    .where(and(eq(telegramDestinos.botId, botId), eq(telegramDestinos.chatId, chatViejo)))
}

export interface Destino {
  id: string
  chatId: number
  botToken: string
  cuentas: string[]
  sucursales: string[]
}

/**
 * Destinos activos (de bots activos del tenant) que reciben `alerta` para este origen: el
 * destino incluye la cuenta de Alegra o la sucursal. Filtros vacíos = no coincide (falla cerrada).
 */
export async function destinosPara(
  tenantId: string,
  alerta: TipoAlerta,
  origen: { cuenta?: string | null; sucursal?: string | null },
): Promise<Destino[]> {
  const coincide = [
    ...(origen.cuenta ? [arrayContains(telegramDestinos.cuentas, [origen.cuenta])] : []),
    ...(origen.sucursal ? [arrayContains(telegramDestinos.sucursales, [origen.sucursal])] : []),
  ]
  if (coincide.length === 0) return []
  return getDb()
    .select({
      id: telegramDestinos.id,
      chatId: telegramDestinos.chatId,
      botToken: telegramBots.token,
      cuentas: telegramDestinos.cuentas,
      sucursales: telegramDestinos.sucursales,
    })
    .from(telegramDestinos)
    .innerJoin(telegramBots, eq(telegramBots.id, telegramDestinos.botId))
    .where(
      and(
        eq(telegramBots.tenantId, tenantId),
        eq(telegramBots.activo, true),
        eq(telegramDestinos.activo, true),
        arrayContains(telegramDestinos.alertas, [alerta]),
        or(...coincide),
      ),
    )
}

/** Encola un mensaje para un destino. La clave evita duplicados: false si ya estaba. */
export async function encolarEnTx(tx: Tx | Db, destinoId: string, clave: string, texto: string): Promise<boolean> {
  const filas = await tx
    .insert(telegramSalida)
    .values({ destinoId, clave, texto })
    .onConflictDoNothing({ target: [telegramSalida.destinoId, telegramSalida.clave] })
    .returning({ id: telegramSalida.id })
  return filas.length > 0
}

export function encolar(destinoId: string, clave: string, texto: string): Promise<boolean> {
  return encolarEnTx(getDb(), destinoId, clave, texto)
}

/** Un mensaje tomado y no marcado (la función murió) vuelve a estar disponible después de esto. */
const LEASE_SALIDA_MIN = 2

/**
 * TOMA los mensajes pendientes (del tenant, o de todos con `null`), lo más nuevo primero: les pone
 * `tomada_at` en la misma sentencia (FOR UPDATE SKIP LOCKED), así dos corridas a la vez (dos
 * webhooks, el cron) nunca mandan el mismo mensaje. `marcarEnvio` libera el lease.
 */
export async function tomarPendientes(
  tenantId: string | null,
  opts: { desde: Date; limite: number },
): Promise<MensajeSalida[]> {
  const filtroTenant = tenantId ? sql`AND b.tenant_id = ${tenantId}` : sql``
  const tomadas = await getDb().execute(sql`
    UPDATE telegram_salida SET tomada_at = now()
    WHERE id IN (
      SELECT s.id FROM telegram_salida s
      JOIN telegram_destinos d ON d.id = s.destino_id
      JOIN telegram_bots b ON b.id = d.bot_id
      WHERE s.estado = 'pendiente'
        AND s.created_at >= ${opts.desde.toISOString()}::timestamptz
        AND (s.tomada_at IS NULL OR s.tomada_at < now() - make_interval(mins => ${LEASE_SALIDA_MIN}))
        AND d.activo AND b.activo ${filtroTenant}
      ORDER BY s.created_at DESC
      LIMIT ${opts.limite}
      FOR UPDATE OF s SKIP LOCKED
    )
    RETURNING id
  `)
  const ids = (tomadas as unknown as { id: string }[]).map((f) => String(f.id))
  if (ids.length === 0) return []
  return getDb()
    .select({
      id: telegramSalida.id,
      destinoId: telegramSalida.destinoId,
      chatId: telegramDestinos.chatId,
      token: telegramBots.token,
      texto: telegramSalida.texto,
      intentos: telegramSalida.intentos,
    })
    .from(telegramSalida)
    .innerJoin(telegramDestinos, eq(telegramDestinos.id, telegramSalida.destinoId))
    .innerJoin(telegramBots, eq(telegramBots.id, telegramDestinos.botId))
    .where(inArray(telegramSalida.id, ids))
    .orderBy(desc(telegramSalida.createdAt))
}

/** Suelta mensajes tomados que no se llegaron a intentar (deadline). */
export async function soltarSalida(ids: string[]): Promise<void> {
  if (ids.length === 0) return
  await getDb().update(telegramSalida).set({ tomadaAt: null }).where(inArray(telegramSalida.id, ids))
}

export async function marcarEnvio(id: string, r: ResultadoEnvio, estado: EstadoFinal, intentos: number): Promise<void> {
  await getDb()
    .update(telegramSalida)
    .set({
      estado,
      intentos,
      ultimoError: r.ok ? null : r.motivo,
      tomadaAt: null,
      ...(estado === "enviada" ? { enviadaAt: new Date() } : {}),
    })
    .where(eq(telegramSalida.id, id))
}

/** Por bot: mensajes sin entregar (fallidos, o pendientes de más de 30 min) aún no escalados. */
export async function sinEntregarPorBot(
  desde: Date,
  ahora: Date,
): Promise<{ botId: string; tenantId: string; emailAvisos: string; ids: string[] }[]> {
  const limitePendiente = new Date(ahora.getTime() - 30 * 60 * 1000)
  const filas = await getDb()
    .select({
      id: telegramSalida.id,
      botId: telegramBots.id,
      tenantId: telegramBots.tenantId,
      emailAvisos: telegramBots.emailAvisos,
    })
    .from(telegramSalida)
    .innerJoin(telegramDestinos, eq(telegramDestinos.id, telegramSalida.destinoId))
    .innerJoin(telegramBots, eq(telegramBots.id, telegramDestinos.botId))
    .where(
      and(
        isNull(telegramSalida.escaladaAt),
        gte(telegramSalida.createdAt, desde),
        or(
          eq(telegramSalida.estado, "fallida"),
          and(eq(telegramSalida.estado, "pendiente"), lt(telegramSalida.createdAt, limitePendiente)),
        ),
      ),
    )
  const porBot = new Map<string, { botId: string; tenantId: string; emailAvisos: string; ids: string[] }>()
  for (const f of filas) {
    const g = porBot.get(f.botId) ?? { botId: f.botId, tenantId: f.tenantId, emailAvisos: f.emailAvisos, ids: [] }
    g.ids.push(f.id)
    porBot.set(f.botId, g)
  }
  return [...porBot.values()]
}

export async function marcarEscaladas(ids: string[], ahora: Date): Promise<void> {
  if (ids.length === 0) return
  await getDb().update(telegramSalida).set({ escaladaAt: ahora }).where(inArray(telegramSalida.id, ids))
}

/** Tenants con al menos un bot activo (para el cron). */
export async function tenantsConBot(): Promise<string[]> {
  const filas = await getDb()
    .selectDistinct({ tenantId: telegramBots.tenantId })
    .from(telegramBots)
    .where(eq(telegramBots.activo, true))
  return filas.map((f) => f.tenantId)
}

export async function tieneBotActivo(tenantId: string): Promise<boolean> {
  const [b] = await getDb()
    .select({ id: telegramBots.id })
    .from(telegramBots)
    .where(and(eq(telegramBots.tenantId, tenantId), eq(telegramBots.activo, true)))
    .limit(1)
  return !!b
}
