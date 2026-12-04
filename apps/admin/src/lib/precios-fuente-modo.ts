import { sql } from "drizzle-orm"
import { getDb, type Db } from "@/db"
import { avisarShop } from "./aviso-shop"
import { CUENTA_ALEGRA_PRINCIPAL } from "./alegra-contacts-repo"
import { leerListasDeAlegra, type ListasDeAlegra } from "./listas-alegra-selector"
import { conTimeouts, estadoSombra, type EstadoSombra } from "./precios-alegra-sombra"
import { aprobacionVigente } from "./precios-fuente-informe-calc"
import { leerCuentasConSitio } from "./precios-fuente-tiendas"
import { huellaActual, leerAprobacion, MSG_CUENTA_INFORME, ultimaCorridaCompleta } from "./precios-fuente-informe"
import { lockTenant, PreciosOnlineError, type Tx, type UsuarioActor } from "./precios-online-repo"
import { getTenantByIdFromDb, type TenantConfig } from "./tenants"

// Modo de precios de una cuenta (change `precios-desde-listas-alegra`, E3): `calculo` (hoy) o
// `alegra` (la tienda de esa cuenta vende con los precios tomados de las listas de Alegra).
//
// Pasar a `alegra` exige la configuración completa: cada lista web activa (pública y privada) con
// un vínculo a una lista que exista en ESA cuenta de Alegra, la lista de referencia vinculada, (en
// una secundaria) una corrida completa OK, la sombra de la cuenta completa y vigente (recalculada
// por tramos ANTES, fuera de esta operación: `avanzarSombra`) y el informe de comparación aprobado.
// En UNA transacción corta, bajo el lock de precios del tenant y con timeouts: re-verifica los
// requisitos, compara la huella actual con la aprobada (lo que se activa es lo que se aprobó: si
// cambió, 409 `informe_cambio`), cambia el modo y deja historial `fuente_modo`. Nada de recalcular
// la cuenta adentro (incidente del 2026-12-03). Después avisa al Shop. Si algo falla, el modo no
// cambia. Volver a `calculo` no pide requisitos (la pantalla muestra antes los costos retenidos).
// Nada se escribe en Alegra.

type Ejecutor = Db | Tx
type Fila = Record<string, unknown>
const filas = async (ej: Ejecutor, q: ReturnType<typeof sql>): Promise<Fila[]> => [...((await ej.execute(q)) as unknown as Fila[])]

export type Modo = "calculo" | "alegra"

export const MSG_CONFIRMAR = "Confirme el cambio de la fuente de precios."
export const MSG_ACTIVACION_RECHAZADA = (tienda: string) =>
  `No se puede pasar ${tienda} a los precios de Alegra todavía. Complete lo que falta e inténtelo nuevamente.`
export const MSG_RESULTADO_CAMBIO =
  "Los precios tomados de Alegra cambiaron desde que aprobó el informe. Vuelva a generarlo, revíselo y apruébelo nuevamente."

export const FALTA = {
  sinVinculo: (cuenta: string, listas: string[]) => `Falta indicar la lista de Alegra de ${cuenta} para: ${listas.join(", ")}.`,
  vinculoInvalido: (cuenta: string, listas: string[]) =>
    `La lista de Alegra vinculada ya no existe en ${cuenta} para: ${listas.join(", ")}. Seleccione otra.`,
  listasNoLeidas: (cuenta: string) => `No se pudieron leer las listas de Alegra de ${cuenta}. Inténtelo nuevamente en unos minutos.`,
  sinReferencia: "No hay una lista de referencia activa. Marque una lista como referencia.",
  referenciaSinVinculo: (cuenta: string, lista: string) => `La lista de referencia ${lista} no tiene lista de Alegra de ${cuenta}.`,
  sinCorrida: (cuenta: string) => `Todavía no hay una lectura completa de Alegra de ${cuenta}. Use Traer precios de Alegra ahora.`,
  sombraPendiente: (cuenta: string, procesados: number, total: number) =>
    `Los precios de Alegra de ${cuenta} se están preparando (${procesados.toLocaleString("es-AR")} de ${total.toLocaleString("es-AR")} productos). Espere a que terminen e inténtelo nuevamente.`,
  sinInforme: (tienda: string) => `Apruebe el informe de comparación de ${tienda} antes de activar.`,
  informeVencido: (tienda: string) =>
    `El informe aprobado de ${tienda} ya no está vigente: los precios cambiaron. Genérelo de nuevo, revíselo y apruébelo.`,
} as const

