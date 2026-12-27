// Lectura del catálogo visual del Mostrador: los mismos productos que la búsqueda (ver repo.ts),
// recorridos por categoría y filtros. No lee ni devuelve costos. Todo filtra por tenant.

import { sql, type SQL } from "drizzle-orm"
import { basePublicaFotos, urlPublicaFoto } from "@/lib/shop-media"
import type { Busqueda } from "./busqueda"
import {
  CARACTERISTICAS,
  GRUPO_QUE_CRUZA,
  GRUPOS,
  MAX_PRODUCTOS,
  nombreCategoria,
  porGrupo,
  POTENCIAS,
  SIN_CATEGORIA,
  TENSIONES,
  POR_PAGINA,
  type FacetasCatalogo,
  type FiltrosCatalogo,
  type Grupo,
  type InicioCatalogo,
  type Orden,
} from "./catalogo"
import type { ConfigActiva } from "./config-repo"
import { fotosDeProducto } from "./dto"
import { coincideCon, desde, filas, leer, leerFilas, nombreSql, normal, textoDeAtributos, vendibles, aProducto, type ProductoMostrador } from "./repo"

export interface ResultadoCatalogo {
  /** Los primeros `POR_PAGINA`; los demás se piden por id a medida que se llega a ellos. */
  items: ProductoMostrador[]
  /** Todos, en orden, hasta `MAX_PRODUCTOS`. */
  ids: string[]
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
  OR t.nombre ~ 'exterior|intemperie')`

// Son pocos los que tienen alguna: una sola comparación descarta al resto.
const ALGUNA = CARACTERISTICAS.map((c) => `(${c.patron})`).join("|")
const CARACTERISTICA = sql`CASE WHEN m.dimerizable = 'si' OR t.nombre ~ ${ALGUNA} THEN array_remove(ARRAY[${sql.join(
  CARACTERISTICAS.map(({ id, patron }) =>
    id === "dimerizable"
      ? sql`CASE WHEN m.dimerizable = 'si' OR (m.dimerizable IS NULL AND t.nombre ~ ${patron} AND t.nombre !~ 'no dim') THEN ${id}::text END`
      : sql`CASE WHEN t.nombre ~ ${patron} THEN ${id}::text END`,
  ),
  sql`, `,
)}], NULL) ELSE '{}' END`

const POTENCIA = sql`CASE ${sql.join(
  POTENCIAS.map((p) => sql`WHEN m.potencia > ${p.desde}::numeric ${p.hasta === null ? sql`` : sql`AND m.potencia <= ${p.hasta}::numeric`} THEN ${p.id}::text`),
  sql` `,
)} END`

// La tensión cargada puede ser un número, un rango de entrada («85-265») o varias («220/12»).
const TENSION = sql`array_remove(ARRAY[${sql.join(
  TENSIONES.map(({ valor, iguales }) => sql`CASE
    WHEN m.tension IN (${sql.join(iguales.map((v) => sql`${v}::numeric`), sql`, `)}) THEN ${String(valor)}::text
    WHEN m.tension_texto ~ '^[0-9]+(\\.[0-9]+)?-[0-9]+(\\.[0-9]+)?$' THEN CASE
      WHEN ${valor}::numeric BETWEEN split_part(m.tension_texto, '-', 1)::numeric AND split_part(m.tension_texto, '-', 2)::numeric THEN ${String(valor)}::text END
    WHEN string_to_array(m.tension_texto, '/') && ARRAY[${sql.join(iguales.map((v) => sql`${String(v)}`), sql`, `)}]::text[] THEN ${String(valor)}::text
  END`),
  sql`, `,
)}], NULL)`

/** El dato de `catalog_atributos` que alimenta cada columna de `m`. */
const TEXTOS = { montaje: "montaje", tono: "tono", color: "color", zocalo: "zocalo", curva: "curva", dimerizable: "dimerizable", tension_texto: "tension_v" }
const NUMEROS = {
  ip: "ip", potencia: "potencia_w", tension: "tension_v", corriente: "corriente_a", polos: "polos",
  sensibilidad: "sensibilidad_ma", seccion: "seccion_mm2", largo: "largo_m",
}
const DATOS = sql.join([
  ...Object.entries(TEXTOS).map(([col, clave]) => sql`max(valor_texto) FILTER (WHERE clave = ${clave}) AS ${sql.identifier(col)}`),
  ...Object.entries(NUMEROS).map(([col, clave]) => sql`max(valor_num) FILTER (WHERE clave = ${clave}) AS ${sql.identifier(col)}`),
], sql`, `)
const CLAVES = sql.join([...new Set([...Object.values(TEXTOS), ...Object.values(NUMEROS)])].map((c) => sql`${c}`), sql`, `)

/** Qué valor tiene cada producto en cada grupo. */
const COLUMNA: Record<Grupo, SQL> = {
  ...porGrupo((g) => sql`m.${sql.identifier(g)}`),
  ...Object.fromEntries((["ip", "corriente", "polos", "sensibilidad", "seccion", "largo"] as const).map((g) => [g, sql`trim_scale(m.${sql.identifier(g)})::text`])),
  montaje: COLOCACION,
  marca: sql`nullif(btrim(p.brand), '')`,
  potencia: POTENCIA,
  tension: TENSION,
  caracteristica: CARACTERISTICA,
}
/** Los grupos en los que un producto puede tener varios valores. */
const esLista = (g: Grupo) => g === "tension" || g === "caracteristica"

const ORDEN_SQL: Record<Orden, SQL> = {
  sugerido: sql`b.en_nombre DESC, b.con_stock DESC, b.con_foto DESC`,
  precio: sql`b.precio ASC NULLS LAST`,
  "-precio": sql`b.precio DESC NULLS LAST`,
  "-stock": sql`b.stock DESC NULLS LAST`,
  nombre: sql`true`,
}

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

const lista = (valores: string[]) => sql.join(valores.map((v) => sql`${v}`), sql`, `)

/** Los filtros elegidos, menos `salvo`: lo que cuenta cada opción es qué pasaría al elegirla. */
function condiciones(f: FiltrosCatalogo, salvo?: Condicion): SQL {
  const partes: SQL[] = [sql`true`]
  if (f.exterior && salvo !== "exterior") partes.push(sql`b.exterior`)
  if (f.conStock && salvo !== "conStock") partes.push(sql`b.con_stock`)
  if (f.desde !== null) partes.push(sql`b.precio >= ${f.desde}::numeric`)
  if (f.hasta !== null) partes.push(sql`b.precio <= ${f.hasta}::numeric`)
  for (const g of GRUPOS) {
    const columna = sql`b.${sql.identifier(g)}`
    // El grupo que cruza no se saltea: elegir otra característica se suma a las que ya están.
    if ((g === salvo && g !== GRUPO_QUE_CRUZA) || f.grupos[g].length === 0) continue
    if (g === GRUPO_QUE_CRUZA) partes.push(sql`${columna} @> ARRAY[${lista(f.grupos[g])}]::text[]`)
    else if (esLista(g)) partes.push(sql`${columna} && ARRAY[${lista(f.grupos[g])}]::text[]`)
    else partes.push(sql`${columna} IN (${lista(f.grupos[g])})`)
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

/** Lo que se ve: productos vendibles de la categoría que coinciden con lo escrito, con lo que se filtra. */
function base(tenantId: string, cfg: ConfigActiva, f: FiltrosCatalogo, b: Busqueda | null): SQL {
  // Lo que se llama así va antes que lo que sólo lo menciona en la descripción.
  const enNombre = b?.tokens.length ? sql.join(b.tokens.map((k) => sql`t.visible ~ ${k.patron}`), sql` AND `) : sql`true`
  const sueltos = f.categoria === SIN_CATEGORIA
  const raiz = sueltos ? null : f.categoria
  // El precio con IVA de la lista principal, sólo cuando hace falta.
  const precio = f.desde !== null || f.hasta !== null || f.orden.endsWith("precio")
    ? sql`(SELECT nullif((x->>'price')::numeric, 0) FROM jsonb_array_elements(e.precios) x WHERE x->>'idPriceList' = ${cfg.listas.lista?.id ?? ""} LIMIT 1)
        * (1 + coalesce(e.iva_porcentaje, p.iva_porcentaje) / 100)`
    : sql`NULL::numeric`
  return sql`
    arbol AS (${arbol(tenantId, raiz)}),
    m AS MATERIALIZED (
      SELECT alegra_id, ${DATOS} FROM catalog_atributos WHERE tenant_id = ${tenantId} AND clave IN (${CLAVES}) GROUP BY alegra_id
    ),
    c AS MATERIALIZED (
      SELECT s.id, ${normal(sql`s.nombre`)} AS normal FROM shop_categories s WHERE s.tenant_id = ${tenantId}
    ),
    ${b ? sql`atr AS (${textoDeAtributos(tenantId)}),` : sql``}
    base AS MATERIALIZED (
      SELECT p.alegra_id, t.visible AS nombre, a.rama,
        ${enNombre} AS en_nombre,
        coalesce(css.item_id_cuenta IS NOT NULL AND css.stock > 0, false) AS con_stock,
        CASE WHEN css.item_id_cuenta IS NOT NULL THEN css.stock END AS stock,
        ${precio} AS precio,
        jsonb_array_length(coalesce(${FOTOS}, '[]'::jsonb)) > 0 AS con_foto,
        ${EXTERIOR} AS exterior,
        ${sql.join(GRUPOS.map((g) => sql`${COLUMNA[g]} AS ${sql.identifier(g)}`), sql`, `)}
      ${desde(tenantId, cfg)}
      LEFT JOIN m ON m.alegra_id = p.alegra_id
      LEFT JOIN c ON c.id = ${CATEGORIA}
      ${raiz ? sql`` : sql`LEFT`} JOIN arbol a ON a.id = ${CATEGORIA}
      ${b ? sql`LEFT JOIN atr ON atr.alegra_id = p.alegra_id` : sql``}
      -- OFFSET 0: el nombre de cada producto se normaliza una sola vez, no una por filtro.
      CROSS JOIN LATERAL (
        SELECT ${normal(nombreSql)} AS visible, ${normal(sql`concat_ws(' ', o.nombre, p.name)`)} AS nombre OFFSET 0
      ) t
      WHERE ${vendibles(tenantId, cfg)} ${sueltos ? sql`AND ${CATEGORIA} IS NULL` : sql``} ${b ? sql`AND ${coincideCon(b)}` : sql``}
    ),
    pagina AS (
      SELECT b.alegra_id, row_number() OVER (ORDER BY ${ORDEN_SQL[f.orden]}, b.nombre, b.alegra_id) AS orden
      FROM base b WHERE ${condiciones(f)}
    )`
}

/** El principio del catálogo y cuántos quedan con cada filtro. `b` es lo escrito en el buscador, ya interpretado. */
export async function verCatalogo(tenantId: string, cfg: ConfigActiva, f: FiltrosCatalogo, b: Busqueda | null): Promise<ResultadoCatalogo> {
  const categoria = f.categoria === SIN_CATEGORIA ? null : f.categoria
  return leer(async (tx) => {
    const contar = (g: Grupo) => sql`
      SELECT ${g}::text AS grupo, v.valor, count(*)::int AS n
      FROM base b CROSS JOIN LATERAL ${esLista(g) ? sql`unnest(b.${sql.identifier(g)})` : sql`(SELECT b.${sql.identifier(g)})`} v(valor)
      WHERE ${condiciones(f, g)} AND v.valor IS NOT NULL GROUP BY 2`
    const [r] = filas<FilaResumen>(await tx.execute(sql`
      WITH RECURSIVE ${base(tenantId, cfg, f, b)},
      camino AS (
        SELECT id, nombre, parent_id, 0 AS n FROM shop_categories WHERE tenant_id = ${tenantId} AND id = ${categoria}::uuid
        UNION ALL
        SELECT s.id, s.nombre, s.parent_id, k.n + 1 FROM shop_categories s JOIN camino k ON s.id = k.parent_id WHERE s.tenant_id = ${tenantId}
      )
      SELECT
        (SELECT json_agg(alegra_id ORDER BY orden) FROM pagina WHERE orden <= ${MAX_PRODUCTOS}) AS ids,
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
    const ids = r.ids ?? []
    const datos = await leerFilas(tx, tenantId, cfg, ids.slice(0, POR_PAGINA))
    return {
      ids,
      items: datos.map((x) => aProducto(x, cfg, ahora)),
      total: r.total,
      facetas: {
        grupos: porGrupo((g) => (r.opciones ?? []).filter((o) => o.grupo === g).map(({ valor, n }) => ({ valor, n }))),
        categorias: (r.categorias ?? []).map((x) => ({ id: x.id, nombre: nombreCategoria(x.nombre), n: x.n })),
        exterior: r.exterior,
        conStock: r.con_stock,
      },
      camino: f.categoria === SIN_CATEGORIA
        ? [{ id: SIN_CATEGORIA, nombre: "Sin categoría" }]
        : (r.camino ?? []).map((x) => ({ id: x.id, nombre: nombreCategoria(x.nombre) })),
    }
  })
}

