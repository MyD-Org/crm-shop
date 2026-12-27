// Lectura del catálogo visual del Mostrador: los mismos productos que la búsqueda (ver repo.ts),
// recorridos por categoría y filtros. No lee ni devuelve costos. Todo filtra por tenant.

import { sql, type SQL } from "drizzle-orm"
import { basePublicaFotos, urlPublicaFoto } from "@/lib/shop-media"
import type { Busqueda } from "./busqueda"
import {
  GRUPOS,
  nombreCategoria,
  POR_PAGINA,
  type FacetasCatalogo,
  type FiltrosCatalogo,
  type Grupo,
  type InicioCatalogo,
} from "./catalogo"
import type { ConfigActiva } from "./config-repo"
import { fotosDeProducto } from "./dto"
import { coincideCon, desde, filas, leer, leerFilas, nombreSql, normal, textoDeAtributos, vendibles, aProducto, type ProductoMostrador } from "./repo"

export interface ResultadoCatalogo {
  items: ProductoMostrador[]
  total: number
  facetas: FacetasCatalogo
  /** De la principal a la elegida. */
  camino: { id: string; nombre: string }[]
}

const CATEGORIA = sql`coalesce(o.categoria_id, og.categoria_id)`
const FOTOS = sql`CASE WHEN jsonb_array_length(coalesce(o.fotos, '[]'::jsonb)) > 0 THEN o.fotos ELSE og.fotos END`

// Sólo una parte del catálogo tiene cargado cómo se coloca o su grado IP: donde falta, lo dice la
// categoría («Colgantes», «Faroles») o el nombre («…para exterior»). IP54 es lo mínimo que se
// ofrece a la intemperie; el grado exacto está en la ficha.
const COLOCACION = sql`coalesce(m.montaje, CASE
  WHEN c.normal ~ '^colgante' THEN 'colgante'
  WHEN c.normal ~ '^aplique' THEN 'aplicar'
  WHEN c.normal ~ '^embutid' THEN 'embutir'
  WHEN c.normal ~ '^riel' THEN 'riel'
END)`
const EXTERIOR = sql`(coalesce(m.ip, 0) >= 54 OR coalesce(c.normal ~ 'exterior|^farol', false)
  OR ${normal(sql`concat_ws(' ', o.nombre, p.name)`)} ~ 'exterior|intemperie')`

/**
 * Las categorías con su rama: de cuál de las hijas de `raiz` cuelga cada una (sin `raiz`, de cuál
 * de las principales). La propia `raiz` queda con rama null.
 */
const arbol = (tenantId: string, raiz: string | null): SQL =>
  raiz === null
    ? sql`
      SELECT id, id AS rama FROM shop_categories WHERE tenant_id = ${tenantId} AND parent_id IS NULL
      UNION ALL
      SELECT h.id, a.rama FROM shop_categories h JOIN arbol a ON h.parent_id = a.id WHERE h.tenant_id = ${tenantId}`
    : sql`
      SELECT id, NULL::uuid AS rama FROM shop_categories WHERE tenant_id = ${tenantId} AND id = ${raiz}::uuid
      UNION ALL
      SELECT h.id, coalesce(a.rama, h.id) FROM shop_categories h JOIN arbol a ON h.parent_id = a.id WHERE h.tenant_id = ${tenantId}`

type Condicion = Grupo | "exterior" | "conStock"

/** Los filtros elegidos, menos `salvo`: lo que cuenta cada opción es qué pasaría al elegirla. */
function condiciones(f: FiltrosCatalogo, salvo?: Condicion): SQL {
  const partes: SQL[] = [sql`true`]
  if (f.exterior && salvo !== "exterior") partes.push(sql`b.exterior`)
  if (f.conStock && salvo !== "conStock") partes.push(sql`b.con_stock`)
  for (const g of GRUPOS) {
    if (g === salvo || f.grupos[g].length === 0) continue
    partes.push(sql`b.${sql.identifier(g)} IN (${sql.join(f.grupos[g].map((v) => sql`${v}`), sql`, `)})`)
  }
  return sql.join(partes, sql` AND `)
}

interface FilaResumen {
  ids: string[] | null
  total: number
  exterior: number
  con_stock: number
  opciones: { grupo: Grupo; valor: string; n: number }[] | null
  categorias: { id: string; nombre: string; n: number }[] | null
  camino: { id: string; nombre: string }[] | null
}

