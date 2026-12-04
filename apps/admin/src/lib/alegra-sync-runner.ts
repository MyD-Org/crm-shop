import type { TenantConfig } from "./tenants"
import { syncTenant, type EventoProgreso, type SyncTenantResult } from "./alegra-sync-tenant"
import { limpiarColaCubiertaPorSync } from "./alegra-stock-cola"
import { avanzarSombra } from "./precios-alegra-sombra"

// Lógica del runner de la sync programada (scripts/alegra-sync.ts), separada del script para poder
// testearla: parseo de args, resumen sin secretos y la corrida completa de cada tenant en un solo
// proceso (sin presupuesto de tiempo: el runner de GitHub Actions no tiene el tope de 300 s de
// una función de Vercel).

const ID_TENANT = /^[A-Za-z0-9_-]+$/
/** Red de seguridad: con presupuesto infinito `continuar` no debería aparecer nunca. */
const MAX_VUELTAS = 20

export type ArgsRunner = { ok: true; tenant: string | null; aceptarBaja: boolean } | { ok: false; error: string }

export function parsearArgs(argv: string[]): ArgsRunner {
  let tenant: string | null = null
  let aceptarBaja = false
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === "--tenant") {
      tenant = (argv[++i] ?? "").trim()
      if (!ID_TENANT.test(tenant)) return { ok: false, error: "--tenant sólo admite letras, números, guiones y guiones bajos." }
    } else if (a === "--aceptar-baja") {
      aceptarBaja = true
    } else {
      return { ok: false, error: `Argumento desconocido: ${a.slice(0, 40)}` }
    }
  }
  if (aceptarBaja && !tenant) return { ok: false, error: "--aceptar-baja requiere indicar --tenant." }
  return { ok: true, tenant, aceptarBaja }
}

/** El mensaje de error sólo pasa si es corto y no parece un volcado (JSON, URL) de Alegra. */
export function errorCorto(error: string | undefined): string | undefined {
  if (!error) return undefined
  const limpio = error.replace(/\s+/g, " ").trim()
  if (limpio.length > 120 || /[{}[\]]|https?:|@/.test(limpio)) return "detalle omitido (ver catalog_sync_log)"
  return limpio
}

export interface ResumenCuenta {
  cuenta: string
  ok: boolean
  parcial: boolean
  motivo?: string
  error?: string
  itemsSynced: number
  pareados?: number
  soloSecundaria?: number
  duplicados?: number
  sinCodigo?: number
}

export interface ResumenTenant {
  tenant: string
  ok: boolean
  parcial: boolean
  motivo?: string
  error?: string
  itemsSynced: number
  categoriesSynced: number
  cuentas?: ResumenCuenta[]
}

/** Resumen apto para logs públicos: conteos y estado; nunca el detalle crudo ni credenciales. */
export function resumir(tenant: string, r: SyncTenantResult): ResumenTenant {
  const cuentas: ResumenCuenta[] = (r.cuentas ?? []).map((c) => ({
    cuenta: c.cuenta,
    ok: c.ok,
    parcial: c.parcial === true,
    motivo: c.motivo,
    error: errorCorto(c.error),
    itemsSynced: c.itemsSynced,
    pareados: c.pareados,
    soloSecundaria: c.soloSecundaria,
    duplicados: c.duplicados,
    sinCodigo: c.sinCodigo,
  }))
  return {
    tenant,
    ok: r.ok,
    parcial: r.parcial === true || cuentas.some((c) => c.parcial),
    motivo: r.motivo,
    error: errorCorto(r.error),
    itemsSynced: r.itemsSynced,
    categoriesSynced: r.categoriesSynced,
    ...(cuentas.length ? { cuentas } : {}),
  }
}

/** Un tenant falló o quedó parcial (la guarda frenó una baja) → el workflow tiene que avisar. */
export const hayProblema = (r: ResumenTenant) => !r.ok || r.parcial

/** Hubo al menos una cuenta bien sincronizada: el Shop tiene algo que revalidar. */
export const conCambios = (r: ResumenTenant) => r.ok || (r.cuentas ?? []).some((c) => c.ok)

export interface ResultadoRunner {
  resumenes: ResumenTenant[]
  exitCode: 0 | 1
}

/** Cada cuántos ítems leídos de la principal se imprime una línea de avance. */
export const CADA_ITEMS_LOG = 1500

const nombreCuenta = (cuenta: string) => (cuenta === "principal" ? "cuenta principal" : `cuenta ${cuenta}`)

/**
 * Observador de avance que imprime líneas para el log del runner ("central-led · cuenta principal:
 * 6.000 ítems leídos"). Solo conteos y slugs: sin credenciales ni detalle de Alegra.
 */
