import { and, asc, eq, sql } from "drizzle-orm"
import { getDb } from "@/db"
import { metodosEnvio, sucursales } from "@/db/schema"
import { leerConfigTransportista, transportistaPorId, type TransportistaDto, type TransportistaParaGuardar } from "@/lib/transportistas"

// Métodos `metodos_envio.tipo = 'transportista'` (0122). Uno por transportista y sucursal de origen: cada
// sucursal tiene su cuenta en el transportista y su ítem de Alegra. TODO filtra por `tenantId` (el del
// guard) y por tipo: los métodos por zona los administra `metodos-envio-repo`.

export type ResultadoTransportista =
  | { kind: "ok"; transportista: TransportistaDto }
  | { kind: "invalid"; campo: string; error: string }
  | { kind: "conflict"; campo: string; error: string }
  | { kind: "not_found" }

type Fila = typeof metodosEnvio.$inferSelect
type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0]

const DE_TRANSPORTISTA = eq(metodosEnvio.tipo, "transportista")

function aDto(m: Fila): TransportistaDto {
  const t = transportistaPorId(m.proveedor ?? "")
  return {
    id: m.id,
    nombre: m.nombre,
    proveedor: m.proveedor ?? "",
    sucursalOrigen: m.sucursalOrigen ?? "",
    activo: m.activo,
    orden: m.orden,
    gratisAplica: m.gratisAplica,
    itemAlegraId: m.itemAlegraId,
    itemAlegraIva: Number(m.itemAlegraIva),
    ...leerConfigTransportista(m.config, t),
  }
}

export async function listarTransportistas(tenantId: string): Promise<TransportistaDto[]> {
  const filas = await getDb()
    .select()
    .from(metodosEnvio)
    .where(and(eq(metodosEnvio.tenantId, tenantId), DE_TRANSPORTISTA))
    .orderBy(asc(metodosEnvio.orden), asc(metodosEnvio.nombre), asc(metodosEnvio.sucursalOrigen))
  return filas.map(aDto)
}

/** La sucursal existe y, para activar, tiene código postal de origen. null = todo bien. */
async function problemaDeSucursal(tx: Tx, tenantId: string, v: TransportistaParaGuardar): Promise<ResultadoTransportista | null> {
  const [s] = await tx
    .select({ cp: sucursales.cp, activa: sucursales.activa })
    .from(sucursales)
    .where(and(eq(sucursales.tenantId, tenantId), eq(sucursales.slug, v.sucursalOrigen)))
  if (!s) return { kind: "invalid", campo: "sucursalOrigen", error: "Seleccione una sucursal de la lista." }
  if (!v.activo) return null
  if (!s.activa) return { kind: "invalid", campo: "sucursalOrigen", error: "La sucursal está dada de baja: no puede despachar." }
  if (!s.cp) {
    return { kind: "invalid", campo: "sucursalOrigen", error: "Antes de activar, cargue el código postal de la sucursal en Configuración > Sucursales." }
  }
  return null
}

/** Crea (`id` null) o reemplaza un transportista. El proveedor y la sucursal de uno existente no cambian. */
export async function guardarTransportista(tenantId: string, id: string | null, v: TransportistaParaGuardar): Promise<ResultadoTransportista> {
  const t = transportistaPorId(v.proveedor)
  if (!t) return { kind: "invalid", campo: "proveedor", error: "Seleccione un transportista de la lista." }
  return getDb().transaction(async (tx): Promise<ResultadoTransportista> => {
    // Mismo lock que los métodos por zona: comparten la tabla y el slug único.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`metodos-envio:${tenantId}`}))`)
    const columnas = {
      activo: v.activo,
      orden: v.orden,
      gratisAplica: v.gratisAplica,
      itemAlegraId: v.itemAlegraId,
      itemAlegraIva: v.itemAlegraIva.toFixed(2),
      config: { servicios: v.servicios, entregas: v.entregas, recargoPct: v.recargoPct, recargoFijo: v.recargoFijo },
    }
    if (id) {
      const [actual] = await tx
        .select({ proveedor: metodosEnvio.proveedor, sucursalOrigen: metodosEnvio.sucursalOrigen })
        .from(metodosEnvio)
        .where(and(eq(metodosEnvio.tenantId, tenantId), DE_TRANSPORTISTA, eq(metodosEnvio.id, id)))
      if (!actual) return { kind: "not_found" }
      if (actual.proveedor !== v.proveedor || actual.sucursalOrigen !== v.sucursalOrigen) {
        return { kind: "invalid", campo: "sucursalOrigen", error: "El transportista y la sucursal no se pueden modificar. Cree otro método." }
      }
      const problema = await problemaDeSucursal(tx, tenantId, v)
      if (problema) return problema
      const [fila] = await tx.update(metodosEnvio).set({ ...columnas, updatedAt: new Date() }).where(eq(metodosEnvio.id, id)).returning()
      return { kind: "ok", transportista: aDto(fila) }
    }
    const problema = await problemaDeSucursal(tx, tenantId, v)
    if (problema) return problema
    const slug = `${v.proveedor}-${v.sucursalOrigen}`.slice(0, 40)
    const [existente] = await tx
      .select({ id: metodosEnvio.id })
      .from(metodosEnvio)
      .where(and(eq(metodosEnvio.tenantId, tenantId), eq(metodosEnvio.slug, slug)))
    if (existente) return { kind: "conflict", campo: "sucursalOrigen", error: "Esa sucursal ya tiene este transportista." }
    const [fila] = await tx
      .insert(metodosEnvio)
      .values({ ...columnas, tenantId, tipo: "transportista", proveedor: v.proveedor, sucursalOrigen: v.sucursalOrigen, slug, nombre: t.nombre })
      .returning()
    return { kind: "ok", transportista: aDto(fila) }
  })
}

/** Sólo se elimina uno inactivo, como los métodos por zona. Los pedidos conservan su copia. */
export async function eliminarTransportista(tenantId: string, id: string): Promise<{ kind: "ok" } | { kind: "conflict"; error: string } | { kind: "not_found" }> {
  return getDb().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`metodos-envio:${tenantId}`}))`)
    const [m] = await tx
      .select({ activo: metodosEnvio.activo })
      .from(metodosEnvio)
      .where(and(eq(metodosEnvio.tenantId, tenantId), DE_TRANSPORTISTA, eq(metodosEnvio.id, id)))
    if (!m) return { kind: "not_found" as const }
    if (m.activo) return { kind: "conflict" as const, error: "Desactive el transportista antes de eliminarlo." }
    await tx.delete(metodosEnvio).where(eq(metodosEnvio.id, id))
    return { kind: "ok" as const }
  })
}
