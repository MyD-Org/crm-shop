import { sql } from "drizzle-orm"
import { getDb, type Db } from "@/db"
import { CUENTA_ALEGRA_PRINCIPAL } from "./alegra-contacts-repo"
import type { ParIvaDistinto } from "./alegra-sync-cuenta"
import {
  aCsv,
  aprobacionVigente,
  armarHuella,
  diferenciaPct,
  esDiferencia,
  saltoDeEscala,
  UMBRAL_DIFERENCIA_PCT,
  type FilaCsv,
} from "./precios-fuente-informe-calc"
import { estadoSombra } from "./precios-alegra-sombra"
import { lockTenant, PreciosOnlineError, type Tx, type UsuarioActor } from "./precios-online-repo"

// Informe de comparación de la fuente de precios (change `precios-desde-listas-alegra`, E3).
// Sólo lectura: compara, para UNA cuenta y por cada lista web, lo que hoy muestra su tienda (el
// cálculo en modo `calculo`, la sombra en modo `alegra`) contra los precios tomados de Alegra (la
// sombra, `catalog_precios_web_alegra`). Nada se escribe en Alegra y el costo nunca aparece.
//
// Huella: `<id de la última corrida completa>.<sha256 del resultado>` (ver
// precios-fuente-informe-calc.ts). La aprobación guarda usuario, fecha y huella en
// `precios_fuente_cuenta` y deja historial `fuente_informe_aprobado`; vence si el resultado cambia.

type Ejecutor = Db | Tx
type Fila = Record<string, unknown>

const filas = async (ej: Ejecutor, q: ReturnType<typeof sql>): Promise<Fila[]> => [...((await ej.execute(q)) as unknown as Fila[])]
const num = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null)
const txt = (v: unknown): string | null => (v === null || v === undefined ? null : String(v))

export const MSG_CUENTA_INFORME = "La cuenta de Alegra indicada no existe o no está activa."
export const MSG_SOMBRA_PENDIENTE =
  "Los precios de Alegra de esta tienda todavía se están preparando. Espere a que terminen, vuelva a generar el informe y apruébelo."
export const MSG_HUELLA_DISTINTA =
  "El informe cambió desde que lo generó. Vuelva a generarlo, revíselo y apruébelo nuevamente."

/** Ventana de ventas que se informa para los productos fuera de cuenta. */
export const DIAS_VENTAS = 90

export interface CuentaInforme {
  id: string
  slug: string
  nombre: string
  principal: boolean
  modo: "calculo" | "alegra"
  configurada: boolean
}

export interface ListaInforme {
  listaId: string
  nombre: string
  privada: boolean
  esReferencia: boolean
  vinculo: { alegraPriceListId: string; nombre: string } | null
  conPrecioMostrado: number
  conPrecioAlegra: number
  diferencias: number
  saltos: number
}

export interface Producto {
  alegraId: string
  codigo: string | null
  nombre: string
}

export interface DiferenciaInforme extends Producto {
  listaId: string
  lista: string
  mostrado: number | null
  alegra: number | null
  diferenciaPct: number | null
  salto: string | null
}

export interface Informe {
  cuenta: CuentaInforme
  generadoAt: string
  /** Última corrida completa OK de la cuenta (la principal: la de su sync; NULL = nunca). */
  corrida: { id: string; terminadaAt: string | null } | null
  umbralPct: number
  listas: ListaInforme[]
  resumen: {
    productos: number
    enCuenta: number
    fueraDeCuenta: number
    sinReferencia: number
    sinCalcular: number
    diferencias: number
    saltos: number
    campanias: number
    paresAmbiguos: number
    ivaDistinto: number
    vinculosFaltantes: number
  }
  vinculosFaltantes: { listaId: string; nombre: string; privada: boolean; esReferencia: boolean }[]
  sinReferencia: (Producto & { precioMostrado: number | null })[]
  fueraDeCuenta: (Producto & { motivo: string | null; stock: number | null; ventas90: number })[]
  diferencias: DiferenciaInforme[]
  campanias: (Producto & { campania: string; pct: number; inicio: string; fin: string; precioAlegra: number | null; precioCampania: number | null })[]
  paresAmbiguos: (Producto & { items: string[] })[]
  ivaDistinto: ParIvaDistinto[]
  /** Productos vendibles sin fila en la sombra (la cuenta nunca se materializó). */
  sinCalcular: number
  /**
   * Recálculo de los precios de Alegra de la cuenta (0114). `pendiente` = la sombra no está
   * completa y vigente: el informe es provisorio y no se puede aprobar.
   */
  sombra: { pendiente: boolean; procesados: number; total: number; completaAt: string | null }
  huella: string
}

