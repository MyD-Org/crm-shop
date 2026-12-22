import { and, asc, eq, isNull, or, sql } from "drizzle-orm"
import { getDb } from "@/db"
import { catalogDatosEnvio, catalogOverlay, categoriaDatosEnvio, shopCategories } from "@/db/schema"
import { ascendientes, heredaDe, type CategoriaArbol, type ValoresTipicos } from "@/lib/categoria-datos-envio"

// Acceso a `categoria_datos_envio` (0122). TODO filtra por `tenantId` (el del guard): una categoría de
// otro tenant se comporta como inexistente.

export interface CategoriaValoresDto {
  id: string
  /** "Iluminación › Apliques". */
  ruta: string
  propio: ValoresTipicos | null
  /** Nombre de la categoría de la que hereda; null si tiene valor propio o no hereda de ninguna. */
  heredadoDe: string | null
  /** Productos visibles de esta categoría (sin contar subcategorías) sin peso o medidas propios. */
  sinDatos: number
}

export async function listarValoresTipicos(tenantId: string): Promise<CategoriaValoresDto[]> {
  const db = getDb()
  const [categorias, valores, faltantes] = await Promise.all([
    db
      .select({ id: shopCategories.id, parentId: shopCategories.parentId, nombre: shopCategories.nombre })
      .from(shopCategories)
      .where(eq(shopCategories.tenantId, tenantId))
      .orderBy(asc(shopCategories.orden), asc(shopCategories.nombre)),
    db.select().from(categoriaDatosEnvio).where(eq(categoriaDatosEnvio.tenantId, tenantId)),
    db
      .select({ categoriaId: catalogOverlay.categoriaId, n: sql<number>`count(*)::int` })
      .from(catalogOverlay)
      .leftJoin(
        catalogDatosEnvio,
        and(eq(catalogDatosEnvio.tenantId, catalogOverlay.tenantId), eq(catalogDatosEnvio.alegraId, catalogOverlay.alegraId)),
      )
      .where(
        and(
          eq(catalogOverlay.tenantId, tenantId),
          eq(catalogOverlay.visible, true),
          or(isNull(catalogDatosEnvio.pesoKg), isNull(catalogDatosEnvio.altoCm), isNull(catalogDatosEnvio.anchoCm), isNull(catalogDatosEnvio.largoCm)),
        ),
      )
      .groupBy(catalogOverlay.categoriaId),
  ])
  const porId = new Map<string, CategoriaArbol>(categorias.map((c) => [c.id, c]))
  const propios = new Map(
    valores.map((v): [string, ValoresTipicos] => [
      v.categoriaId,
      { pesoKg: Number(v.pesoKg), altoCm: Number(v.altoCm), anchoCm: Number(v.anchoCm), largoCm: Number(v.largoCm) },
    ]),
  )
  const conValores = new Set(propios.keys())
  const sinDatos = new Map(faltantes.map((f) => [f.categoriaId, f.n]))
  return categorias
    .map((c): CategoriaValoresDto => {
      const propio = propios.get(c.id) ?? null
      return {
        id: c.id,
        ruta: [...ascendientes(c.id, porId).reverse(), c].map((x) => x.nombre).join(" › "),
        propio,
        heredadoDe: propio ? null : (heredaDe(c.id, porId, conValores)?.nombre ?? null),
        sinDatos: sinDatos.get(c.id) ?? 0,
      }
    })
    .sort((a, b) => a.ruta.localeCompare(b.ruta, "es"))
}

/** `valores` null = borra el valor propio (vuelve a heredar). false = la categoría no es del tenant. */
export async function guardarValoresTipicos(tenantId: string, categoriaId: string, valores: ValoresTipicos | null): Promise<boolean> {
  const db = getDb()
  const [c] = await db
    .select({ id: shopCategories.id })
    .from(shopCategories)
    .where(and(eq(shopCategories.tenantId, tenantId), eq(shopCategories.id, categoriaId)))
  if (!c) return false
  if (!valores) {
    await db.delete(categoriaDatosEnvio).where(and(eq(categoriaDatosEnvio.tenantId, tenantId), eq(categoriaDatosEnvio.categoriaId, categoriaId)))
    return true
  }
  const columnas = {
    pesoKg: String(valores.pesoKg),
    altoCm: String(valores.altoCm),
    anchoCm: String(valores.anchoCm),
    largoCm: String(valores.largoCm),
  }
  await db
    .insert(categoriaDatosEnvio)
    .values({ tenantId, categoriaId, ...columnas })
    .onConflictDoUpdate({ target: [categoriaDatosEnvio.tenantId, categoriaDatosEnvio.categoriaId], set: { ...columnas, updatedAt: new Date() } })
  return true
}
