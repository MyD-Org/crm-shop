/**
 * Peso y medidas con los que se cotiza cada producto. SOLO servidor.
 *
 * Por producto: el juego COMPLETO de sus datos reales (peso y tres lados); si falta cualquiera, el juego típico de
 * su categoría en la tienda o el de la ascendiente más cercana que lo tenga. Nunca se mezclan reales y típicos.
 * Un producto sin ninguno de los dos no está en el resultado: ese carrito no se cotiza con transportistas.
 */
import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { crmCatalogDatosEnvio, crmCatalogo, crmCategoriaDatosEnvio, crmCategorias, crmOverlay } from "@/db/crm";
import { enTenantCatalogo } from "../catalogo-fuente";
import { shopCuentaPrecios } from "../cuenta-alegra";
import { shopTenantId } from "../tenant";

export interface DatosProducto {
  pesoKg: number;
  ladosCm: [number, number, number];
  /** true = valores típicos de la categoría. */
  estimado: boolean;
}

interface Medidas {
  pesoKg: string | null;
  altoCm: string | null;
  anchoCm: string | null;
  largoCm: string | null;
}

/** Los cuatro valores positivos, o null si falta alguno. */
function completo(m: Medidas | undefined): Omit<DatosProducto, "estimado"> | null {
  if (!m) return null;
  const n = [m.pesoKg, m.altoCm, m.anchoCm, m.largoCm].map(Number);
  return n.every((x) => Number.isFinite(x) && x > 0) ? { pesoKg: n[0], ladosCm: [n[1], n[2], n[3]] } : null;
}

/** Puro: resuelve cada producto con lo leído. */
export function resolverDatosEnvio(a: {
  productos: { id: string; categoriaId: string | null }[];
  reales: Map<string, Medidas>;
  padres: Map<string, string | null>;
  tipicos: Map<string, Medidas>;
}): Map<string, DatosProducto> {
  const out = new Map<string, DatosProducto>();
  for (const p of a.productos) {
    const real = completo(a.reales.get(p.id));
    if (real) {
      out.set(p.id, { ...real, estimado: false });
      continue;
    }
    // Hasta 3 niveles; `vistas` corta un ciclo si alguna vez lo hubiera.
    const vistas = new Set<string>();
    for (let c = p.categoriaId; c && !vistas.has(c); c = a.padres.get(c) ?? null) {
      vistas.add(c);
      const tipico = completo(a.tipicos.get(c));
      if (tipico) {
        out.set(p.id, { ...tipico, estimado: true });
        break;
      }
    }
  }
  return out;
}

export async function datosEnvioDeProductos(ids: readonly string[]): Promise<Map<string, DatosProducto>> {
  if (ids.length === 0) return new Map();
  const db = getDb();
  const tenant = shopTenantId();
  const [productos, reales] = await Promise.all([
    // La categoría es la del overlay del ancla: una variante hereda la de su grupo.
    db
      .select({ id: crmCatalogo.alegraId, categoriaId: crmOverlay.categoriaId })
      .from(crmCatalogo)
      .leftJoin(crmOverlay, and(eq(crmOverlay.tenantId, crmCatalogo.tenantId), eq(crmOverlay.alegraId, crmCatalogo.overlayAlegraId)))
      .where(and(enTenantCatalogo(shopCuentaPrecios()), inArray(crmCatalogo.alegraId, [...ids]))),
    db
      .select()
      .from(crmCatalogDatosEnvio)
      .where(and(eq(crmCatalogDatosEnvio.tenantId, tenant), inArray(crmCatalogDatosEnvio.alegraId, [...ids]))),
  ]);
  const mapaReales = new Map(reales.map((r) => [r.alegraId, r]));
  const faltan = productos.some((p) => !completo(mapaReales.get(p.id)));
  const [categorias, tipicos] = faltan
    ? await Promise.all([
        db.select({ id: crmCategorias.id, parentId: crmCategorias.parentId }).from(crmCategorias).where(eq(crmCategorias.tenantId, tenant)),
        db.select().from(crmCategoriaDatosEnvio).where(eq(crmCategoriaDatosEnvio.tenantId, tenant)),
      ])
    : [[], []];
  return resolverDatosEnvio({
    productos,
    reales: mapaReales,
    padres: new Map(categorias.map((c) => [c.id, c.parentId])),
    tipicos: new Map(tipicos.map((t) => [t.categoriaId, t])),
  });
}