export interface CuentaModo {
  id: string
  slug: string
  nombre: string
  principal: boolean
  modo: Modo
}

export interface DepsModo {
  leerListas?: (base: TenantConfig) => Promise<ListasDeAlegra>
  tenant?: (tenantId: string) => Promise<TenantConfig | null>
  avisar?: (tenantId: string) => Promise<unknown>
}

async function cuentaDelTenant(ej: Ejecutor, tenantId: string, cuentaId: string): Promise<CuentaModo> {
  const [c] = await filas(
    ej,
    sql`SELECT a.id, a.slug, a.nombre, a.principal, a.activa, f.modo
        FROM alegra_cuentas a
        LEFT JOIN precios_fuente_cuenta f ON f.tenant_id = a.tenant_id AND f.cuenta_id = a.id
        WHERE a.tenant_id = ${tenantId} AND a.id = ${cuentaId}::uuid`,
  )
  if (!c || (!c.principal && !c.activa)) throw new PreciosOnlineError(404, "cuenta_no_existe", MSG_CUENTA_INFORME)
  return { id: String(c.id), slug: String(c.slug), nombre: String(c.nombre), principal: c.principal === true, modo: c.modo === "alegra" ? "alegra" : "calculo" }
}

/** Costos retenidos pendientes del tenant (se muestran antes de volver al cálculo). Sólo la cantidad. */
export async function contarRetenidos(tenantId: string, ej: Ejecutor = getDb()): Promise<number> {
  const [r] = await filas(ej, sql`SELECT count(*)::int AS n FROM precios_online_retenciones WHERE tenant_id = ${tenantId} AND estado = 'pendiente'`)
  return Number(r?.n ?? 0)
}

/** Sombra pendiente de la cuenta (null = completa y vigente). Sin fila de fuente = nunca calculada. */
async function sombraFaltante(ej: Ejecutor, tenantId: string, cuenta: CuentaModo): Promise<string | null> {
  const [e] = await estadoSombra(tenantId, cuenta.id, ej)
  if (e && !e.pendiente) return null
  return FALTA.sombraPendiente(cuenta.nombre, e?.procesados ?? 0, e?.total ?? 0)
}

/**
 * Requisitos que dependen sólo de la base (se re-verifican dentro de la transacción). `huella`
 * false omite la vigencia del informe: dentro de la transacción se compara aparte (409 propio).
 */
async function faltantesDeBase(ej: Ejecutor, tenantId: string, cuenta: CuentaModo, opts: { huella: boolean } = { huella: true }): Promise<string[]> {
  const out: string[] = []
  const listas = await filas(
    ej,
    sql`SELECT l.nombre, l.es_referencia, v.alegra_price_list_id
        FROM listas_precio_online l
        LEFT JOIN lista_precio_fuente_alegra v ON v.tenant_id = l.tenant_id AND v.lista_id = l.id AND v.cuenta_id = ${cuenta.id}::uuid
        WHERE l.tenant_id = ${tenantId} AND l.activa
        ORDER BY l.orden, l.nombre`,
  )
  const sinVinculo = listas.filter((l) => !l.alegra_price_list_id).map((l) => String(l.nombre))
  if (sinVinculo.length > 0) out.push(FALTA.sinVinculo(cuenta.nombre, sinVinculo))
  const ref = listas.find((l) => l.es_referencia === true)
  if (!ref) out.push(FALTA.sinReferencia)
  else if (!ref.alegra_price_list_id) out.push(FALTA.referenciaSinVinculo(cuenta.nombre, String(ref.nombre)))
  if (!cuenta.principal && !(await ultimaCorridaCompleta(ej, tenantId, cuenta))) out.push(FALTA.sinCorrida(cuenta.nombre))
  const sombra = await sombraFaltante(ej, tenantId, cuenta)
  if (sombra) out.push(sombra)
  const aprobacion = await leerAprobacion(ej, tenantId, cuenta.id)
  if (!aprobacion.huella) out.push(FALTA.sinInforme(cuenta.nombre))
  else if (opts.huella && !aprobacionVigente(aprobacion.huella, await huellaActual(ej, tenantId, cuenta))) out.push(FALTA.informeVencido(cuenta.nombre))
  return out
}

