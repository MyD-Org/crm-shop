import { and, asc, eq, ne } from "drizzle-orm"
import { getDb } from "@/db"
import { alegraCuentas, mostradorConfig, sucursales } from "@/db/schema"
import { objetivosDeTenant } from "@/lib/alegra-contacts-objetivos"
import { leerListasDeAlegra, type ListasDeAlegra } from "@/lib/listas-alegra-selector"
import { getTenantByIdFromDb, type TenantConfig } from "@/lib/tenants"
import { PAPELES_LISTA, validarEntradaConfig, type ListaElegida, type ListasMostrador } from "./config"

// Configuración del Mostrador por sucursal. TODO filtra por `tenantId` (el del guard). La cuenta
// sale SIEMPRE de la sucursal (nunca del body) y no puede ser la principal. Los nombres de las
// listas salen de Alegra, no de la pantalla.

export interface ConfigDto {
  activo: boolean
  /** false: la cuenta de la sucursal cambió desde que se guardó (las listas son de otra cuenta). */
  vigente: boolean
  listas: ListasMostrador
}

export interface EstadoMostrador {
  cuenta: { nombre: string }
  config: ConfigDto | null
  opciones: ListaElegida[]
  /** false: Alegra no respondió; no se pueden elegir listas nuevas. */
  listasLeidas: boolean
}

export type ResultadoConfig<T> =
  | { kind: "ok"; valor: T }
  | { kind: "not_found" }
  | { kind: "invalid"; campo: string; error: string }
  | { kind: "conflict"; error: string }
  | { kind: "sin_listas"; error: string }

export interface DepsListas {
  leerListas?: (base: TenantConfig, cuentaSlug: string) => Promise<ListasDeAlegra>
}

const MSG_SIN_CUENTA = "El Mostrador requiere una sucursal con una cuenta de Alegra propia y activa."
const MSG_SIN_LISTAS = "No pudimos leer las listas de precios de Alegra. Inténtelo nuevamente."

export interface ConfigActiva {
  sucursal: string
  /** Nombre de la sucursal, para mostrar. */
  nombre: string
  cuentaId: string
  listas: ListasMostrador
}

/** Las sucursales del tenant con el Mostrador activo y la cuenta vigente (y secundaria). */
export async function configsActivas(tenantId: string): Promise<ConfigActiva[]> {
  return getDb()
    .select({ sucursal: mostradorConfig.sucursal, nombre: sucursales.nombre, cuentaId: mostradorConfig.cuentaId, listas: mostradorConfig.listas })
    .from(mostradorConfig)
    .innerJoin(
      sucursales,
      and(
        eq(sucursales.tenantId, mostradorConfig.tenantId),
        eq(sucursales.slug, mostradorConfig.sucursal),
        eq(sucursales.cuentaAlegraId, mostradorConfig.cuentaId),
      ),
    )
    .innerJoin(
      alegraCuentas,
      and(eq(alegraCuentas.tenantId, mostradorConfig.tenantId), eq(alegraCuentas.id, mostradorConfig.cuentaId)),
    )
    .where(and(eq(mostradorConfig.tenantId, tenantId), eq(mostradorConfig.activo, true), ne(alegraCuentas.principal, true)))
    .orderBy(asc(mostradorConfig.sucursal))
}

/** ¿El tenant tiene alguna sucursal con el Mostrador activo y con la cuenta vigente? */
export async function hayConfigActiva(tenantId: string): Promise<boolean> {
  return (await configsActivas(tenantId)).length > 0
}

/** La sucursal, su cuenta secundaria activa (o el motivo por el que no sirve) y lo guardado. */
async function leerSucursal(tenantId: string, slug: string) {
  const db = getDb()
  const [suc] = await db
    .select({ cuentaId: sucursales.cuentaAlegraId })
    .from(sucursales)
    .where(and(eq(sucursales.tenantId, tenantId), eq(sucursales.slug, slug)))
  if (!suc) return null
  const [cuenta] = suc.cuentaId
    ? await db
        .select({ id: alegraCuentas.id, slug: alegraCuentas.slug, nombre: alegraCuentas.nombre, principal: alegraCuentas.principal, activa: alegraCuentas.activa })
        .from(alegraCuentas)
        .where(and(eq(alegraCuentas.tenantId, tenantId), eq(alegraCuentas.id, suc.cuentaId)))
    : []
  const [config] = await db
    .select()
    .from(mostradorConfig)
    .where(and(eq(mostradorConfig.tenantId, tenantId), eq(mostradorConfig.sucursal, slug)))
  return { cuenta: cuenta && !cuenta.principal && cuenta.activa ? cuenta : null, config }
}

