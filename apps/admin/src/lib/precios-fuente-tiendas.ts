import { sql } from "drizzle-orm"
import { getDb, type Db } from "@/db"
import type { CambioPrecios } from "./precios-online-cambios"
import type { Tx } from "./precios-online-repo"
import { resolverSitiosDeCuentas } from "./precios-fuente-sitios"
import { extrasPublicos } from "./shop-destino"
import { getTenantByIdFromDb, type TenantConfig } from "./tenants"

// El CRM "por tienda" (change `precios-desde-listas-alegra`, E6). Cada tienda del tenant vende con
// los precios de UNA cuenta de Alegra: la principal (implícita en todo tenant, sitio principal) y
// cada secundaria configurada en `precios_fuente_cuenta`. El sitio de cada tienda se DEDUCE de las
// tiendas del tenant (`precios-fuente-sitios.ts`), no se pregunta. El modo de la cuenta dice
// si esa tienda muestra el cálculo del CRM (`calculo`) o la sombra de Alegra (`alegra`).
//
// Este módulo da, sin escribir nada:
//  - las tiendas con su modo (para los avisos "Los precios de <tienda> salen de Alegra <cuenta>");
//  - si el cálculo quedó SIN USO (ninguna tienda en `calculo`): sólo entonces se bloquea editarlo;
//  - los precios de la sombra por tienda para la grilla y la vista previa.
// No importa valores de `precios-online-repo` (sólo tipos) para no formar un ciclo: quien bloquea
// recibe el motivo y lanza su propio error.

type Ejecutor = Db | Tx
type Fila = Record<string, unknown>
const filas = async (ej: Ejecutor, q: ReturnType<typeof sql>): Promise<Fila[]> => [...((await ej.execute(q)) as unknown as Fila[])]

export type ModoFuente = "calculo" | "alegra"

export interface TiendaFuente {
  cuentaId: string
  /** Slug de la cuenta de Alegra (`principal` para la principal, como la vista por cuenta). */
  cuenta: string
  /** Nombre de la cuenta de Alegra ("Mar del Plata"). */
  cuentaNombre: string
  /** Nombre de la tienda ("Luz Atlántica"). */
  tienda: string
  principal: boolean
  modo: ModoFuente
  /**
   * Origen del sitio de la tienda, deducido de las tiendas del tenant (`resolverSitiosDeCuentas`):
   * la principal, el sitio principal del tenant; null = sin sitio (o, en la principal, tenant sin URL).
   */
  sitioOrigen: string | null
  /**
   * 0117 (tiendas-separadas, S1): el Shop de esta tienda sólo usa las sucursales de su cuenta.
   * false si la cuenta no tiene fila en `precios_fuente_cuenta`.
   */
  stockSoloPropio: boolean
  /**
   * Slugs de las sucursales asignadas a la cuenta (las "propias" de la tienda, mismo criterio que la
   * vista 0115 `sucursales_cuenta_shop`), por orden y slug. Vacío = la tienda no tiene sucursales.
   */
  sucursalesPropias: string[]
}

export const MSG_CALCULO_SIN_USO =
  "Ninguna tienda usa los precios calculados: todas toman los precios de Alegra. Para editar coeficientes, ajustes o costos retenidos, vuelva primero una tienda al cálculo en Fuente de precios, en la solapa Listas."

const hostDeOrigen = (origen: string): string => {
  try {
    return new URL(origen).host
  } catch {
    return origen
  }
}

/** "Los precios de Luz Atlántica salen de Alegra Mar del Plata." */
export const avisoTienda = (t: Pick<TiendaFuente, "tienda" | "cuentaNombre">) =>
  `Los precios de ${t.tienda} salen de Alegra ${t.cuentaNombre}.`

/** Nombre visible de la tienda de una cuenta: el tenant (principal), la marca del sitio extra o su host. */
export function nombreTienda(
  c: { principal: boolean; cuentaNombre: string; sitioOrigen: string | null },
  tenant: Pick<TenantConfig, "id" | "name" | "shopUrl" | "shopInternalUrl" | "shopDestinosExtra"> | null,
): string {
  if (c.principal) return tenant?.name?.trim() || c.cuentaNombre
  if (c.sitioOrigen && tenant) {
    const extra = extrasPublicos(tenant).find((e) => e.url.toLowerCase() === c.sitioOrigen)
    const marca = typeof extra?.marca?.nombre === "string" ? extra.marca.nombre.trim() : ""
    if (marca) return marca
  }
  if (c.sitioOrigen) return hostDeOrigen(c.sitioOrigen)
  return c.cuentaNombre
}