/** Vínculos que apuntan a listas que Alegra ya no devuelve en ESA cuenta (lectura en vivo). */
async function faltantesDeAlegra(tenantId: string, cuenta: CuentaModo, deps: DepsModo): Promise<string[]> {
  const vinculos = await filas(
    getDb(),
    sql`SELECT l.nombre, v.alegra_price_list_id
        FROM lista_precio_fuente_alegra v
        JOIN listas_precio_online l ON l.tenant_id = v.tenant_id AND l.id = v.lista_id
        WHERE v.tenant_id = ${tenantId} AND v.cuenta_id = ${cuenta.id}::uuid AND l.activa
        ORDER BY l.orden, l.nombre`,
  )
  if (vinculos.length === 0) return []
  const base = await (deps.tenant ?? getTenantByIdFromDb)(tenantId)
  const api: ListasDeAlegra = base ? await (deps.leerListas ?? ((b) => leerListasDeAlegra(b)))(base) : { porCuenta: {}, cuentasFallidas: [CUENTA_ALEGRA_PRINCIPAL] }
  const clave = cuenta.principal ? CUENTA_ALEGRA_PRINCIPAL : cuenta.slug
  const disponibles = api.porCuenta[clave]
  if (!disponibles) return [FALTA.listasNoLeidas(cuenta.nombre)]
  const ids = new Set(disponibles.map((l) => String(l.alegraId)))
  const invalidos = vinculos.filter((v) => !ids.has(String(v.alegra_price_list_id))).map((v) => String(v.nombre))
  return invalidos.length > 0 ? [FALTA.vinculoInvalido(cuenta.nombre, invalidos)] : []
}

export interface Requisitos {
  cuenta: CuentaModo
  faltantes: string[]
  retenidos: number
}

/** Lo que falta para pasar la cuenta a `alegra` (vacío = se puede) y los costos retenidos. */
export async function requisitosActivacion(tenantId: string, cuentaId: string, deps: DepsModo = {}): Promise<Requisitos> {
  const db = getDb()
  const cuenta = await cuentaDelTenant(db, tenantId, cuentaId)
  const [base, alegra, retenidos] = await Promise.all([faltantesDeBase(db, tenantId, cuenta), faltantesDeAlegra(tenantId, cuenta, deps), contarRetenidos(tenantId, db)])
  return { cuenta, faltantes: [...base, ...alegra], retenidos }
}

async function historialModo(tx: Tx, tenantId: string, usuario: UsuarioActor, cuenta: CuentaModo, antes: Modo, despues: Modo, extra: Record<string, unknown> = {}) {
  await tx.execute(sql`
    INSERT INTO precios_online_cambios (tenant_id, tipo, objeto, lista_id, antes, despues, usuario, creado_at)
    VALUES (${tenantId}, 'fuente_modo', ${`fuente-modo:${cuenta.id}`}, NULL,
            ${JSON.stringify({ cuentaId: cuenta.id, cuenta: cuenta.slug, cuentaNombre: cuenta.nombre, modo: antes })}::jsonb,
            ${JSON.stringify({ cuentaId: cuenta.id, cuenta: cuenta.slug, cuentaNombre: cuenta.nombre, modo: despues, ...extra })}::jsonb,
            ${usuario.email || usuario.id}, clock_timestamp())`)
}