/** Una página del catálogo. `b` es lo escrito en el buscador, ya interpretado. */
export async function verCatalogo(
  tenantId: string,
  cfg: ConfigActiva,
  f: FiltrosCatalogo,
  b: Busqueda | null,
  desdeFila = 0,
): Promise<ResultadoCatalogo> {
  // Lo que se llama así va antes que lo que sólo lo menciona en la descripción.
  const enNombre = b?.tokens.length ? sql.join(b.tokens.map((t) => sql`${normal(nombreSql)} ~ ${t.patron}`), sql` AND `) : sql`true`
  return leer(async (tx) => {
    const contar = (g: Grupo) => sql`
      SELECT ${g}::text AS grupo, b.${sql.identifier(g)} AS valor, count(*)::int AS n
      FROM base b WHERE ${condiciones(f, g)} AND b.${sql.identifier(g)} IS NOT NULL GROUP BY 2`
    const [r] = filas<FilaResumen>(await tx.execute(sql`
      WITH RECURSIVE arbol AS (${arbol(tenantId, f.categoria)}),
      camino AS (
        SELECT id, nombre, parent_id, 0 AS n FROM shop_categories WHERE tenant_id = ${tenantId} AND id = ${f.categoria}::uuid
        UNION ALL
        SELECT s.id, s.nombre, s.parent_id, k.n + 1 FROM shop_categories s JOIN camino k ON s.id = k.parent_id WHERE s.tenant_id = ${tenantId}
      ),
      m AS MATERIALIZED (
        SELECT alegra_id,
          max(valor_texto) FILTER (WHERE clave = 'montaje') AS montaje,
          max(valor_texto) FILTER (WHERE clave = 'tono') AS tono,
          max(valor_texto) FILTER (WHERE clave = 'color') AS color,
          max(valor_num) FILTER (WHERE clave = 'ip') AS ip
        FROM catalog_atributos
        WHERE tenant_id = ${tenantId} AND clave IN ('montaje', 'tono', 'color', 'ip')
        GROUP BY alegra_id
      ),
      c AS MATERIALIZED (
        SELECT s.id, ${normal(sql`s.nombre`)} AS normal FROM shop_categories s WHERE s.tenant_id = ${tenantId}
      ),
      ${b ? sql`atr AS (${textoDeAtributos(tenantId)}),` : sql``}
      base AS MATERIALIZED (
        SELECT p.alegra_id, ${normal(nombreSql)} AS nombre, a.rama,
          ${enNombre} AS en_nombre,
          coalesce(css.item_id_cuenta IS NOT NULL AND css.stock > 0, false) AS con_stock,
          jsonb_array_length(coalesce(${FOTOS}, '[]'::jsonb)) > 0 AS con_foto,
          ${EXTERIOR} AS exterior, ${COLOCACION} AS montaje, m.tono, m.color, nullif(btrim(p.brand), '') AS marca
        ${desde(tenantId, cfg)}
        LEFT JOIN m ON m.alegra_id = p.alegra_id
        LEFT JOIN c ON c.id = ${CATEGORIA}
        ${f.categoria ? sql`` : sql`LEFT`} JOIN arbol a ON a.id = ${CATEGORIA}
        ${b ? sql`LEFT JOIN atr ON atr.alegra_id = p.alegra_id` : sql``}
        WHERE ${vendibles(tenantId, cfg)} ${b ? sql`AND ${coincideCon(b)}` : sql``}
      ),
      pagina AS (
        SELECT b.*, row_number() OVER (ORDER BY b.en_nombre DESC, b.con_stock DESC, b.con_foto DESC, b.nombre, b.alegra_id) AS orden
        FROM base b WHERE ${condiciones(f)}
        ORDER BY orden LIMIT ${POR_PAGINA} OFFSET ${desdeFila}
      )
      SELECT
        (SELECT json_agg(alegra_id ORDER BY orden) FROM pagina) AS ids,
        (SELECT count(*)::int FROM base b WHERE ${condiciones(f)}) AS total,
        (SELECT count(*)::int FROM base b WHERE ${condiciones(f, "exterior")} AND b.exterior) AS exterior,
        (SELECT count(*)::int FROM base b WHERE ${condiciones(f, "conStock")} AND b.con_stock) AS con_stock,
        (SELECT json_agg(x ORDER BY x.n DESC, x.valor) FROM (${sql.join(GRUPOS.map(contar), sql` UNION ALL `)}) x) AS opciones,
        (SELECT json_agg(x ORDER BY x.orden, x.nombre) FROM (
          SELECT s.id, s.nombre, s.orden, count(*)::int AS n FROM base b JOIN shop_categories s ON s.id = b.rama
          WHERE ${condiciones(f)} GROUP BY s.id
        ) x) AS categorias,
        (SELECT json_agg(json_build_object('id', id, 'nombre', nombre) ORDER BY n DESC) FROM camino) AS camino
    `))
    const ahora = new Date()
    const datos = await leerFilas(tx, tenantId, cfg, r.ids ?? [])
    const opciones = (g: Grupo) => (r.opciones ?? []).filter((o) => o.grupo === g).map(({ valor, n }) => ({ valor, n }))
    return {
      items: datos.map((x) => aProducto(x, cfg, ahora)),
      total: r.total,
      facetas: {
        grupos: { montaje: opciones("montaje"), tono: opciones("tono"), color: opciones("color"), marca: opciones("marca") },
        categorias: (r.categorias ?? []).map((x) => ({ id: x.id, nombre: nombreCategoria(x.nombre), n: x.n })),
        exterior: r.exterior,
        conStock: r.con_stock,
      },
      camino: (r.camino ?? []).map((x) => ({ id: x.id, nombre: nombreCategoria(x.nombre) })),
    }
  })
}

