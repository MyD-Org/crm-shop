// Lectura del Mostrador: productos activos de la cuenta de Alegra de la sucursal, con su stock y
// sus precios. No lee ni devuelve costos. Todo filtra por tenant.
//
// Cómo se une: stock de la sucursal (`catalog_stock_sucursal`, que dice qué ítem de la cuenta es
// cada producto) → espejo de la cuenta (precios, IVA, unidad, código de barras, estado) →
// `catalog_products` + overlay. Un producto que vive sólo en esa cuenta también entra sin fila de
// stock. Manda el estado del ítem en la cuenta, no `catalog_products.status`.

import { sql, type SQL } from "drizzle-orm"
import { getDb, type Db } from "@/db"
import { ETIQUETA_ATRIBUTO, type ClaveAtributo, CLAVES_ATRIBUTO } from "@/lib/catalogo-atributos-extraccion"
import { nombreEfectivoSql } from "@/lib/catalogo-overlay"
import { basePublicaFotos, urlPublicaFoto } from "@/lib/shop-media"
import { esIdYoutube } from "@/lib/video-youtube"
import { codigoAsociable, normalizarCodigoBarras } from "./barras"
import { codigoPlano, type Busqueda } from "./busqueda"
import type { ConfigActiva } from "./config-repo"
import { fotosDeProducto, promoVigente, valorAtributo, type FotoProducto, type PromoWeb } from "./dto"
import { aRenglon, type ItemPedido, type RenglonPedido } from "./pedido"
import type { Lectura } from "./escaneo"
import { armarPrecios, type PreciosMostrador } from "./precios"

export const LIMITE_RESULTADOS = 30

export interface ProductoMostrador {
  id: string
  /** Miniatura de la primera foto. */
  fotoUrl: string | null
  nombre: string
  codigo: string | null
  marca: string | null
  variante: string | null
  /** Unidad de Alegra tal cual (p. ej. "unit", "meter"). */
  unidad: string | null
  precios: PreciosMostrador
  sinIva: boolean
  preciosAl: string | null
  /** null = sin dato (nunca se muestra como 0). */
  stock: number | null
  stockAl: string | null
  promoWeb: PromoWeb | null
}

export interface FichaMostrador extends ProductoMostrador {
  fotos: FotoProducto[]
  /** Ids de YouTube. */
  videos: string[]
  descripcion: string | null
  atributos: { clave: string; etiqueta: string; valor: string }[]
  fichaPdfUrl: string | null
}

export interface ResultadoBusqueda {
  items: ProductoMostrador[]
  /** true: no hubo coincidencias con todas las palabras y éstas cumplen todas menos una. */
  parcial: boolean
  hayMas: boolean
}

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0]

export const filas = <T>(r: unknown) => r as T[]

// Minúsculas, sin tildes y superíndices planos, como `normalizarTexto` (busqueda.ts). Se aplica a
// cada producto en cada búsqueda: `translate` de una lista de vocales acentuadas es varias veces más
// lento que `unaccent`.
export const normal = (expr: SQL) => sql`unaccent(lower(replace(replace(${expr}, '²', '2'), '³', '3')))`
const plano = (expr: SQL) => sql`regexp_replace(${normal(expr)}, '[^a-z0-9]', '', 'g')`

export const nombreSql = nombreEfectivoSql(sql`o.nombre`, sql`p.description`, sql`p.name`, sql`p.code`)

export function desde(tenantId: string, cfg: ConfigActiva): SQL {
  return sql`
    FROM catalog_products p
    LEFT JOIN catalog_stock_sucursal css
      ON css.tenant_id = p.tenant_id AND css.sucursal = ${cfg.sucursal} AND css.alegra_id = p.alegra_id
    JOIN catalog_alegra_precios_cuenta e
      ON e.tenant_id = p.tenant_id AND e.cuenta_id = ${cfg.cuentaId}::uuid AND e.estado = 'active'
      AND e.item_id = coalesce(css.item_id_cuenta, CASE WHEN p.cuenta_id = ${cfg.cuentaId}::uuid THEN p.alegra_id_cuenta END)
    LEFT JOIN catalog_overlay o ON o.tenant_id = p.tenant_id AND o.alegra_id = p.alegra_id
    LEFT JOIN catalog_overlay og ON og.tenant_id = p.tenant_id AND og.alegra_id = p.grupo_id AND p.grupo_id <> p.alegra_id`
}