export interface ResultadoModo {
  cuentaId: string
  modo: Modo
  cambio: boolean
  /** El Shop recibió el aviso (false: se actualizará solo con el próximo aviso o al vencer su caché). */
  avisado: boolean
}

/**
 * Cambia el modo de una cuenta. `alegra`: requisitos completos + materialización + modo + historial
 * en una transacción; después, aviso al Shop. `calculo`: modo + historial; aviso. Idempotente: el
 * mismo modo no hace nada.
 */
export async function cambiarModo(
  tenantId: string,
  usuario: UsuarioActor,
  entrada: { cuentaId: string; modo: Modo; confirmar: boolean },
  deps: DepsModo = {},
): Promise<ResultadoModo> {
  if (!entrada.confirmar) throw new PreciosOnlineError(422, "confirmar", MSG_CONFIRMAR)
  const db = getDb()
  const previa = await cuentaDelTenant(db, tenantId, entrada.cuentaId)
  if (previa.modo === entrada.modo) return { cuentaId: previa.id, modo: previa.modo, cambio: false, avisado: false }

  if (entrada.modo === "alegra") {
    // La lectura de Alegra va fuera de la transacción (puede tardar).
    const deAlegra = await faltantesDeAlegra(tenantId, previa, deps)
    if (deAlegra.length > 0) throw new PreciosOnlineError(409, "configuracion_incompleta", MSG_ACTIVACION_RECHAZADA(previa.nombre), { faltantes: deAlegra })
  }

  // Transacción corta: sólo verificar y cambiar el modo. Con timeouts: si un lote de la sombra
  // tiene el lock, se espera a lo sumo ese lote.
  const cuenta = await db.transaction((tx0) =>
    conTimeouts(tx0, async (tx) => {
      await lockTenant(tx, tenantId)
      const c = await cuentaDelTenant(tx, tenantId, entrada.cuentaId)
      if (c.modo === entrada.modo) return null
      if (entrada.modo === "alegra") {
        const faltantes = await faltantesDeBase(tx, tenantId, c, { huella: false })
        if (faltantes.length > 0) throw new PreciosOnlineError(409, "configuracion_incompleta", MSG_ACTIVACION_RECHAZADA(c.nombre), { faltantes })
        // Lo que se activa es lo que se aprobó: la sombra ya está completa, sólo se compara la huella.
        const aprobada = (await leerAprobacion(tx, tenantId, c.id)).huella
        const actual = await huellaActual(tx, tenantId, c)
        if (!aprobacionVigente(aprobada, actual)) throw new PreciosOnlineError(409, "informe_cambio", MSG_RESULTADO_CAMBIO)
        await tx.execute(sql`
          UPDATE precios_fuente_cuenta
          SET modo = 'alegra', modo_cambiado_at = now(), modo_cambiado_por = ${usuario.email || usuario.id}, updated_at = now()
          WHERE tenant_id = ${tenantId} AND cuenta_id = ${c.id}::uuid`)
        await historialModo(tx, tenantId, usuario, c, "calculo", "alegra", { huella: actual })
      } else {
        const retenidos = await contarRetenidos(tenantId, tx)
        await tx.execute(sql`
          UPDATE precios_fuente_cuenta
          SET modo = 'calculo', modo_cambiado_at = now(), modo_cambiado_por = ${usuario.email || usuario.id}, updated_at = now()
          WHERE tenant_id = ${tenantId} AND cuenta_id = ${c.id}::uuid`)
        await historialModo(tx, tenantId, usuario, c, "alegra", "calculo", { retenidos })
      }
      return c
    }),
  )
  if (!cuenta) return { cuentaId: previa.id, modo: entrada.modo, cambio: false, avisado: false }

  // Después del commit: el Shop descarta su caché del catálogo.
  let avisado = false
  try {
    await (deps.avisar ?? avisarShop)(tenantId)
    avisado = true
  } catch (err) {
    console.warn(`[precios-fuente] tenant=${tenantId} aviso al Shop falló: ${err instanceof Error ? err.name : "error"}`)
  }
  return { cuentaId: cuenta.id, modo: entrada.modo, cambio: true, avisado }
}

