import { MSG_SYNC_EN_CURSO } from "./alegra-sync-guarda"
import { PRESUPUESTO_TRAMO_MS, syncTenant, type Progreso, type SyncTenantResult } from "./alegra-sync-tenant"
import { estadoFuentePorCuenta } from "./precios-fuente-modo"
import type { TenantConfig } from "./tenants"

// "Traer precios de Alegra ahora" (change `precios-desde-listas-alegra`, E3, design D8): la MISMA
// corrida por tramos que "Sincronizar con Alegra" (`syncTenant`: la principal y después cada
// secundaria activa, trigger `manual`). La sync ya re-materializa los precios desde Alegra de cada
// cuenta y avisa a los Shops al cerrar. Si ya hay una corrida en curso (cursor del tenant tomado o
// `abrirCorrida` de una cuenta ocupada), no se inicia otra. Al terminar devuelve, por cuenta, el
// fin de la última lectura completa. Sólo lee Alegra: nada se escribe allá.

export const MSG_LECTURA_EN_CURSO = "Ya hay una lectura de Alegra en curso. Inténtelo en unos minutos."
export const MSG_LECTURA_FALLO = "No se pudo completar la lectura de Alegra. Inténtelo nuevamente en unos minutos."

export interface LecturaCuenta {
  id: string
  slug: string
  nombre: string
  principal: boolean
  ultimaLecturaCompleta: string | null
}

export type RespuestaTraer =
  | { status: 200; cuerpo: { ok: true; continuar: true; progreso: Progreso | null } }
  | { status: 200; cuerpo: { ok: true; continuar: false; cuentas: LecturaCuenta[]; parcial: boolean } }
  | { status: 409 | 502; cuerpo: { ok: false; error: string; cuentas?: LecturaCuenta[] } }

export function corridaEnCurso(r: SyncTenantResult): boolean {
  return r.error === MSG_SYNC_EN_CURSO || (r.cuentas ?? []).some((c) => c.error === MSG_SYNC_EN_CURSO)
}

export async function lecturasPorCuenta(tenantId: string): Promise<LecturaCuenta[]> {
  const { cuentas } = await estadoFuentePorCuenta(tenantId)
  return cuentas.map((c) => ({ id: c.id, slug: c.slug, nombre: c.nombre, principal: c.principal, ultimaLecturaCompleta: c.ultimaLecturaCompleta }))
}

export interface DepsTraer {
  sync?: (cfg: TenantConfig) => Promise<SyncTenantResult>
}

/** Un tramo de la lectura. La UI vuelve a llamar mientras `continuar` sea true. */
export async function traerPreciosTramo(cfg: TenantConfig, deps: DepsTraer = {}): Promise<RespuestaTraer> {
  const r = await (deps.sync ?? ((c) => syncTenant(c, "manual", { presupuestoMs: PRESUPUESTO_TRAMO_MS })))(cfg)
  if (corridaEnCurso(r)) return { status: 409, cuerpo: { ok: false, error: MSG_LECTURA_EN_CURSO } }
  if (r.ok && r.continuar) return { status: 200, cuerpo: { ok: true, continuar: true, progreso: r.progreso ?? null } }
  const cuentas = await lecturasPorCuenta(cfg.id)
  if (!r.ok) return { status: 502, cuerpo: { ok: false, error: MSG_LECTURA_FALLO, cuentas } }
  const parcial = !!r.parcial || (r.cuentas ?? []).some((c) => c.parcial)
  return { status: 200, cuerpo: { ok: true, continuar: false, cuentas, parcial } }
}