export const vendibles = (tenantId: string, cfg: ConfigActiva) => sql`
  p.tenant_id = ${tenantId} AND p.tipo <> 'padre' AND p.reemplazado_por_alegra_id IS NULL
  AND (css.item_id_cuenta IS NOT NULL OR NOT EXISTS (
    SELECT 1 FROM catalog_stock_sucursal otra
    WHERE otra.tenant_id = p.tenant_id AND otra.sucursal = ${cfg.sucursal} AND otra.item_id_cuenta = e.item_id
  ))`

// Un código asociado desde el Mostrador (`mostrador_codigos`) manda sobre el que figura en Alegra.
const asociado = (tenantId: string, cfg: ConfigActiva, codigo: SQL) => sql`
  FROM mostrador_codigos k
  WHERE k.tenant_id = ${tenantId} AND k.cuenta_id = ${cfg.cuentaId}::uuid AND k.codigo = ${codigo} AND k.reemplazado_at IS NULL`

function tieneCodigo(tenantId: string, cfg: ConfigActiva, codigo: string | null): SQL {
  if (codigo === null) return sql`false`
  const vigente = asociado(tenantId, cfg, sql`${codigo}::text`)
  return sql`coalesce(CASE
    WHEN EXISTS (SELECT 1 ${vigente}) THEN e.item_id = (SELECT k.item_id ${vigente})
    ELSE e.codigo_barras = ${codigo}::text
  END, false)`
}

// Los atributos ya cargados del catálogo, escritos como los tipea un vendedor («10w», «6500k»,
// «ip65»). La equivalencia en watts queda afuera: «60w» traería lámparas de 9 W.
const SUFIJO: Partial<Record<ClaveAtributo, string>> = {
  potencia_w: "w",
  temperatura_k: "k",
  flujo_lm: "lm",
  tension_v: "v",
  corriente_a: "a",
  seccion_mm2: "mm2",
  poder_corte_ka: "ka",
  sensibilidad_ma: "ma",
  largo_m: "m",
  angulo_grados: "°",
  leds_m: "led/m",
  potencia_w_m: "w/m",
  diametro_mm: "mm",
  ancho_mm: "mm",
  polos: " polos",
  modulos: " modulos",
  vida_util_h: "h",
}
const PREFIJO: Partial<Record<ClaveAtributo, string>> = { ip: "ip", irc: "irc", curva: "curva " }

export function textoDeAtributos(tenantId: string): SQL {
  const porClave = (mapa: Partial<Record<ClaveAtributo, string>>) =>
    sql`CASE clave ${sql.join(
      CLAVES_ATRIBUTO.filter((c) => mapa[c]).map((c) => sql`WHEN ${c} THEN ${mapa[c]}::text`),
      sql` `,
    )} ELSE '' END`
  return sql`
    SELECT alegra_id, string_agg(
      CASE
        WHEN clave = 'equivalencia_w' THEN ''
        WHEN clave = 'dimerizable' THEN CASE WHEN valor_texto = 'si' THEN 'dimerizable' ELSE '' END
        ELSE concat_ws(' ',
          ${porClave(PREFIJO)} || valor_texto || ${porClave(SUFIJO)},
          ${porClave(PREFIJO)} || trim_scale(valor_num)::text || ${porClave(SUFIJO)})
      END, ' ') AS texto
    FROM catalog_atributos
    WHERE tenant_id = ${tenantId}
    GROUP BY alegra_id`
}

const TEXTO = normal(sql`concat_ws(' ', o.nombre, p.name, p.description, p.brand, p.etiqueta, og.nombre, p.code)`)
const CODIGO_PLANO = plano(sql`coalesce(p.code, '')`)
const ATRIBUTOS = sql`CASE WHEN atr.texto IS NULL THEN '' ELSE ${normal(sql`atr.texto`)} END`

/** Cumple con todas las palabras. Para consultas con `desde()` y `textoDeAtributos()` unido como `atr`. */
export function coincideCon(b: Busqueda): SQL {
  if (b.tokens.length === 0) return sql`false`
  // `OFFSET 0`: cada producto se normaliza una sola vez, no una por palabra.
  return sql`EXISTS (
    SELECT 1 FROM (SELECT ${TEXTO} AS texto, ${CODIGO_PLANO} AS plano, ${ATRIBUTOS} AS atributos OFFSET 0) t
    WHERE ${sql.join(
      b.tokens.map((k) => sql`(t.texto ~ ${k.patron} OR t.atributos ~ ${k.patron}${k.patronCodigo ? sql` OR t.plano ~ ${k.patronCodigo}` : sql``})`),
      sql` AND `,
    )}
  )`
}

/**
 * Ids de los candidatos, ya ordenados por relevancia. Con dos o más palabras trae en la misma
 * pasada los que cumplen todas menos una, para usarlos sólo si no hay ninguno completo.
 */
