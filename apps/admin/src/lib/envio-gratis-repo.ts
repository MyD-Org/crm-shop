import { and, asc, eq, inArray, sql } from "drizzle-orm"
import { getDb } from "@/db"
import { envioGratisReglaDestinos, envioGratisReglas, reglasVenta } from "@/db/schema"
import { completarLocalidades, type GeoLocalidad } from "@/lib/metodos-envio-localidades"
import { proyectarReglasGratis } from "@/lib/envio-gratis-proyeccion"
import {
  validarReglaGratis,
  type DestinoGratisDto,
  type DestinoGratisValidado,
  type ReglaGratisDto,
  type TipoDestinoGratis,
} from "@/lib/envio-gratis-validacion"

// Acceso a datos de las reglas de envío gratis por zona (change `envio-gratis-por-zona`, R1).
// TODO filtra por `tenantId` (el del guard, nunca el del body): una regla de otro tenant se comporta
// igual que una inexistente (not_found). Guardar es un REEMPLAZO COMPLETO de regla + destinos en UNA
// transacción con un lock por tenant, y en la MISMA transacción se reescribe la proyección a las
// columnas viejas `reglas_venta.envio_gratis_*` (D9) que el Shop anterior a R2 sigue leyendo.
// El centro y el rectángulo de las localidades se piden a Georef/Nominatim FUERA de la transacción
// (best-effort): si fallan, queda el dato que ya había para esa localidad.

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0]
type Completar = (locs: { georefId: string }[]) => Promise<({ georefId: string } & GeoLocalidad)[]>

export type ResultadoRegla =
  | { kind: "ok"; regla: ReglaGratisDto }
  | { kind: "invalid"; campo: string; error: string }
  | { kind: "conflict"; campo: string; error: string }
  | { kind: "not_found" }

export type ResultadoSimple = { kind: "ok" } | { kind: "not_found" }

const MSG_CONCURRENCIA = "Uno de los destinos ya está en otra regla. Revise los destinos e inténtelo nuevamente."

function codigoPg(err: unknown): string | undefined {
  for (let e: unknown = err, i = 0; e && i < 3; e = (e as { cause?: unknown }).cause, i++) {
    const code = (e as { code?: unknown }).code
    if (typeof code === "string") return code
  }
  return undefined
}