async function cuentaDelTenant(ej: Ejecutor, tenantId: string, cuentaId: string): Promise<CuentaInforme> {
  const [c] = await filas(
    ej,
    sql`SELECT a.id, a.slug, a.nombre, a.principal, a.activa, f.modo, f.cuenta_id AS fuente
        FROM alegra_cuentas a
        LEFT JOIN precios_fuente_cuenta f ON f.tenant_id = a.tenant_id AND f.cuenta_id = a.id
        WHERE a.tenant_id = ${tenantId} AND a.id = ${cuentaId}::uuid`,
  )
  if (!c || (!c.principal && !c.activa)) throw new PreciosOnlineError(404, "cuenta_no_existe", MSG_CUENTA_INFORME)
  return {
    id: String(c.id),
    slug: String(c.slug),
    nombre: String(c.nombre),
    principal: c.principal === true,
    modo: c.modo === "alegra" ? "alegra" : "calculo",
    configurada: c.fuente !== null && c.fuente !== undefined,
  }
}

/** Última corrida completa OK de la cuenta (`catalog_sync_log`; la principal tiene `cuenta_id` NULL). */
export async function ultimaCorridaCompleta(
  ej: Ejecutor,
  tenantId: string,
  cuenta: { id: string; principal: boolean },
): Promise<{ id: string; terminadaAt: string | null } | null> {
  const deCuenta = cuenta.principal ? sql`l.cuenta_id IS NULL` : sql`l.cuenta_id = ${cuenta.id}::uuid`
  const [r] = await filas(
    ej,
    sql`SELECT l.id, l.finished_at FROM catalog_sync_log l
        WHERE l.tenant_id = ${tenantId} AND ${deCuenta} AND l.status = 'ok'
        ORDER BY l.started_at DESC LIMIT 1`,
  )
  if (!r) return null
  return { id: String(r.id), terminadaAt: r.finished_at ? new Date(r.finished_at as string).toISOString() : null }
}

/** sha256 del resultado: listas y vínculos de la cuenta + lo que mostraría la sombra de cada producto. */
async function hashResultado(ej: Ejecutor, tenantId: string, cuentaId: string): Promise<string> {
  const [r] = await filas(
    ej,
    sql`WITH cfg AS (
          SELECT string_agg(
                   concat_ws('|', l.id, l.activa, l.privada, l.es_referencia, coalesce(v.alegra_price_list_id, '-')),
                   E'\n' ORDER BY l.id) AS t
          FROM listas_precio_online l
          LEFT JOIN lista_precio_fuente_alegra v ON v.tenant_id = l.tenant_id AND v.lista_id = l.id AND v.cuenta_id = ${cuentaId}::uuid
          WHERE l.tenant_id = ${tenantId}
        ), som AS (
          SELECT string_agg(
                   concat_ws('|', w.alegra_id, w.en_cuenta, coalesce(w.motivo, '-'), coalesce(w.item_id_cuenta, '-'),
                             w.precios_online::text, w.precios_online_privados::text, coalesce(w.precio_online_ref::text, '-'),
                             coalesce(w.campanias_online::text, '-'), w.es_representante),
                   E'\n' ORDER BY w.alegra_id) AS t
          FROM catalog_precios_web_alegra w
          WHERE w.tenant_id = ${tenantId} AND w.cuenta_id = ${cuentaId}::uuid
        )
        SELECT encode(sha256(convert_to(coalesce((SELECT t FROM cfg), '') || E'\n--\n' || coalesce((SELECT t FROM som), ''), 'UTF8')), 'hex') AS h`,
  )
  return String(r.h)
}

/** Estado del recálculo de la sombra de la cuenta. Sin fila de fuente = pendiente (nunca calculada). */
async function sombraDeCuenta(ej: Ejecutor, tenantId: string, cuentaId: string): Promise<Informe["sombra"]> {
  const [e] = await estadoSombra(tenantId, cuentaId, ej)
  if (!e) return { pendiente: true, procesados: 0, total: 0, completaAt: null }
  return { pendiente: e.pendiente, procesados: e.procesados, total: e.total, completaAt: e.completaAt }
}