async function candidatos(
  tx: Tx,
  tenantId: string,
  cfg: ConfigActiva,
  b: Busqueda,
): Promise<{ ids: string[]; parcial: boolean }> {
  const enTexto = b.tokens.map((t) =>
    t.patronCodigo ? sql`(c.texto ~ ${t.patron} OR c.plano ~ ${t.patronCodigo})` : sql`(c.texto ~ ${t.patron})`,
  )
  const aciertos = sql.join(
    b.tokens.map((t, i) => sql`(${enTexto[i]} OR c.atributos ~ ${t.patron})::int`),
    sql` + `,
  )
  const todos = (xs: SQL[]) => sql.join(xs, sql` AND `)
  const enNombre = b.tokens.map((t) => sql`n.nombre_normal ~ ${t.patron}`)

  // Por etapas, y cada producto se normaliza UNA vez: `texto` ya trae todos sus nombres. Lo que sólo
  // sirve para ordenar (el nombre que se muestra) se calcula después, sobre los que coinciden.
  const r = await tx.execute(sql`
    WITH atr AS (${textoDeAtributos(tenantId)}),
    crudo AS MATERIALIZED (
      SELECT p.alegra_id, p.code, ${tieneCodigo(tenantId, cfg, b.barras)} AS con_barras, ${nombreSql} AS nombre,
        css.item_id_cuenta IS NOT NULL AND css.stock > 0 AS con_stock,
        ${TEXTO} AS texto,
        ${CODIGO_PLANO} AS plano,
        ${ATRIBUTOS} AS atributos
      ${desde(tenantId, cfg)}
      LEFT JOIN atr ON atr.alegra_id = p.alegra_id
      WHERE ${vendibles(tenantId, cfg)}
    ),
    contados AS MATERIALIZED (
      SELECT c.*, ${aciertos} AS aciertos,
        c.con_barras
          OR (starts_with(c.plano, ${b.plano}) AND (
            c.plano = ${b.plano} OR ${plano(sql`regexp_replace(c.code, '-[^-]*$', '')`)} = ${b.plano}
          )) AS exacto
      FROM crudo c
    )
    SELECT c.alegra_id, (c.exacto OR c.aciertos >= ${b.tokens.length}) AS completo
    FROM contados c
    CROSS JOIN LATERAL (SELECT ${normal(sql`c.nombre`)} AS nombre_normal OFFSET 0) n
    WHERE c.exacto OR c.aciertos >= ${Math.max(b.tokens.length - 1, 1)}
    ORDER BY
      completo DESC,
      CASE
        WHEN c.exacto THEN 0
        WHEN starts_with(c.plano, ${b.plano}) THEN 1
        WHEN ${todos(enNombre)} THEN 2
        WHEN ${todos(enTexto)} THEN 3
        ELSE 4
      END,
      c.con_stock DESC NULLS LAST, n.nombre_normal, c.alegra_id
    LIMIT ${LIMITE_RESULTADOS + 1}
  `)
  const encontrados = filas<{ alegra_id: string; completo: boolean }>(r)
  const completos = encontrados.filter((f) => f.completo)
  const elegidos = completos.length > 0 ? completos : encontrados
  return { ids: elegidos.map((f) => f.alegra_id), parcial: completos.length === 0 && elegidos.length > 0 }
}

export interface FilaProducto {
  alegra_id: string
  nombre: string
  code: string | null
  brand: string | null
  etiqueta: string | null
  descripcion: string | null
  fotos: { key: string; w: number }[] | null
  videos: { id: string }[] | null
  ficha: { key: string } | null
  precios: { idPriceList: string; price: number }[]
  iva: string | null
  unidad: string | null
  barras: string | null
  precios_al: string | Date | null
  stock: string | null
  stock_al: string | Date | null
  campanias: unknown
}

const iso = (v: string | Date | null) => (v === null ? null : new Date(v).toISOString())