export interface CuentaConSitio {
  cuentaId: string
  slug: string
  /** Slug de la cuenta en la vista por cuenta (`principal` para la principal). */
  cuenta: string
  cuentaNombre: string
  principal: boolean
  /** La cuenta tiene fila en `precios_fuente_cuenta` (es una tienda configurada). */
  configurada: boolean
  modo: ModoFuente
  /** Sitio deducido (`resolverSitiosDeCuentas`); null = sin sitio. */
  sitioOrigen: string | null
  tienda: string
  /** 0117: ver `TiendaFuente.stockSoloPropio`. */
  stockSoloPropio: boolean
  /** Slugs de las sucursales asignadas a la cuenta, por orden y slug. */
  sucursalesPropias: string[]
}

/**
 * Principal + secundarias ACTIVAS del tenant con su sitio DEDUCIDO de las tiendas del tenant
 * (`resolverSitiosDeCuentas`: nunca se lee `sitio_origen` directo) y el nombre de su tienda.
 * Principal primero. Es la única lectura del sitio de cada cuenta: todo consumidor pasa por acá.
 */
export async function leerCuentasConSitio(
  tenantId: string,
  ej: Ejecutor = getDb(),
  tenant?: TenantConfig | null,
): Promise<CuentaConSitio[]> {
  const rows = await filas(
    ej,
    sql`SELECT a.id, a.slug, a.nombre, a.principal, f.cuenta_id AS fuente, f.modo, f.sitio_origen,
               coalesce(f.stock_solo_propio, false) AS stock_solo_propio,
               coalesce((SELECT array_agg(s.slug ORDER BY s.orden, s.slug) FROM sucursales s
                         WHERE s.tenant_id = a.tenant_id AND s.cuenta_alegra_id = a.id), '{}'::text[]) AS sucursales
        FROM alegra_cuentas a
        LEFT JOIN precios_fuente_cuenta f ON f.tenant_id = a.tenant_id AND f.cuenta_id = a.id
        WHERE a.tenant_id = ${tenantId} AND (a.principal OR a.activa)
        ORDER BY a.principal DESC, a.slug`,
  )
  const t = tenant === undefined ? await getTenantByIdFromDb(tenantId) : tenant
  const sitios = resolverSitiosDeCuentas(
    t,
    rows.map((r) => ({ id: String(r.id), slug: String(r.slug), principal: r.principal === true, sitioGuardado: r.sitio_origen ? String(r.sitio_origen) : null })),
  )
  return rows.map((r) => {
    const base = {
      principal: r.principal === true,
      cuentaNombre: String(r.nombre),
      sitioOrigen: sitios.get(String(r.id))?.sitio ?? null,
    }
    return {
      ...base,
      cuentaId: String(r.id),
      slug: String(r.slug),
      cuenta: base.principal ? "principal" : String(r.slug),
      configurada: r.fuente !== null && r.fuente !== undefined,
      tienda: nombreTienda(base, t),
      modo: r.modo === "alegra" ? "alegra" : "calculo",
      stockSoloPropio: r.stock_solo_propio === true,
      sucursalesPropias: Array.isArray(r.sucursales) ? (r.sucursales as unknown[]).map(String) : [],
    }
  })
}

/**
 * Tiendas del tenant: la principal (siempre, `calculo` si no tiene fila) y las secundarias ACTIVAS
 * con fila en `precios_fuente_cuenta` (las que tienen tienda configurada). Principal primero.
 */
export async function leerTiendasFuente(
  tenantId: string,
  ej: Ejecutor = getDb(),
  tenant?: TenantConfig | null,
): Promise<TiendaFuente[]> {
  return (await leerCuentasConSitio(tenantId, ej, tenant))
    .filter((c) => c.principal || c.configurada)
    .map((c) => ({
      cuentaId: c.cuentaId,
      cuenta: c.cuenta,
      cuentaNombre: c.cuentaNombre,
      tienda: c.tienda,
      principal: c.principal,
      modo: c.modo,
      sitioOrigen: c.sitioOrigen,
      stockSoloPropio: c.stockSoloPropio,
      sucursalesPropias: c.sucursalesPropias,
    }))
}

