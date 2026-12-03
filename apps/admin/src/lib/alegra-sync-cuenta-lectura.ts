import { gunzipSync, gzipSync } from "node:zlib"
import { and, eq, sql } from "drizzle-orm"
import { getDb } from "@/db"
import { catalogProducts, catalogSyncLog } from "@/db/schema"
import type { TenantConfig } from "./tenants"
import type { TipoItem } from "./variantes-puras"
import { getItemParaEspejo, listAllCategories, listAllItems, listItemsLote, type AlegraCategory, type AlegraProduct } from "./alegra"
import { claveDePareo } from "./alegra-pareo"
import type { Conteo } from "./alegra-sync-guarda"
import { upsertPreciosCuenta } from "./alegra-precios-cuenta-repo"

// Lectura REANUDABLE de una cuenta de Alegra secundaria (fix "sync de la secundaria por tramos").
//
// Una secundaria grande (mdp: ~26 000 ítems) tarda ~6 min sólo en leerse (30 ítems por página,
// 150 req/min) y no entra en una función de 300 s. El pareo necesita TODOS los ítems, así que la
// lectura se reparte en tramos y lo leído se guarda en el cursor del tenant (`catalog_sync_cursor`,
// sin tabla nueva) hasta tener la cuenta entera; recién ahí corre el cierre (pareo, stock, bajas,
// resumen, `ok`) en `syncCuentaSecundariaTramo`.
//
// Para que el cursor no pese decenas de MB:
//  - El espejo de precios (`catalog_alegra_precios_cuenta`) se escribe página por página: es un
//    upsert con guarda de frescura, idempotente. Su cierre (inactivar lo no visto) sigue siendo
//    sólo del final.
//  - Del resto se guarda una versión LIVIANA (id, código, nombre, stock, IVA, tipo, opción, padre):
//    alcanza para parear, escribir el stock de los pares y armar el resumen.
//  - El ítem COMPLETO (con `raw`) sólo se guarda si puede terminar como solo-secundaria (su clave
//    no tiene fila principal ACTIVA) o si es un padre (posible ancla): son los únicos que se
//    escriben en `catalog_products`. Si al cerrar algún solo-secundaria quedó liviano (la principal
//    cambió entre tramos), se relee de Alegra de a uno (`completarItems`).
//  - Cada tramo agrega un bloque comprimido (gzip + base64) con lo que leyó.
//
// Sin presupuesto (runner de GitHub Actions, tests) y sin cursor, se lee todo de una con
// `listAllItems`, exactamente como antes.

/** Estado de la corrida a medias de UNA secundaria (viaja en `CursorSync.cuenta`). */
export interface CursorCuenta {
  slug: string
  nombre: string
  logId: string
  /** ISO: arranque de la corrida (cota de "visto en esta corrida"). */
  runStart: string
  /** Conteo de la última corrida OK de la cuenta (guarda y "N de ~M"). */
  base: Conteo | null
  /** `lectura`: faltan páginas. `cierre`: la cuenta ya se leyó entera, falta procesarla. */
  fase: "lectura" | "cierre"
  /** Offset del próximo lote de ítems. */
  start: number
  leidos: number
  categorias: AlegraCategory[]
  /** El espejo de precios se pudo escribir en todos los lotes (si no, no se cierra). */
  espejoOk: boolean
  /** Bloques gzip+base64 de `BloqueLectura`, uno por tramo. */
  bloques: string[]
}

/** Lo mínimo de un ítem para parear, escribir stock y resumir. */
interface ItemLiviano {
  i: string
  c: string | null
  n: string
  s: number | null
  v: number | null
  t?: TipoItem
  k?: string | null
  p?: string | null
}

interface BloqueLectura {
  l: ItemLiviano[]
  f: AlegraProduct[]
}