/** Huella actual de la cuenta (sin armar el informe completo). */
export async function huellaActual(ej: Ejecutor, tenantId: string, cuenta: { id: string; principal: boolean }): Promise<string> {
  const corrida = await ultimaCorridaCompleta(ej, tenantId, cuenta)
  return armarHuella(corrida?.id ?? null, await hashResultado(ej, tenantId, cuenta.id))
}

type Precio = { idPriceList: string; price: unknown }
const precioDe = (xs: unknown, listaId: string): number | null => {
  if (!Array.isArray(xs)) return null
  const e = (xs as Precio[]).find((x) => x && x.idPriceList === listaId)
  const n = e ? num(e.price) : null
  return n !== null && n > 0 ? n : null
}

/** Arma el informe de UNA cuenta del tenant. `ej` permite generarlo dentro de una transacción. */
export async function generarInforme(tenantId: string, cuentaId: string, ej: Ejecutor = getDb()): Promise<Informe> {
  const cuenta = await cuentaDelTenant(ej, tenantId, cuentaId)
  const corrida = await ultimaCorridaCompleta(ej, tenantId, cuenta)
  const sombra = await sombraDeCuenta(ej, tenantId, cuenta.id)

  const listasDb = await filas(
    ej,
    sql`SELECT l.id, l.nombre, l.privada, l.es_referencia, v.alegra_price_list_id, v.alegra_price_list_nombre
        FROM listas_precio_online l
        LEFT JOIN lista_precio_fuente_alegra v ON v.tenant_id = l.tenant_id AND v.lista_id = l.id AND v.cuenta_id = ${cuenta.id}::uuid
        WHERE l.tenant_id = ${tenantId} AND l.activa
        ORDER BY l.orden, l.nombre`,
  )

  // Productos vendibles del catálogo (como `activo` de la vista del Shop) con lo mostrado y la sombra.
  const clienteCuenta = cuenta.principal ? CUENTA_ALEGRA_PRINCIPAL : cuenta.slug
  const prods = await filas(
    ej,
    sql`WITH ventas AS (
          SELECT oi.alegra_item_id AS alegra_id, sum(oi.qty) AS u
          FROM shop.order_items oi
          JOIN shop.orders o ON o.id = oi.order_id
          WHERE o.tenant_id = ${tenantId} AND o.cliente_cuenta = ${clienteCuenta}
            AND o.estado <> 'cancelado' AND o.created_at >= now() - make_interval(days => ${DIAS_VENTAS})
          GROUP BY oi.alegra_item_id
        )
        SELECT cp.alegra_id, cp.code, cp.name, cp.stock,
               CASE WHEN ${cuenta.modo} = 'alegra' THEN w.precios_online ELSE cp.precios_online END AS mostrado_pub,
               CASE WHEN ${cuenta.modo} = 'alegra' THEN w.precios_online_privados ELSE cp.precios_online_privados END AS mostrado_priv,
               CASE WHEN ${cuenta.modo} = 'alegra' THEN w.precio_online_ref ELSE cp.precio_online_ref END AS mostrado_ref,
               w.alegra_id IS NOT NULL AS con_sombra, w.en_cuenta, w.motivo,
               w.precios_online AS alegra_pub, w.precios_online_privados AS alegra_priv, w.precio_online_ref AS alegra_ref,
               w.campanias_online,
               coalesce(ve.u, 0) AS ventas
        FROM catalog_products cp
        LEFT JOIN catalog_precios_web_alegra w ON w.tenant_id = cp.tenant_id AND w.cuenta_id = ${cuenta.id}::uuid AND w.alegra_id = cp.alegra_id
        LEFT JOIN ventas ve ON ve.alegra_id = cp.alegra_id
        WHERE cp.tenant_id = ${tenantId}
          AND cp.status = 'active' AND coalesce(cp.alegra_status, 'active') <> 'inactive' AND cp.tipo <> 'padre'
        ORDER BY cp.alegra_id`,
  )

  const campaniasDb = await filas(
    ej,
    sql`SELECT c.id, c.nombre, c.inicio, c.fin FROM campanias c
        WHERE c.tenant_id = ${tenantId} AND c.inicio <= now() AND now() < c.fin`,
  )
  const campaniasActivas = new Map(campaniasDb.map((c) => [String(c.id), c]))

  // Pares ambiguos: los ítems de la cuenta de cada producto (sólo secundarias).
  const ambiguosDb = cuenta.principal
    ? []
    : await filas(
        ej,
        sql`SELECT css.alegra_id, array_agg(DISTINCT css.item_id_cuenta ORDER BY css.item_id_cuenta) AS items
            FROM catalog_stock_sucursal css
            JOIN sucursales s ON s.tenant_id = css.tenant_id AND s.slug = css.sucursal
            WHERE css.tenant_id = ${tenantId} AND s.cuenta_alegra_id = ${cuenta.id}::uuid AND css.item_id_cuenta IS NOT NULL
            GROUP BY css.alegra_id
            HAVING count(DISTINCT css.item_id_cuenta) > 1`,
      )
  const itemsAmbiguos = new Map(ambiguosDb.map((a) => [String(a.alegra_id), (a.items as string[]) ?? []]))

  // IVA distinto en pares: del resumen de la última corrida completa de la secundaria.
  let ivaDistinto: ParIvaDistinto[] = []
  if (!cuenta.principal && corrida) {
    const [r] = await filas(ej, sql`SELECT resumen->'ivaDistinto'->'items' AS items FROM catalog_sync_log WHERE id = ${corrida.id}::uuid`)
    ivaDistinto = Array.isArray(r?.items) ? (r.items as ParIvaDistinto[]) : []
  }

  const listas: ListaInforme[] = listasDb.map((l) => ({
    listaId: String(l.id),
    nombre: String(l.nombre),
    privada: l.privada === true,
    esReferencia: l.es_referencia === true,
    vinculo: l.alegra_price_list_id ? { alegraPriceListId: String(l.alegra_price_list_id), nombre: String(l.alegra_price_list_nombre) } : null,
    conPrecioMostrado: 0,
    conPrecioAlegra: 0,
    diferencias: 0,
    saltos: 0,
  }))

  const informe: Omit<Informe, "huella"> = {
    cuenta,
    generadoAt: new Date().toISOString(),
    corrida,
    umbralPct: UMBRAL_DIFERENCIA_PCT,
    listas,
    resumen: {
      productos: prods.length,
      enCuenta: 0,
      fueraDeCuenta: 0,
      sinReferencia: 0,
      sinCalcular: 0,
      diferencias: 0,
      saltos: 0,
      campanias: 0,
      paresAmbiguos: 0,
      ivaDistinto: ivaDistinto.length,
      vinculosFaltantes: 0,
    },
    vinculosFaltantes: listas.filter((l) => !l.vinculo).map((l) => ({ listaId: l.listaId, nombre: l.nombre, privada: l.privada, esReferencia: l.esReferencia })),
    sinReferencia: [],
    fueraDeCuenta: [],
    diferencias: [],
    campanias: [],
    paresAmbiguos: [],
    ivaDistinto,
    sinCalcular: 0,
    sombra,
  }
  informe.resumen.vinculosFaltantes = informe.vinculosFaltantes.length
  const ref = listas.find((l) => l.esReferencia) ?? null

  for (const p of prods) {
    const prod: Producto = { alegraId: String(p.alegra_id), codigo: txt(p.code), nombre: String(p.name ?? "") }
    if (!p.con_sombra) {
      informe.sinCalcular++
      continue
    }
    if (p.en_cuenta !== true) {
      informe.resumen.fueraDeCuenta++
      const stock = num(p.stock)
      const ventas = num(p.ventas) ?? 0
      if (p.motivo === "par_ambiguo") informe.paresAmbiguos.push({ ...prod, items: itemsAmbiguos.get(prod.alegraId) ?? [] })
      if ((stock !== null && stock > 0) || ventas > 0) informe.fueraDeCuenta.push({ ...prod, motivo: txt(p.motivo), stock, ventas90: ventas })
      continue
    }
    informe.resumen.enCuenta++
    if (p.motivo === "sin_referencia") {
      informe.sinReferencia.push({ ...prod, precioMostrado: num(p.mostrado_ref) })
      continue
    }
    for (const l of listas) {
      const mostrado = precioDe(l.privada ? p.mostrado_priv : p.mostrado_pub, l.listaId)
      const alegra = precioDe(l.privada ? p.alegra_priv : p.alegra_pub, l.listaId)
      if (mostrado !== null) l.conPrecioMostrado++
      if (alegra !== null) l.conPrecioAlegra++
      if (!esDiferencia(mostrado, alegra)) continue
      const salto = saltoDeEscala(mostrado, alegra)
      l.diferencias++
      if (salto) l.saltos++
      informe.diferencias.push({ ...prod, listaId: l.listaId, lista: l.nombre, mostrado, alegra, diferenciaPct: diferenciaPct(mostrado, alegra), salto })
    }
    // Campañas vigentes sobre el precio nuevo (lista de referencia).
    if (Array.isArray(p.campanias_online)) {
      for (const e of p.campanias_online as { id?: string; pct?: unknown; precios?: Precio[] }[]) {
        const c = e?.id ? campaniasActivas.get(String(e.id)) : undefined
        if (!c) continue
        informe.campanias.push({
          ...prod,
          campania: String(c.nombre),
          pct: num(e.pct) ?? 0,
          inicio: new Date(c.inicio as string).toISOString(),
          fin: new Date(c.fin as string).toISOString(),
          precioAlegra: ref ? precioDe(p.alegra_pub, ref.listaId) : null,
          precioCampania: ref ? precioDe(e.precios, ref.listaId) : null,
        })
      }
    }
  }
  informe.resumen.sinReferencia = informe.sinReferencia.length
  informe.resumen.sinCalcular = informe.sinCalcular
  informe.resumen.diferencias = informe.diferencias.length
  informe.resumen.saltos = informe.diferencias.filter((d) => d.salto).length
  informe.resumen.campanias = informe.campanias.length
  informe.resumen.paresAmbiguos = informe.paresAmbiguos.length
  // Los saltos de escala, primero; después las diferencias más grandes.
  informe.diferencias.sort(
    (a, b) =>
      Number(!!b.salto) - Number(!!a.salto) ||
      Math.abs(b.diferenciaPct ?? Infinity) - Math.abs(a.diferenciaPct ?? Infinity) ||
      a.alegraId.localeCompare(b.alegraId) ||
      a.lista.localeCompare(b.lista),
  )

  return { ...informe, huella: armarHuella(corrida?.id ?? null, await hashResultado(ej, tenantId, cuenta.id)) }
}

