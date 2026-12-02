import { sendEmail } from "@/lib/email"
import { escapeHtml } from "@/lib/email-layout"
import { bearerMatches } from "@/lib/secure-compare"
import { marcarEscaladas, sinEntregarPorBot, tenantsConBot } from "@/lib/telegram/repo"
import { getTenantByIdFromDb } from "@/lib/tenants"
import { motivoError } from "@/lib/alegra-webhook-comun"
import { barrerTenant } from "@/lib/ventas-alertas/servicio"

// Barrido diario de las alertas del bot de Telegram (Vercel Cron, CRON_SECRET):
//   1. por cada tenant con bot: facturas encoladas sin evaluar, pedidos de las últimas 48 h que
//      no coinciden con lo avisado y mensajes pendientes de las últimas 24 h;
//   2. si quedan mensajes sin entregar (fallidos, o pendientes de más de 30 min), un email al
//      `email_avisos` del bot: un canal distinto de Telegram, para que una falla no pase en silencio.
// El email no lleva el contenido de los mensajes (montos ni clientes): sólo cuántos.

export const maxDuration = 60

const DEADLINE_MS = 50_000

export async function POST(req: Request) {
  if (!bearerMatches(req.headers.get("authorization"), process.env.CRON_SECRET)) {
    return Response.json({ error: "unauthorized" }, { status: 401 })
  }
  const deadline = Date.now() + DEADLINE_MS
  const ahora = new Date()
  let tenants: string[] = []
  try {
    tenants = await tenantsConBot()
  } catch (err) {
    console.error(`[cron/ventas-alertas] error=${motivoError(err)}`)
    return Response.json({ error: "internal_error" }, { status: 500 })
  }

  const errores: string[] = []
  for (const t of tenants) {
    try {
      await barrerTenant(t, deadline)
    } catch (err) {
      errores.push(t)
      console.error(`[cron/ventas-alertas] tenant=${t} error=${motivoError(err)}`)
    }
  }

  let escaladas = 0
  try {
    const desde = new Date(ahora.getTime() - 48 * 60 * 60 * 1000)
    for (const g of await sinEntregarPorBot(desde, ahora)) {
      if (!g.emailAvisos) continue
      const tenant = await getTenantByIdFromDb(g.tenantId)
      if (!tenant) continue
      const n = g.ids.length
      const texto = `El bot de Telegram tiene ${n} ${n === 1 ? "aviso" : "avisos"} sin entregar. Revise que el bot siga en el grupo y que su token sea válido (scripts/telegram-bot.ts listar).`
      const ok = await sendEmail(tenant, g.emailAvisos, "Avisos de Telegram sin entregar", `<p>${escapeHtml(texto)}</p>`, texto)
      if (ok) {
        await marcarEscaladas(g.ids, ahora)
        escaladas++
      }
    }
  } catch (err) {
    console.error(`[cron/ventas-alertas] escalado error=${motivoError(err)}`)
  }

  console.log(`[cron/ventas-alertas] tenants=${tenants.length} errores=${errores.length} escaladas=${escaladas}`)
  return Response.json({ tenants: tenants.length, errores: errores.length, escaladas })
}

// Vercel Cron usa GET
export const GET = POST