export function logDeProgreso(
  tenant: string,
  log: (linea: string) => void = console.log,
): (e: EventoProgreso) => void {
  let proximo = CADA_ITEMS_LOG
  const n = (v: number) => v.toLocaleString("es-AR")
  return (e) => {
    if (e.tipo === "cuenta-inicio") {
      proximo = CADA_ITEMS_LOG
      log(`${tenant} · ${nombreCuenta(e.cuenta)}: empieza`)
    } else if (e.tipo === "lectura") {
      if (e.leidos < proximo) return
      log(`${tenant} · ${nombreCuenta(e.cuenta)}: ${n(e.leidos)} ítems leídos`)
      proximo = (Math.floor(e.leidos / CADA_ITEMS_LOG) + 1) * CADA_ITEMS_LOG
    } else {
      log(`${tenant} · ${nombreCuenta(e.cuenta)}: ${e.ok ? "terminó" : "falló"} (${n(e.itemsSynced)} ítems)`)
    }
  }
}

/**
 * Borra de la cola de re-lectura lo que la sync ya cubrió: cada cuenta (principal o secundaria)
 * que esta corrida leyó entera, terminó bien y no quedó parcial. Best-effort: si falla, la
 * cola se drena igual.
 */
async function limpiarCola(
  tenantId: string,
  r: SyncTenantResult,
  terminadas: Set<string>,
  inicio: Date,
  log?: (linea: string) => void,
) {
  if (r.continuar) return
  const principal = terminadas.has("principal") && r.parcial !== true
  const slugs = (r.cuentas ?? [])
    .filter((c) => c.ok && c.parcial !== true && terminadas.has(c.cuenta))
    .map((c) => c.cuenta)
  try {
    const n = await limpiarColaCubiertaPorSync(tenantId, { principal, slugs }, inicio)
    ;(log ?? console.log)(`[alegra-sync] tenant=${tenantId} cola_limpiada=${n}`)
  } catch (err) {
    console.warn(`[alegra-sync] tenant=${tenantId} limpiar cola falló: ${err instanceof Error ? err.name : "error"}`)
  }
}

/** Sincroniza COMPLETAS (principal + secundarias) las cuentas de cada tenant, de a uno. */
/**
 * Precios desde Alegra (0114): el cierre de la sync deja pendiente la sombra de las cuentas; el
 * runner (sin tope de 300 s) la completa por tramos, lote por lote en transacciones cortas (los
 * webhooks pasan entre lotes). Best-effort: un error no cambia el resultado de la sync.
 */
async function completarSombra(tenantId: string, log?: (linea: string) => void): Promise<void> {
  try {
    const r = await avanzarSombra(tenantId, { presupuestoMs: Number.POSITIVE_INFINITY })
    const pendientes = r.cuentas.filter((c) => c.pendiente).length
    if (r.cuentas.length > 0) (log ?? console.log)(`[alegra-sync] tenant=${tenantId} precios de Alegra: ${r.cuentas.length - pendientes} cuentas al día, ${pendientes} pendientes`)
  } catch (err) {
    console.error(`[alegra-sync] tenant=${tenantId} recálculo de precios de Alegra falló: ${err instanceof Error ? err.name : "error"}`)
  }
}

export async function correrSync(
  configs: TenantConfig[],
  opts: { aceptarBaja?: boolean; log?: (linea: string) => void } = {},
): Promise<ResultadoRunner> {
  const resumenes: ResumenTenant[] = []
  for (const cfg of configs) {
    let r: SyncTenantResult
    const log = logDeProgreso(cfg.id, opts.log)
    // Cuentas que esta corrida leyó ENTERAS (de su inicio a su fin). Una que venía terminada de un
    // cursor anterior no cuenta: se leyó antes de `inicio`. Se mira el evento porque el resultado
    // final pasa a ok:false para todo el tenant cuando falla una secundaria.
    const empezadas = new Set<string>()
    const terminadas = new Set<string>()
    const onProgreso = (e: EventoProgreso) => {
      if (e.tipo === "cuenta-inicio") empezadas.add(e.cuenta)
      else if (e.tipo === "cuenta-fin" && e.ok && empezadas.has(e.cuenta)) terminadas.add(e.cuenta)
      log(e)
    }
    const inicio = new Date()
    try {
      r = await syncTenant(cfg, "cron", { aceptarBaja: opts.aceptarBaja, onProgreso })
      for (let v = 1; r.continuar && v < MAX_VUELTAS; v++) {
        r = await syncTenant(cfg, "cron", { aceptarBaja: opts.aceptarBaja, onProgreso })
      }
      if (r.continuar) r = { ok: false, itemsSynced: r.itemsSynced, categoriesSynced: r.categoriesSynced, error: "sync_incompleta" }
    } catch (err) {
      console.error(`[alegra-sync] tenant=${cfg.id} error: ${err instanceof Error ? err.name : "error"}`)
      r = { ok: false, itemsSynced: 0, categoriesSynced: 0, error: "sync_failed" }
    }
    await limpiarCola(cfg.id, r, terminadas, inicio, opts.log)
    await completarSombra(cfg.id, opts.log)
    resumenes.push(resumir(cfg.id, r))
  }
  return { resumenes, exitCode: resumenes.some(hayProblema) ? 1 : 0 }
}