export type LecturaCuenta =
  | { fin: false; cursor: CursorCuenta }
  | {
      fin: true
      categorias: AlegraCategory[]
      items: AlegraProduct[]
      /** Ids de ítems guardados livianos (sin precios ni `raw`). */
      livianos: Set<string>
      /** El espejo de precios ya se escribió lote por lote. */
      espejoEscrito: boolean
      espejoOk: boolean
    }

export interface ControlLectura {
  /** Epoch ms a partir del cual se corta (se chequea entre lotes). */
  deadline: number
  /** ¿Queda tiempo para hacer el cierre en este mismo tramo? */
  hayMargenCierre: () => boolean
  /** Tras cada lote leído (para renovar el cursor y avisar el avance). */
  onLote?: (c: CursorCuenta) => Promise<void> | void
}

export function aLiviano(it: AlegraProduct): ItemLiviano {
  return {
    i: it.alegraId,
    c: it.code,
    n: it.name,
    s: it.stock,
    v: it.ivaPorcentaje,
    ...(it.tipo ? { t: it.tipo } : {}),
    ...(it.varianteClave != null ? { k: it.varianteClave } : {}),
    ...(it.padreAlegraId != null ? { p: it.padreAlegraId } : {}),
  }
}

export function deLiviano(l: ItemLiviano): AlegraProduct {
  return {
    alegraId: l.i,
    code: l.c,
    name: l.n,
    description: null,
    categoryAlegraId: null,
    prices: [],
    stock: l.s,
    status: "active",
    images: [],
    brand: null,
    ivaPorcentaje: l.v,
    ...(l.t ? { tipo: l.t } : {}),
    ...(l.k !== undefined ? { varianteClave: l.k } : {}),
    ...(l.p !== undefined ? { padreAlegraId: l.p } : {}),
    raw: {},
  }
}

/** ¿Puede este ítem terminar escrito en `catalog_products` (solo-secundaria o ancla)? */
export function necesitaCompleto(it: AlegraProduct, clavesActivasPrincipal: Set<string>): boolean {
  if ((it.tipo ?? "simple") === "padre") return true
  const clave = claveDePareo(it)
  return clave !== null && !clavesActivasPrincipal.has(clave)
}

export function empaquetar(b: BloqueLectura): string {
  return gzipSync(Buffer.from(JSON.stringify(b), "utf8")).toString("base64")
}

export function desempaquetar(s: string): BloqueLectura {
  return JSON.parse(gunzipSync(Buffer.from(s, "base64")).toString("utf8")) as BloqueLectura
}

/** Claves de pareo con fila principal ACTIVA (mismo criterio que el pareo). */
export async function clavesActivasPrincipal(tenantId: string): Promise<Set<string>> {
  const filas = await getDb()
    .select({
      code: catalogProducts.code,
      status: catalogProducts.status,
      alegraStatus: catalogProducts.alegraStatus,
      tipo: catalogProducts.tipo,
      varianteClave: catalogProducts.varianteClave,
    })
    .from(catalogProducts)
    .where(and(eq(catalogProducts.tenantId, tenantId), sql`${catalogProducts.cuentaId} is null`))
  const out = new Set<string>()
  for (const r of filas) {
    if (r.status !== "active" || r.alegraStatus === "inactive") continue
    const clave = claveDePareo({ code: r.code, tipo: r.tipo as TipoItem, varianteClave: r.varianteClave })
    if (clave) out.add(clave)
  }
  return out
}

/** Une los bloques (y lo leído en este tramo) en una lista de ítems sin repetir ids. */
function reconstruir(bloques: BloqueLectura[]): { items: AlegraProduct[]; livianos: Set<string> } {
  const porId = new Map<string, AlegraProduct>()
  const livianos = new Set<string>()
  for (const b of bloques) {
    for (const l of b.l) {
      porId.set(l.i, deLiviano(l))
      livianos.add(l.i)
    }
    for (const f of b.f) {
      porId.set(f.alegraId, f)
      livianos.delete(f.alegraId)
    }
  }
  // El Map conserva el orden de lectura (por id, el de Alegra), como `listAllItems`.
  return { items: [...porId.values()], livianos }
}