/** El informe como CSV (una fila por hallazgo, con la sección). Sin costo. */
export function informeACsv(i: Informe): string {
  const f: FilaCsv[] = []
  for (const v of i.vinculosFaltantes) f.push({ seccion: "vinculo_faltante", lista: v.nombre, detalle: v.esReferencia ? "lista de referencia" : v.privada ? "lista privada" : "lista pública" })
  for (const p of i.sinReferencia) f.push({ seccion: "sin_referencia", alegra_id: p.alegraId, codigo: p.codigo, producto: p.nombre, precio_mostrado: p.precioMostrado })
  for (const p of i.fueraDeCuenta) f.push({ seccion: "fuera_de_cuenta", alegra_id: p.alegraId, codigo: p.codigo, producto: p.nombre, motivo: p.motivo, stock: p.stock, ventas_90_dias: p.ventas90 })
  for (const d of i.diferencias)
    f.push({ seccion: "diferencia", lista: d.lista, alegra_id: d.alegraId, codigo: d.codigo, producto: d.nombre, precio_mostrado: d.mostrado, precio_alegra: d.alegra, diferencia_pct: d.diferenciaPct, salto: d.salto })
  for (const c of i.campanias)
    f.push({ seccion: "campania", alegra_id: c.alegraId, codigo: c.codigo, producto: c.nombre, precio_alegra: c.precioAlegra, detalle: `${c.campania} (${c.pct} %): ${c.precioCampania ?? "sin precio"}` })
  for (const a of i.paresAmbiguos) f.push({ seccion: "par_ambiguo", alegra_id: a.alegraId, codigo: a.codigo, producto: a.nombre, detalle: a.items.join(" ") })
  for (const v of i.ivaDistinto)
    f.push({ seccion: "iva_distinto", alegra_id: v.alegraId, codigo: v.codigo, producto: v.nombre, detalle: `principal ${v.ivaPrincipal ?? "sin IVA"} %, ${i.cuenta.slug} ${v.ivaCuenta ?? "sin IVA"} % (ítem ${v.itemIdCuenta})` })
  f.push({ seccion: "huella", detalle: i.huella })
  return aCsv(f)
}

