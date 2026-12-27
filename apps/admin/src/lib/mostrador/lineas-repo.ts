// Líneas del Mostrador en la base. Cada una es un contenido completo (`lineas.ts`), con las fotos y
// videos en el bucket público.

import { and, asc, eq, sql } from "drizzle-orm"
import { getDb } from "@/db"
import { mostradorLineas } from "@/db/schema"
import { basePublicaFotos, urlPublicaFoto } from "@/lib/shop-media"
import { productosDelCatalogo } from "./catalogo-repo"
import type { ConfigActiva } from "./config-repo"
import { conMedios, productosDeLinea, resumir, soloVendibles, type Linea, type ResumenLinea } from "./lineas"
import type { ProductoMostrador } from "./repo"

export interface LineaConProductos {
  linea: Linea
  productos: ProductoMostrador[]
}

const activas = (tenantId: string) => and(eq(mostradorLineas.tenantId, tenantId), eq(mostradorLineas.activa, true))

function publicar(l: Linea): Linea {
  const base = basePublicaFotos()
  return conMedios(l, (src) => urlPublicaFoto(src, base) ?? "")
}

export async function listarLineas(tenantId: string): Promise<ResumenLinea[]> {
  const filas = await getDb().select({ contenido: mostradorLineas.contenido }).from(mostradorLineas)
    .where(activas(tenantId)).orderBy(asc(mostradorLineas.orden), asc(mostradorLineas.slug))
  return filas.map((f) => resumir(publicar(f.contenido)))
}

/** Con el precio y el stock de este momento. null: no existe o está apagada. */
export async function leerLinea(tenantId: string, cfg: ConfigActiva, slug: string): Promise<LineaConProductos | null> {
  const [fila] = await getDb().select({ contenido: mostradorLineas.contenido }).from(mostradorLineas)
    .where(and(activas(tenantId), eq(mostradorLineas.slug, slug))).limit(1)
  if (!fila) return null
  const productos = await productosDelCatalogo(tenantId, cfg, productosDeLinea(fila.contenido))
  return { linea: publicar(soloVendibles(fila.contenido, new Set(productos.map((p) => p.id)))), productos }
}

export async function guardarLinea(tenantId: string, contenido: Linea, { orden, activa }: { orden: number; activa: boolean }) {
  await getDb().insert(mostradorLineas).values({ tenantId, slug: contenido.slug, orden, activa, contenido })
    .onConflictDoUpdate({
      target: [mostradorLineas.tenantId, mostradorLineas.slug],
      set: { orden, activa, contenido, updatedAt: sql`now()` },
    })
}
