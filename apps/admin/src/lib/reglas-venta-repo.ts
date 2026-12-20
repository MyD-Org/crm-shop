import { eq } from "drizzle-orm"
import { getDb } from "@/db"
import { reglasVenta } from "@/db/schema"
import {
  REGLAS_VENTA_DEFAULT,
  validarReglasVenta,
  type Invalido,
  type ReglasVenta,
  type RetiroSinStock,
} from "@/lib/reglas-venta-validacion"
import { ENVIO_DEFAULT, validarEnvio, type ConfigEnvio, type Invalido as InvalidoEnvio } from "@/lib/envios-validacion"
import {
  DESPACHO_DEFAULT,
  validarDespacho,
  type ConfigDespacho,
  type Invalido as InvalidoDespacho,
} from "@/lib/despacho-validacion"

// Acceso a datos de las reglas de venta (change `sucursales-igz-mdp`, rebanada B). Una fila por
// tenant; si falta (tenant nuevo) se devuelven los defaults y el primer guardado la crea. TODO
// filtra por `tenantId` (el del guard, nunca el del body).

type Fila = typeof reglasVenta.$inferSelect

export const toReglasDto = (r: Fila): ReglasVenta => ({
  respaldoEnvio: r.respaldoEnvio,
  retiroSinStock: r.retiroSinStock as RetiroSinStock,
  trasladoDias: r.trasladoDias,
  reservaDias: r.reservaDias,
  avisoSinContactarHoras: r.avisoSinContactarHoras,
  contactoHorasHabiles: r.contactoHorasHabiles,
  mensajeConfirmacion: r.mensajeConfirmacion,
})

export async function leerReglasVenta(tenantId: string): Promise<ReglasVenta> {
  const [fila] = await getDb().select().from(reglasVenta).where(eq(reglasVenta.tenantId, tenantId))
  return fila ? toReglasDto(fila) : { ...REGLAS_VENTA_DEFAULT }
}

export type ResultadoReglas = { kind: "ok"; reglas: ReglasVenta } | ({ kind: "invalid" } & Omit<Invalido, "ok">)

/** Upsert parcial: lo que no viene queda como estaba (o en el default si la fila no existía). */
export async function guardarReglasVenta(tenantId: string, body: unknown): Promise<ResultadoReglas> {
  const v = validarReglasVenta(body)
  if (!v.ok) return { kind: "invalid", campo: v.campo, error: v.error }
  const [fila] = await getDb()
    .insert(reglasVenta)
    .values({ tenantId, ...v.cambios })
    .onConflictDoUpdate({ target: reglasVenta.tenantId, set: { ...v.cambios, updatedAt: new Date() } })
    .returning()
  return { kind: "ok", reglas: toReglasDto(fila) }
}

// Envío configurable (change `envio-gratis-configurable`, rebanada A). Vive en la MISMA fila que
// las reglas de venta pero con lectura y guardado propios: guardar el envío no toca las otras
// reglas y viceversa (el upsert parcial sólo nombra sus columnas). Desde `envio-gratis-por-zona`
// (R1) sólo se edita el interruptor de domicilio: las columnas `envio_gratis_*` las escribe la
// proyección de las reglas de envío gratis (`envio-gratis-repo`), nunca este guardado.

export const toEnvioDto = (r: Fila): ConfigEnvio => ({ domicilioActivo: r.envioDomicilioActivo })

export async function leerEnvio(tenantId: string): Promise<ConfigEnvio> {
  const [fila] = await getDb().select().from(reglasVenta).where(eq(reglasVenta.tenantId, tenantId))
  return fila ? toEnvioDto(fila) : { ...ENVIO_DEFAULT }
}

export type ResultadoEnvio = { kind: "ok"; envio: ConfigEnvio } | ({ kind: "invalid" } & Omit<InvalidoEnvio, "ok">)

/** Upsert del interruptor de domicilio: no pisa las demás columnas de la fila (las gratis tampoco). */
export async function guardarEnvio(tenantId: string, body: unknown): Promise<ResultadoEnvio> {
  const v = validarEnvio(body)
  if (!v.ok) return { kind: "invalid", campo: v.campo, error: v.error }
  const columnas = { envioDomicilioActivo: v.envio.domicilioActivo }
  const [fila] = await getDb()
    .insert(reglasVenta)
    .values({ tenantId, ...columnas })
    .onConflictDoUpdate({ target: reglasVenta.tenantId, set: { ...columnas, updatedAt: new Date() } })
    .returning()
  return { kind: "ok", envio: toEnvioDto(fila) }
}

// Plazo de despacho (migración 0093). Misma fila, lectura y guardado propios, como el envío.

export const toDespachoDto = (r: Fila): ConfigDespacho => ({
  visible: r.despachoVisible,
  diasHabiles: r.despachoDiasHabiles,
})

export async function leerDespacho(tenantId: string): Promise<ConfigDespacho> {
  const [fila] = await getDb().select().from(reglasVenta).where(eq(reglasVenta.tenantId, tenantId))
  return fila ? toDespachoDto(fila) : { ...DESPACHO_DEFAULT }
}

export type ResultadoDespacho =
  | { kind: "ok"; despacho: ConfigDespacho }
  | ({ kind: "invalid" } & Omit<InvalidoDespacho, "ok">)

/** Upsert del plazo de despacho: no pisa las demás reglas de la fila. */
export async function guardarDespacho(tenantId: string, body: unknown): Promise<ResultadoDespacho> {
  const v = validarDespacho(body)
  if (!v.ok) return { kind: "invalid", campo: v.campo, error: v.error }
  const columnas = { despachoVisible: v.despacho.visible, despachoDiasHabiles: v.despacho.diasHabiles }
  const [fila] = await getDb()
    .insert(reglasVenta)
    .values({ tenantId, ...columnas })
    .onConflictDoUpdate({ target: reglasVenta.tenantId, set: { ...columnas, updatedAt: new Date() } })
    .returning()
  return { kind: "ok", despacho: toDespachoDto(fila) }
}