/** Los datos de los productos pedidos, en el orden en que se piden. */
export async function leerFilas(tx: Tx, tenantId: string, cfg: ConfigActiva, ids: string[]): Promise<FilaProducto[]> {
  if (ids.length === 0) return []
  const r = await tx.execute(sql`
    SELECT p.alegra_id, ${nombreSql} AS nombre, p.code, p.brand, p.etiqueta,
      coalesce(nullif(btrim(o.descripcion), ''), nullif(btrim(og.descripcion), ''), p.description) AS descripcion,
      CASE WHEN jsonb_array_length(coalesce(o.fotos, '[]'::jsonb)) > 0 THEN o.fotos ELSE og.fotos END AS fotos,
      CASE WHEN jsonb_array_length(coalesce(o.videos, '[]'::jsonb)) > 0 THEN o.videos ELSE og.videos END AS videos,
      coalesce(o.ficha_tecnica, og.ficha_tecnica) AS ficha,
      e.precios, coalesce(e.iva_porcentaje, p.iva_porcentaje) AS iva, e.unidad,
      CASE WHEN NOT EXISTS (SELECT 1 ${asociado(tenantId, cfg, sql`e.codigo_barras`)} AND k.item_id IS DISTINCT FROM e.item_id)
        THEN e.codigo_barras END AS barras, e.leido_at AS precios_al,
      CASE WHEN css.item_id_cuenta IS NOT NULL THEN css.stock END AS stock,
      CASE WHEN css.item_id_cuenta IS NOT NULL THEN css.leido_at END AS stock_al,
      (SELECT w.campanias_online
       FROM catalog_precios_web_alegra w
       JOIN precios_fuente_cuenta f ON f.tenant_id = w.tenant_id AND f.cuenta_id = w.cuenta_id AND f.modo = 'alegra'
       WHERE w.tenant_id = p.tenant_id AND w.cuenta_id = ${cfg.cuentaId}::uuid AND w.alegra_id = p.alegra_id) AS campanias
    ${desde(tenantId, cfg)}
    WHERE ${vendibles(tenantId, cfg)}
      AND p.alegra_id IN (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})
  `)
  const porId = new Map(filas<FilaProducto>(r).map((f) => [f.alegra_id, f]))
  return ids.flatMap((id) => porId.get(id) ?? [])
}

/** Campo por campo, nunca un spread de la fila: la respuesta no puede arrastrar datos internos. */
export function aProducto(f: FilaProducto, cfg: ConfigActiva, ahora: Date): ProductoMostrador {
  const { precios, sinIva } = armarPrecios(f.precios, cfg.listas, f.iva === null ? null : Number(f.iva))
  return {
    id: f.alegra_id,
    nombre: f.nombre,
    codigo: f.code?.trim() || null,
    marca: f.brand?.trim() || null,
    variante: f.etiqueta?.trim() || null,
    fotoUrl: fotosDeProducto(f.fotos, basePublicaFotos())[0]?.chica ?? null,
    unidad: f.unidad,
    precios,
    sinIva,
    preciosAl: iso(f.precios_al),
    stock: f.stock === null ? null : Number(f.stock),
    stockAl: iso(f.stock_al),
    promoWeb: promoVigente(f.campanias, ahora),
  }
}

// Sin JIT: las expresiones por fila inflan el costo estimado y compilar tarda más que la consulta
// (precedente: carritos-repo.ts).
export function leer<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return getDb().transaction(async (tx) => {
    await tx.execute(sql`SET LOCAL jit = off`)
    return fn(tx)
  })
}

export async function buscarProductos(tenantId: string, cfg: ConfigActiva, b: Busqueda): Promise<ResultadoBusqueda> {
  return leer(async (tx) => {
    const { ids, parcial } = await candidatos(tx, tenantId, cfg, b)
    const ahora = new Date()
    const datos = await leerFilas(tx, tenantId, cfg, ids.slice(0, LIMITE_RESULTADOS))
    return { items: datos.map((f) => aProducto(f, cfg, ahora)), parcial, hayMas: ids.length > LIMITE_RESULTADOS }
  })
}

/**
 * Ids de lo que se escaneó, sólo coincidencias exactas y sólo las del mejor nivel.
 * - QR del local: ese producto o el que lo reemplazó; si es el de una familia, sus variantes.
 * - Código: el de barras; si no, la referencia; si no, la referencia sin el sufijo que sigue al
 *   último guion (lo que imprime el fabricante). Un EAN válido no se compara sin sufijo. Un código
 *   asociado desde el Mostrador es de ese producto y de ningún otro.
 */