interface FilaCategoria {
  id: string
  parent_id: string | null
  nombre: string
  imagen_key: string | null
  n: number
  fotos: { key: string; w: number }[] | null
}

/** Las categorías con algo para vender. Sin foto propia, la de un producto suyo (antes, uno con stock). */
export async function inicioCatalogo(tenantId: string, cfg: ConfigActiva): Promise<InicioCatalogo> {
  const datos = await leer(async (tx) =>
    filas<FilaCategoria>(await tx.execute(sql`
      WITH RECURSIVE arbol AS (
        SELECT id, id AS propia FROM shop_categories WHERE tenant_id = ${tenantId}
        UNION ALL
        SELECT h.id, a.propia FROM shop_categories h JOIN arbol a ON h.parent_id = a.id WHERE h.tenant_id = ${tenantId}
      ),
      base AS MATERIALIZED (
        SELECT p.alegra_id, ${CATEGORIA} AS cat, coalesce(css.item_id_cuenta IS NOT NULL AND css.stock > 0, false) AS con_stock, ${FOTOS} AS fotos
        ${desde(tenantId, cfg)}
        WHERE ${vendibles(tenantId, cfg)} AND ${CATEGORIA} IS NOT NULL
      ),
      cuenta AS (SELECT a.propia, count(*)::int AS n FROM base b JOIN arbol a ON a.id = b.cat GROUP BY 1),
      foto AS (
        SELECT DISTINCT ON (a.propia) a.propia, b.fotos FROM base b JOIN arbol a ON a.id = b.cat
        WHERE jsonb_array_length(coalesce(b.fotos, '[]'::jsonb)) > 0
        ORDER BY a.propia, b.con_stock DESC, b.alegra_id
      )
      SELECT s.id, s.parent_id, s.nombre, s.imagen_key, cuenta.n, foto.fotos
      FROM shop_categories s JOIN cuenta ON cuenta.propia = s.id LEFT JOIN foto ON foto.propia = s.id
      WHERE s.tenant_id = ${tenantId} AND s.activa
      ORDER BY s.orden, s.nombre
    `)),
  )
  const base = basePublicaFotos()
  const armar = (f: FilaCategoria) => ({
    id: f.id,
    nombre: nombreCategoria(f.nombre),
    n: f.n,
    fotoUrl: (f.imagen_key ? urlPublicaFoto(f.imagen_key, base) : null) ?? fotosDeProducto(f.fotos, base)[0]?.chica ?? null,
  })
  return {
    principales: datos.filter((f) => f.parent_id === null).map((f) => {
      const { id, nombre, n } = armar(f)
      return { id, nombre, n, hijas: datos.filter((h) => h.parent_id === f.id).map(armar) }
    }),
  }
}