/**
 * Lee la cuenta. Sin cursor y sin presupuesto: todo de una (`listAllItems`). Si no: por lotes
 * desde `cursor.start` hasta agotar el presupuesto; devuelve el cursor si falta leer o si no queda
 * margen para el cierre.
 */
export async function leerCuenta(
  cfg: TenantConfig,
  tenantId: string,
  cuentaId: string,
  cursor: CursorCuenta,
  ctl: ControlLectura,
): Promise<LecturaCuenta> {
  const db = getDb()
  const runStart = new Date(cursor.runStart)

  if (cursor.start === 0 && cursor.bloques.length === 0 && cursor.fase === "lectura" && !Number.isFinite(ctl.deadline)) {
    const categorias = await listAllCategories(cfg)
    const items = await listAllItems(cfg)
    return { fin: true, categorias, items, livianos: new Set(), espejoEscrito: false, espejoOk: true }
  }

  const cur = cursor
  const nuevo: BloqueLectura = { l: [], f: [] }
  if (cur.fase === "lectura") {
    if (cur.start === 0 && cur.bloques.length === 0) cur.categorias = await listAllCategories(cfg)
    const activas = await clavesActivasPrincipal(tenantId)
    let terminada = false
    for (;;) {
      const lote = await listItemsLote(cfg, cur.start)
      if (cur.espejoOk && lote.items.length > 0) {
        try {
          await upsertPreciosCuenta(tenantId, cuentaId, lote.items, runStart)
        } catch (err) {
          cur.espejoOk = false
          console.warn(`[alegra-sync-cuenta] tenant=${tenantId} cuenta=${cur.slug} espejo de precios falló: ${err instanceof Error ? err.name : "error"}`)
        }
      }
      for (const it of lote.items) {
        if (necesitaCompleto(it, activas)) nuevo.f.push(it)
        else nuevo.l.push(aLiviano(it))
      }
      cur.leidos += lote.items.length
      cur.start = lote.siguiente
      await db.update(catalogSyncLog).set({ itemsSynced: cur.leidos, actividadAt: new Date() }).where(eq(catalogSyncLog.id, cur.logId))
      if (ctl.onLote) await ctl.onLote(cur)
      if (lote.fin) {
        terminada = true
        break
      }
      if (Date.now() >= ctl.deadline) break
    }
    if (terminada) cur.fase = "cierre"
    if (!terminada || !ctl.hayMargenCierre()) {
      if (nuevo.l.length + nuevo.f.length > 0) cur.bloques.push(empaquetar(nuevo))
      return { fin: false, cursor: cur }
    }
  }

  const { items, livianos } = reconstruir([...cur.bloques.map(desempaquetar), nuevo])
  return { fin: true, categorias: cur.categorias, items, livianos, espejoEscrito: true, espejoOk: cur.espejoOk }
}

/**
 * Completa los ítems que van a escribirse en `catalog_products` y quedaron livianos (la principal
 * cambió entre tramos): se releen de Alegra de a uno. Uno que ya no existe (404) se saca.
 * Devuelve cuántos se releyeron.
 */
export async function completarItems(
  cfg: TenantConfig,
  livianos: Set<string>,
  ids: string[],
  porId: Map<string, AlegraProduct>,
  items: AlegraProduct[],
): Promise<number> {
  const faltan = [...new Set(ids)].filter((id) => livianos.has(id))
  if (faltan.length === 0) return 0
  const pos = new Map(items.map((it, i) => [it.alegraId, i]))
  for (const id of faltan) {
    const completo = await getItemParaEspejo(cfg, id)
    if (completo) {
      porId.set(id, completo)
      const i = pos.get(id)
      if (i !== undefined) items[i] = completo
    } else {
      porId.delete(id)
    }
    livianos.delete(id)
  }
  return faltan.length
}