// ── Aprobación ──

export interface Aprobacion {
  aprobadoAt: string | null
  aprobadoPor: string | null
  huella: string | null
}

export async function leerAprobacion(ej: Ejecutor, tenantId: string, cuentaId: string): Promise<Aprobacion> {
  const [r] = await filas(
    ej,
    sql`SELECT informe_aprobado_at, informe_aprobado_por, informe_huella FROM precios_fuente_cuenta
        WHERE tenant_id = ${tenantId} AND cuenta_id = ${cuentaId}::uuid`,
  )
  return {
    aprobadoAt: r?.informe_aprobado_at ? new Date(r.informe_aprobado_at as string).toISOString() : null,
    aprobadoPor: txt(r?.informe_aprobado_por),
    huella: txt(r?.informe_huella),
  }
}

/** ¿La aprobación guardada sigue vigente contra la huella actual? */
export async function aprobacionVigenteDeCuenta(ej: Ejecutor, tenantId: string, cuenta: { id: string; principal: boolean }): Promise<boolean> {
  const a = await leerAprobacion(ej, tenantId, cuenta.id)
  if (!a.huella) return false
  return aprobacionVigente(a.huella, await huellaActual(ej, tenantId, cuenta))
}

/**
 * Aprueba el informe que el usuario vio (`huella`). Se rechaza (409) si el resultado ya no es el
 * mismo o si la sombra de la cuenta todavía se está recalculando. Crea la fila de la cuenta en `calculo` si no existe. Historial `fuente_informe_aprobado`.
 * No cambia ningún precio.
 */