// ── Estado por cuenta (panel "Fuente de precios por tienda") ──

export interface EstadoCuentaFuente {
  id: string
  slug: string
  nombre: string
  principal: boolean
  modo: Modo
  configurada: boolean
  /** Nombre de la tienda que vende con los precios de la cuenta ("Luz Atlántica"). */
  tienda: string
  /** Sitio deducido de la tienda (`resolverSitiosDeCuentas`); null = sin sitio. */
  sitio: string | null
  alerta: string | null
  /** Fin de la última lectura completa de Alegra de la cuenta (ISO) o null. */
  ultimaLecturaCompleta: string | null
  informeAprobadoAt: string | null
  informeAprobadoPor: string | null
  modoCambiadoAt: string | null
  modoCambiadoPor: string | null
  /** Recálculo de los precios de Alegra de la cuenta (null = la cuenta no está configurada). */
  sombra: Pick<EstadoSombra, "pendiente" | "procesados" | "total" | "completaAt"> | null
}

const iso = (v: unknown): string | null => (v ? new Date(v as string).toISOString() : null)

/** Principal + secundarias activas con su modo, alerta, última lectura completa y aprobación. */
export async function estadoFuentePorCuenta(tenantId: string, ej: Ejecutor = getDb()): Promise<{ cuentas: EstadoCuentaFuente[]; retenidos: number }> {
  const rows = await filas(
    ej,
    sql`SELECT a.id, a.slug, a.nombre, a.principal,
               f.cuenta_id AS fuente, f.modo, f.alerta, f.informe_aprobado_at, f.informe_aprobado_por,
               f.modo_cambiado_at, f.modo_cambiado_por,
               (SELECT max(l.finished_at) FROM catalog_sync_log l
                WHERE l.tenant_id = a.tenant_id AND l.status = 'ok'
                  AND (CASE WHEN a.principal THEN l.cuenta_id IS NULL ELSE l.cuenta_id = a.id END)) AS ultima
        FROM alegra_cuentas a
        LEFT JOIN precios_fuente_cuenta f ON f.tenant_id = a.tenant_id AND f.cuenta_id = a.id
        WHERE a.tenant_id = ${tenantId} AND (a.principal OR a.activa)
        ORDER BY a.principal DESC, a.slug`,
  )
  const sombras = new Map((await estadoSombra(tenantId, null, ej)).map((e) => [e.cuentaId, e]))
  const conSitio = new Map((await leerCuentasConSitio(tenantId, ej)).map((c) => [c.cuentaId, c]))
  const cuentas = rows.map((r) => ({
    id: String(r.id),
    slug: String(r.slug),
    nombre: String(r.nombre),
    principal: r.principal === true,
    modo: (r.modo === "alegra" ? "alegra" : "calculo") as Modo,
    configurada: r.fuente !== null && r.fuente !== undefined,
    tienda: conSitio.get(String(r.id))?.tienda ?? String(r.nombre),
    sitio: conSitio.get(String(r.id))?.sitioOrigen ?? null,
    alerta: r.alerta ? String(r.alerta) : null,
    ultimaLecturaCompleta: iso(r.ultima),
    informeAprobadoAt: iso(r.informe_aprobado_at),
    informeAprobadoPor: r.informe_aprobado_por ? String(r.informe_aprobado_por) : null,
    modoCambiadoAt: iso(r.modo_cambiado_at),
    modoCambiadoPor: r.modo_cambiado_por ? String(r.modo_cambiado_por) : null,
    sombra: (() => {
      const e = sombras.get(String(r.id))
      return e ? { pendiente: e.pendiente, procesados: e.procesados, total: e.total, completaAt: e.completaAt } : null
    })(),
  }))
  return { cuentas, retenidos: await contarRetenidos(tenantId, ej) }
}