export async function idsEscaneados(tx: Tx, tenantId: string, cfg: ConfigActiva, l: Exclude<Lectura, { tipo: "invalido" }>): Promise<string[]> {
  let nivel: SQL
  if (l.tipo === "producto") {
    nivel = sql`CASE
      WHEN p.alegra_id = ${l.id} THEN 0
      WHEN p.alegra_id = (
        SELECT v.reemplazado_por_alegra_id FROM catalog_products v WHERE v.tenant_id = ${tenantId} AND v.alegra_id = ${l.id}
      ) THEN 0
      WHEN p.grupo_id = ${l.id} THEN 1
    END`
  } else {
    const barras = normalizarCodigoBarras(l.codigo)
    const codigo = codigoAsociable(l.codigo)?.codigo ?? null
    const sinSignos = codigoPlano(l.codigo)
    const sufijo = sinSignos.length >= 3 && (barras === null || barras.tipo === "texto")
    nivel = sql`CASE
      WHEN ${tieneCodigo(tenantId, cfg, codigo)} THEN 0
      ${codigo === null ? sql`` : sql`WHEN EXISTS (SELECT 1 ${asociado(tenantId, cfg, sql`${codigo}::text`)}) THEN NULL`}
      WHEN lower(btrim(p.code)) = lower(${l.codigo}) THEN 1
      ${sinSignos ? sql`WHEN ${plano(sql`p.code`)} = ${sinSignos} THEN 2` : sql``}
      ${sufijo ? sql`WHEN ${plano(sql`regexp_replace(p.code, '-[^-]*$', '')`)} = ${sinSignos} THEN 3` : sql``}
    END`
  }
  const r = await tx.execute(sql`
    WITH niveles AS MATERIALIZED (
      SELECT p.alegra_id, ${nombreSql} AS nombre, ${nivel} AS nivel
      ${desde(tenantId, cfg)}
      WHERE ${vendibles(tenantId, cfg)}
    )
    SELECT alegra_id FROM niveles
    WHERE nivel = (SELECT min(nivel) FROM niveles)
    ORDER BY nombre, alegra_id
    LIMIT ${LIMITE_RESULTADOS}
  `)
  return filas<{ alegra_id: string }>(r).map((f) => f.alegra_id)
}

/** Los productos de lo que leyó la cámara: ninguno, uno o varios (códigos repetidos, familias). */
export async function productosEscaneados(
  tenantId: string,
  cfg: ConfigActiva,
  l: Exclude<Lectura, { tipo: "invalido" }>,
): Promise<ProductoMostrador[]> {
  return leer(async (tx) => {
    const ahora = new Date()
    const datos = await leerFilas(tx, tenantId, cfg, await idsEscaneados(tx, tenantId, cfg, l))
    return datos.map((f) => aProducto(f, cfg, ahora))
  })
}

/** La ficha, o null si el producto no está a la venta en la cuenta de la sucursal. */
export async function leerProducto(tenantId: string, cfg: ConfigActiva, id: string): Promise<FichaMostrador | null> {
  return leer(async (tx) => {
    const [f] = await leerFilas(tx, tenantId, cfg, [id])
    if (!f) return null
    const atributos = filas<{ clave: ClaveAtributo; valor_texto: string | null; valor_num: string | null }>(
      await tx.execute(sql`
        SELECT clave, valor_texto, valor_num FROM catalog_atributos WHERE tenant_id = ${tenantId} AND alegra_id = ${id}
      `),
    )
    const orden = (c: ClaveAtributo) => CLAVES_ATRIBUTO.indexOf(c)
    return {
      ...aProducto(f, cfg, new Date()),
      fotos: fotosDeProducto(f.fotos, basePublicaFotos()),
      videos: (f.videos ?? []).map((v) => v.id).filter(esIdYoutube),
      descripcion: f.descripcion?.trim() || null,
      atributos: atributos
        .sort((a, b) => orden(a.clave) - orden(b.clave))
        .map((a) => ({ clave: a.clave, etiqueta: ETIQUETA_ATRIBUTO[a.clave] ?? a.clave, valor: valorAtributo(a.valor_texto, a.valor_num) })),
      fichaPdfUrl: f.ficha?.key ? urlPublicaFoto(f.ficha.key) : null,
    }
  })
}

/** Los renglones de un pedido con los datos y precios de este momento; `faltan`, los que ya no se venden. */
export async function cotizarRenglones(
  tenantId: string,
  cfg: ConfigActiva,
  items: ItemPedido[],
): Promise<{ renglones: RenglonPedido[]; faltan: string[] }> {
  return leer(async (tx) => {
    const datos = new Map((await leerFilas(tx, tenantId, cfg, items.map((i) => i.id))).map((f) => [f.alegra_id, f]))
    const ahora = new Date()
    const renglones: RenglonPedido[] = []
    const faltan: string[] = []
    for (const { id, cantidad } of items) {
      const f = datos.get(id)
      const p = f && aProducto(f, cfg, ahora)
      if (!p || p.precios.lista === null) faltan.push(id)
      else renglones.push({ ...aRenglon(p, cantidad), barras: f.barras })
    }
    return { renglones, faltan }
  })
}