async function bloquearTenant(tx: Tx, tenantId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`envio-gratis:${tenantId}`}))`)
}

const num = (v: string | null): number | null => (v === null ? null : Number(v))
const aNumeric = (n: number): string => n.toFixed(6)

type FilaDestino = typeof envioGratisReglaDestinos.$inferSelect

function geoDeFila(l: FilaDestino): GeoLocalidad {
  const lat = num(l.centroLat)
  const lon = num(l.centroLon)
  const [sur, oeste, norte, este] = [num(l.bboxSur), num(l.bboxOeste), num(l.bboxNorte), num(l.bboxEste)]
  return {
    centro: lat !== null && lon !== null ? { lat, lon } : null,
    bbox: sur !== null && oeste !== null && norte !== null && este !== null ? { sur, oeste, norte, este } : null,
  }
}

const ORDEN_TIPO: Record<TipoDestinoGratis, number> = { pais: 0, provincia: 1, localidad: 2 }

async function cargar(db: Tx | ReturnType<typeof getDb>, tenantId: string): Promise<ReglaGratisDto[]> {
  const reglas = await db
    .select()
    .from(envioGratisReglas)
    .where(eq(envioGratisReglas.tenantId, tenantId))
    .orderBy(asc(envioGratisReglas.orden), asc(envioGratisReglas.nombre))
  if (reglas.length === 0) return []
  const destinos = await db
    .select()
    .from(envioGratisReglaDestinos)
    .where(inArray(envioGratisReglaDestinos.reglaId, reglas.map((r) => r.id)))
  return reglas.map((r) => ({
    id: r.id,
    nombre: r.nombre,
    activo: r.activo,
    orden: r.orden,
    minimo: num(r.minimo),
    destinos: destinos
      .filter((d) => d.reglaId === r.id)
      .map(
        (d): DestinoGratisDto => ({
          tipo: d.tipo as TipoDestinoGratis,
          provinciaClave: d.provinciaClave,
          georefId: d.georefId,
          etiqueta: d.etiqueta,
          abreviaturas: d.abreviaturas,
        }),
      )
      .sort(
        (a, b) =>
          ORDEN_TIPO[a.tipo] - ORDEN_TIPO[b.tipo] ||
          (a.provinciaClave ?? "").localeCompare(b.provinciaClave ?? "") ||
          (a.etiqueta ?? "").localeCompare(b.etiqueta ?? "", "es"),
      ),
  }))
}

export async function listarReglas(tenantId: string): Promise<ReglaGratisDto[]> {
  return cargar(getDb(), tenantId)
}

/** Reescribe `reglas_venta.envio_gratis_*` con la proyección de las reglas actuales (D9). */
async function proyectar(tx: Tx, tenantId: string): Promise<void> {
  const p = proyectarReglasGratis(await cargar(tx, tenantId))
  const columnas = {
    envioGratisActivo: p.gratisActivo,
    envioGratisAlcance: p.alcance,
    envioGratisProvincias: p.provincias,
    envioGratisMinimoModo: p.minimoModo,
    envioGratisMinimo: p.minimo === null ? null : p.minimo.toFixed(2),
  }
  await tx
    .insert(reglasVenta)
    .values({ tenantId, ...columnas })
    .onConflictDoUpdate({ target: reglasVenta.tenantId, set: { ...columnas, updatedAt: new Date() } })
}

async function escribirDestinos(
  tx: Tx,
  tenantId: string,
  reglaId: string,
  destinos: DestinoGratisValidado[],
  geo: Map<string, GeoLocalidad>,
  geoPrevia: Map<string, GeoLocalidad>,
): Promise<void> {
  if (destinos.length === 0) return
  await tx.insert(envioGratisReglaDestinos).values(
    destinos.map((d) => {
      // Si ahora no se pudo obtener el dato (Georef/Nominatim caídos), queda el que ya había.
      const nuevo = d.georefId ? geo.get(d.georefId) : undefined
      const previa = d.georefId ? geoPrevia.get(d.georefId) : undefined
      const centro = d.tipo === "localidad" ? (nuevo?.centro ?? previa?.centro ?? null) : null
      const bbox = d.tipo === "localidad" ? (nuevo?.bbox ?? previa?.bbox ?? null) : null
      return {
        reglaId,
        // Siempre el tenant de la regla (no hay FK compuesta).
        tenantId,
        tipo: d.tipo,
        provinciaClave: d.provinciaClave,
        georefId: d.georefId,
        etiqueta: d.etiqueta,
        nombreNorm: d.nombreNorm,
        abreviaturas: d.abreviaturas,
        centroLat: centro ? aNumeric(centro.lat) : null,
        centroLon: centro ? aNumeric(centro.lon) : null,
        bboxSur: bbox ? aNumeric(bbox.sur) : null,
        bboxOeste: bbox ? aNumeric(bbox.oeste) : null,
        bboxNorte: bbox ? aNumeric(bbox.norte) : null,
        bboxEste: bbox ? aNumeric(bbox.este) : null,
      }
    }),
  )
}

/**
 * Alta (`id` null) o reemplazo completo de una regla. Primero valida el formato (400); después
 * completa los geodatos fuera de la transacción y, ya con el lock, revalida contra las demás reglas
 * del tenant (409 si un destino ya está en otra).
 */
export async function guardarRegla(
  tenantId: string,
  id: string | null,
  body: unknown,
  completar: Completar = completarLocalidades,
): Promise<ResultadoRegla> {
  const formato = validarReglaGratis(body, [])
  if (!formato.ok) return { kind: "invalid", campo: formato.campo, error: formato.error }

  const locs = formato.regla.destinos.filter((d) => d.tipo === "localidad" && d.georefId).map((d) => ({ georefId: d.georefId as string }))
  let geo = new Map<string, GeoLocalidad>()
  if (locs.length > 0) {
    try {
      geo = new Map((await completar(locs)).map((l) => [l.georefId, { centro: l.centro, bbox: l.bbox }]))
    } catch {
      // best-effort: sin geodatos nuevos se conservan los previos.
    }
  }

  try {
    const r = await getDb().transaction(async (tx): Promise<ResultadoRegla | { kind: "listo"; id: string }> => {
      await bloquearTenant(tx, tenantId)
      if (id) {
        const [actual] = await tx
          .select({ id: envioGratisReglas.id })
          .from(envioGratisReglas)
          .where(and(eq(envioGratisReglas.tenantId, tenantId), eq(envioGratisReglas.id, id)))
        if (!actual) return { kind: "not_found" }
      }
      const otras = (await cargar(tx, tenantId)).filter((o) => o.id !== id)
      const v = validarReglaGratis(body, otras)
      if (!v.ok) return { kind: "conflict", campo: v.campo, error: v.error }
      const regla = v.regla
      const columnas = { nombre: regla.nombre, activo: regla.activo, orden: regla.orden, minimo: regla.minimo === null ? null : regla.minimo.toFixed(2) }

      let reglaId: string
      let geoPrevia = new Map<string, GeoLocalidad>()
      if (id) {
        const previas = await tx.select().from(envioGratisReglaDestinos).where(eq(envioGratisReglaDestinos.reglaId, id))
        geoPrevia = new Map(previas.filter((p) => p.georefId).map((p) => [p.georefId as string, geoDeFila(p)]))
        await tx.update(envioGratisReglas).set({ ...columnas, updatedAt: new Date() }).where(eq(envioGratisReglas.id, id))
        await tx.delete(envioGratisReglaDestinos).where(eq(envioGratisReglaDestinos.reglaId, id))
        reglaId = id
      } else {
        const [fila] = await tx.insert(envioGratisReglas).values({ ...columnas, tenantId }).returning({ id: envioGratisReglas.id })
        reglaId = fila.id
      }
      await escribirDestinos(tx, tenantId, reglaId, regla.destinos, geo, geoPrevia)
      await proyectar(tx, tenantId)
      return { kind: "listo", id: reglaId }
    })
    if (r.kind !== "listo") return r
    const guardada = (await listarReglas(tenantId)).find((x) => x.id === r.id)
    if (!guardada) throw new Error("La regla recién guardada no se encontró")
    return { kind: "ok", regla: guardada }
  } catch (err) {
    if (codigoPg(err) === "23505") return { kind: "conflict", campo: "destinos", error: MSG_CONCURRENCIA }
    throw err
  }
}

/** Activa o desactiva una regla sin tocar sus destinos; reescribe la proyección. */
export async function activarRegla(tenantId: string, id: string, activo: boolean): Promise<ResultadoRegla> {
  const r = await getDb().transaction(async (tx): Promise<boolean> => {
    await bloquearTenant(tx, tenantId)
    const filas = await tx
      .update(envioGratisReglas)
      .set({ activo, updatedAt: new Date() })
      .where(and(eq(envioGratisReglas.tenantId, tenantId), eq(envioGratisReglas.id, id)))
      .returning({ id: envioGratisReglas.id })
    if (filas.length === 0) return false
    await proyectar(tx, tenantId)
    return true
  })
  if (!r) return { kind: "not_found" }
  const regla = (await listarReglas(tenantId)).find((x) => x.id === id)
  return regla ? { kind: "ok", regla } : { kind: "not_found" }
}

/** Borra la regla (sus destinos caen en cascada) y reescribe la proyección. */
export async function borrarRegla(tenantId: string, id: string): Promise<ResultadoSimple> {
  return getDb().transaction(async (tx): Promise<ResultadoSimple> => {
    await bloquearTenant(tx, tenantId)
    const filas = await tx
      .delete(envioGratisReglas)
      .where(and(eq(envioGratisReglas.tenantId, tenantId), eq(envioGratisReglas.id, id)))
      .returning({ id: envioGratisReglas.id })
    if (filas.length === 0) return { kind: "not_found" }
    await proyectar(tx, tenantId)
    return { kind: "ok" }
  })
}

export type { ReglaGratisDto }