export interface ResumenFuente {
  tiendas: TiendaFuente[]
  /** Un aviso por tienda que vende con los precios de Alegra (vacío = todo como hoy). */
  avisos: string[]
  /** Tiendas que muestran el cálculo del CRM. */
  tiendasCalculo: string[]
  /** Ninguna tienda usa el cálculo: su edición queda bloqueada. */
  calculoBloqueado: boolean
}

/** Resumen puro para la UI. Sin tiendas (tenant sin cuentas de Alegra) = todo en cálculo. */
export function resumirFuente(tiendas: TiendaFuente[]): ResumenFuente {
  const enAlegra = tiendas.filter((t) => t.modo === "alegra")
  const enCalculo = tiendas.filter((t) => t.modo === "calculo")
  return {
    tiendas,
    avisos: enAlegra.map(avisoTienda),
    tiendasCalculo: enCalculo.map((t) => t.tienda),
    calculoBloqueado: tiendas.length > 0 && enCalculo.length === 0,
  }
}

/** Ninguna tienda usa el cálculo. Sin cuentas de Alegra el tenant sigue en cálculo. */
export async function calculoSinUso(tenantId: string, ej: Ejecutor = getDb()): Promise<boolean> {
  const [r] = await filas(
    ej,
    sql`SELECT count(*)::int AS tiendas,
               count(*) FILTER (WHERE coalesce(f.modo, 'calculo') = 'calculo')::int AS en_calculo
        FROM alegra_cuentas a
        LEFT JOIN precios_fuente_cuenta f ON f.tenant_id = a.tenant_id AND f.cuenta_id = a.id
        WHERE a.tenant_id = ${tenantId} AND (a.principal OR (a.activa AND f.cuenta_id IS NOT NULL))`,
  )
  return Number(r?.tiendas ?? 0) > 0 && Number(r?.en_calculo ?? 0) === 0
}

// Operaciones que sólo cambian el resultado del cálculo. La estructura de las listas (alta, baja,
// nombre, orden, activa, privada, referencia), los medios de pago (`setCondicion`) y los enlaces de
// listas privadas (`setMapeo`) siguen rigiendo con los precios de Alegra: no se bloquean.
const OPS_DEL_CALCULO = new Set<CambioPrecios["op"]>(["upsertOverride", "borrarOverride", "ajusteProductos", "setUmbrales", "restaurarAjustes"])

/**
 * Si los cambios editan el cálculo. `coeficientes` = coeficiente vigente por lista: editar una lista
 * con el MISMO coeficiente (el formulario lo manda siempre) no es editar el cálculo.
 */
export function tocaElCalculo(cambios: readonly CambioPrecios[], coeficientes: ReadonlyMap<string, string>): boolean {
  return cambios.some((c) => {
    if (OPS_DEL_CALCULO.has(c.op)) return true
    if (c.op === "editarLista" && c.coeficiente !== undefined) {
      const vigente = coeficientes.get(c.listaId)
      return vigente === undefined || Number(vigente) !== Number(c.coeficiente)
    }
    return false
  })
}

/**
 * Motivo para rechazar los cambios (null = se pueden aplicar). Se llama DENTRO de la transacción,
 * con el lock de precios del tenant tomado: el cambio de modo usa el mismo lock.
 */
export async function motivoBloqueoCambios(ej: Ejecutor, tenantId: string, cambios: readonly CambioPrecios[]): Promise<string | null> {
  if (!(await calculoSinUso(tenantId, ej))) return null
  const ids = cambios.flatMap((c) => (c.op === "editarLista" && c.coeficiente !== undefined ? [c.listaId] : []))
  const coeficientes = new Map<string, string>()
  if (ids.length > 0) {
    const rows = await filas(
      ej,
      sql`SELECT id::text AS id, coeficiente::text AS coeficiente FROM listas_precio_online
          WHERE tenant_id = ${tenantId} AND id::text IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`,
    )
    for (const r of rows) coeficientes.set(String(r.id), String(r.coeficiente))
  }
  return tocaElCalculo(cambios, coeficientes) ? MSG_CALCULO_SIN_USO : null
}