/** Los productos pedidos, en ese orden; falta el que ya no se vende. */
export async function productosDelCatalogo(tenantId: string, cfg: ConfigActiva, ids: string[]): Promise<ProductoMostrador[]> {
  const ahora = new Date()
  return leer(async (tx) => (await leerFilas(tx, tenantId, cfg, ids)).map((x) => aProducto(x, cfg, ahora)))
}

interface FilaCategoria {
  id: string
  parent_id: string | null
  nombre: string
  imagen_key: string | null
  n: number
  fotos: { key: string; w: number }[] | null
  sueltos: number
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
        WHERE ${vendibles(tenantId, cfg)}
      ),
      cuenta AS (SELECT a.propia, count(*)::int AS n FROM base b JOIN arbol a ON a.id = b.cat GROUP BY 1),
      foto AS (
        SELECT DISTINCT ON (a.propia) a.propia, b.fotos FROM base b JOIN arbol a ON a.id = b.cat
        WHERE jsonb_array_length(coalesce(b.fotos, '[]'::jsonb)) > 0
        ORDER BY a.propia, b.con_stock DESC, b.alegra_id
      )
      SELECT s.id, s.parent_id, s.nombre, s.imagen_key, cuenta.n, foto.fotos,
        (SELECT count(*)::int FROM base WHERE cat IS NULL) AS sueltos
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
    sinCategoria: datos[0]?.sueltos ?? 0,
  }
}