/** Listas activas de ESA cuenta (con caché), o null si no se pudieron leer. */
async function opcionesDeCuenta(tenantId: string, cuentaSlug: string, deps: DepsListas): Promise<ListaElegida[] | null> {
  const base = await getTenantByIdFromDb(tenantId)
  if (!base) return null
  const leer =
    deps.leerListas ?? ((b: TenantConfig, slug: string) => leerListasDeAlegra(b, { objetivos: (t) => objetivosDeTenant(t, slug) }))
  const listas = (await leer(base, cuentaSlug)).porCuenta[cuentaSlug]
  return listas?.filter((l) => l.status !== "inactive").map((l) => ({ id: l.alegraId, nombre: l.name })) ?? null
}

const dto = (config: typeof mostradorConfig.$inferSelect, cuentaId: string): ConfigDto => ({
  activo: config.activo,
  vigente: config.cuentaId === cuentaId,
  listas: config.listas,
})

export async function leerEstadoMostrador(
  tenantId: string,
  slug: string,
  deps: DepsListas = {},
): Promise<ResultadoConfig<EstadoMostrador>> {
  const datos = await leerSucursal(tenantId, slug)
  if (!datos) return { kind: "not_found" }
  const { cuenta, config } = datos
  if (!cuenta) return { kind: "conflict", error: MSG_SIN_CUENTA }
  const opciones = await opcionesDeCuenta(tenantId, cuenta.slug, deps)
  return {
    kind: "ok",
    valor: {
      cuenta: { nombre: cuenta.nombre },
      config: config ? dto(config, cuenta.id) : null,
      opciones: opciones ?? [],
      listasLeidas: opciones !== null,
    },
  }
}

export async function guardarConfigMostrador(
  tenantId: string,
  slug: string,
  body: unknown,
  actorId: string,
  deps: DepsListas = {},
): Promise<ResultadoConfig<ConfigDto>> {
  const datos = await leerSucursal(tenantId, slug)
  if (!datos) return { kind: "not_found" }
  const { cuenta, config } = datos
  if (!cuenta) return { kind: "conflict", error: MSG_SIN_CUENTA }

  const entrada = validarEntradaConfig(body)
  if (!entrada.ok) return { kind: "invalid", campo: entrada.campo, error: entrada.error }
  const { activo, ids } = entrada.valor
  const elegidos = PAPELES_LISTA.filter((p) => ids[p] !== undefined)

  // Lo ya guardado para esta misma cuenta no se vuelve a pedir: desactivar tiene que funcionar
  // aunque Alegra no responda.
  const guardadas = config?.cuentaId === cuenta.id ? config.listas : undefined
  let opciones: ListaElegida[] = []
  if (elegidos.some((p) => guardadas?.[p]?.id !== ids[p])) {
    const leidas = await opcionesDeCuenta(tenantId, cuenta.slug, deps)
    if (!leidas) return { kind: "sin_listas", error: MSG_SIN_LISTAS }
    opciones = leidas
  }

  const listas: Partial<ListasMostrador> = {}
  for (const papel of elegidos) {
    const lista = guardadas?.[papel]?.id === ids[papel] ? guardadas?.[papel] : opciones.find((o) => o.id === ids[papel])
    if (!lista) return { kind: "invalid", campo: papel, error: "Esa lista no existe en la cuenta de Alegra de la sucursal." }
    listas[papel] = lista
  }

  const valores = { cuentaId: cuenta.id, activo, listas: listas as ListasMostrador, updatedAt: new Date(), updatedPor: actorId }
  const [fila] = await getDb()
    .insert(mostradorConfig)
    .values({ tenantId, sucursal: slug, ...valores })
    .onConflictDoUpdate({ target: [mostradorConfig.tenantId, mostradorConfig.sucursal], set: valores })
    .returning()
  return { kind: "ok", valor: dto(fila, cuenta.id) }
}