/** Motivo para rechazar la aprobación de costos retenidos (sólo cambian el cálculo). */
export async function motivoBloqueoRetenidos(ej: Ejecutor, tenantId: string): Promise<string | null> {
  return (await calculoSinUso(tenantId, ej)) ? MSG_CALCULO_SIN_USO : null
}

// ── Precios de la sombra por tienda (grilla y vista previa) ──

export interface PrecioTienda {
  cuentaId: string
  /** El producto tiene ítem vigente en la cuenta (false = sin stock en esa tienda). */
  enCuenta: boolean
  /** 'ok' | 'fuera_de_cuenta' | 'sin_referencia' | 'par_ambiguo' | 'item_inactivo' | null. */
  motivo: string | null
  /** Neto por lista web (id de lista online → precio). Públicas y privadas. */
  precios: Record<string, number>
}

/**
 * Precios de `catalog_precios_web_alegra` de los productos `ids` en las cuentas `cuentaIds`.
 * Devuelve alegraId → (cuentaId → PrecioTienda). Un producto sin fila en la sombra de una cuenta
 * no aparece (la tienda en `alegra` no lo muestra: falla cerrado).
 */
export async function preciosDeSombra(
  tenantId: string,
  ids: readonly string[],
  cuentaIds: readonly string[],
  ej: Ejecutor = getDb(),
): Promise<Map<string, Map<string, PrecioTienda>>> {
  const out = new Map<string, Map<string, PrecioTienda>>()
  if (ids.length === 0 || cuentaIds.length === 0) return out
  const rows = await filas(
    ej,
    sql`SELECT w.alegra_id, w.cuenta_id::text AS cuenta_id, w.en_cuenta, w.motivo,
               w.precios_online || w.precios_online_privados AS precios
        FROM catalog_precios_web_alegra w
        WHERE w.tenant_id = ${tenantId}
          AND w.cuenta_id::text IN (${sql.join(cuentaIds.map((c) => sql`${c}`), sql`, `)})
          AND w.alegra_id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`,
  )
  for (const r of rows) {
    const precios: Record<string, number> = {}
    for (const e of Array.isArray(r.precios) ? (r.precios as { idPriceList?: unknown; price?: unknown }[]) : []) {
      const p = typeof e.price === "string" ? Number(e.price) : e.price
      if (typeof p === "number" && Number.isFinite(p) && p > 0 && e.idPriceList) precios[String(e.idPriceList)] = p
    }
    const alegraId = String(r.alegra_id)
    const porCuenta = out.get(alegraId) ?? new Map<string, PrecioTienda>()
    porCuenta.set(String(r.cuenta_id), {
      cuentaId: String(r.cuenta_id),
      enCuenta: r.en_cuenta === true,
      motivo: r.motivo ? String(r.motivo) : null,
      precios,
    })
    out.set(alegraId, porCuenta)
  }
  return out
}

/** Tiendas en `alegra` y los precios de la sombra de `ids` para cada una, como JSON para la UI. */
export interface FuentePorTienda {
  resumen: ResumenFuente
  /** alegraId → precios por tienda en `alegra` (sólo esas: las de `calculo` muestran el cálculo). */
  precios: Record<string, PrecioTienda[]>
}

export async function fuentePorTienda(tenantId: string, ids: readonly string[], ej: Ejecutor = getDb()): Promise<FuentePorTienda> {
  const resumen = resumirFuente(await leerTiendasFuente(tenantId, ej))
  const enAlegra = resumen.tiendas.filter((t) => t.modo === "alegra").map((t) => t.cuentaId)
  const mapa = await preciosDeSombra(tenantId, ids, enAlegra, ej)
  const precios: Record<string, PrecioTienda[]> = {}
  for (const id of ids) {
    const porCuenta = mapa.get(id)
    precios[id] = enAlegra.map((c) => porCuenta?.get(c) ?? { cuentaId: c, enCuenta: false, motivo: null, precios: {} })
  }
  return { resumen, precios }
}

/** Para la vista previa: la fuente de los productos de la muestra. */
export async function fuenteDeMuestra(tenantId: string, muestra: readonly { alegraId: string }[]): Promise<FuentePorTienda> {
  return fuentePorTienda(tenantId, [...new Set(muestra.map((m) => m.alegraId))])
}