export async function aprobarInforme(
  tenantId: string,
  usuario: UsuarioActor,
  entrada: { cuentaId: string; huella: string },
): Promise<Aprobacion> {
  return getDb().transaction(async (tx) => {
    await lockTenant(tx, tenantId)
    const cuenta = await cuentaDelTenant(tx, tenantId, entrada.cuentaId)
    // Sólo se aprueba un informe sobre la sombra completa y vigente (0114).
    if ((await sombraDeCuenta(tx, tenantId, cuenta.id)).pendiente) throw new PreciosOnlineError(409, "sombra_pendiente", MSG_SOMBRA_PENDIENTE)
    const actual = await huellaActual(tx, tenantId, cuenta)
    if (actual !== entrada.huella) throw new PreciosOnlineError(409, "informe_cambio", MSG_HUELLA_DISTINTA, { huella: actual })
    const previa = await leerAprobacion(tx, tenantId, cuenta.id)
    const por = usuario.email || usuario.id
    const [r] = await filas(
      tx,
      sql`INSERT INTO precios_fuente_cuenta (tenant_id, cuenta_id, informe_aprobado_at, informe_aprobado_por, informe_huella, updated_at)
          VALUES (${tenantId}, ${cuenta.id}::uuid, now(), ${por}, ${actual}, now())
          ON CONFLICT (tenant_id, cuenta_id) DO UPDATE SET
            informe_aprobado_at = excluded.informe_aprobado_at,
            informe_aprobado_por = excluded.informe_aprobado_por,
            informe_huella = excluded.informe_huella,
            updated_at = now()
          RETURNING informe_aprobado_at`,
    )
    await tx.execute(sql`
      INSERT INTO precios_online_cambios (tenant_id, tipo, objeto, lista_id, antes, despues, usuario, creado_at)
      VALUES (${tenantId}, 'fuente_informe_aprobado', ${`fuente-informe:${cuenta.id}`}, NULL,
              ${previa.huella ? JSON.stringify({ cuentaId: cuenta.id, cuenta: cuenta.slug, huella: previa.huella, aprobadoAt: previa.aprobadoAt, aprobadoPor: previa.aprobadoPor }) : null}::jsonb,
              ${JSON.stringify({ cuentaId: cuenta.id, cuenta: cuenta.slug, cuentaNombre: cuenta.nombre, huella: actual })}::jsonb,
              ${por}, clock_timestamp())`)
    return { aprobadoAt: new Date(r.informe_aprobado_at as string).toISOString(), aprobadoPor: por, huella: actual }
  })
}
