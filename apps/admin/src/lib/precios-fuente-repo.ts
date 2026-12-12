import { and, asc, eq, sql } from "drizzle-orm"
import { getDb, type Db } from "@/db"
import { alegraCuentas, listaPrecioFuenteAlegra, listasPrecioOnline, preciosFuenteCuenta, preciosOnlineCambios } from "@/db/schema"
import type { AlegraPriceList } from "./alegra"
import { CUENTA_ALEGRA_PRINCIPAL } from "./alegra-contacts-repo"
import { leerListasDeAlegra, type ListasDeAlegra } from "./listas-alegra-selector"
import { marcarSombraPendiente } from "./precios-alegra-sombra"
import { leerCuentasConSitio } from "./precios-fuente-tiendas"
import { lockTenant, PreciosOnlineError, type Tx, type UsuarioActor } from "./precios-online-repo"
import { origenSeguro } from "./shop-destino"
import { getTenantByIdFromDb, type TenantConfig } from "./tenants"

// Fuente de precios por cuenta de Alegra (change `precios-desde-listas-alegra`, E1): vínculos
// "lista web × cuenta -> lista de precios de Alegra de esa cuenta". El sitio de la tienda de cada
// cuenta se deduce (`precios-fuente-sitios.ts`); `guardarSitioCuenta` sólo guarda el respaldo (c)
// de esa deducción y no tiene pantalla. Guardar un vínculo crea la fila de la cuenta en `precios_fuente_cuenta` en modo
// `calculo` (no cambia ningún precio mostrado) y deja su sombra pendiente de recalcular por tramos. Todo filtra por el tenant de la sesión; cada cambio
// deja historial en `precios_online_cambios` (tipo `fuente_vinculo`). Textos en usted.

export const MSG_LISTA_NO_EXISTE = "La lista de precios indicada no existe."
export const MSG_CUENTA_NO_EXISTE = "La cuenta de Alegra indicada no existe o no está activa."
export const MSG_LISTA_ALEGRA_NO_EXISTE = (cuenta: string) =>
  `La lista de Alegra indicada no existe en la cuenta ${cuenta}. Seleccione una de esa cuenta.`
export const MSG_LISTAS_NO_LEIDAS = (cuenta: string) =>
  `No se pudieron leer las listas de Alegra de la cuenta ${cuenta}. Inténtelo nuevamente en unos minutos.`
export const MSG_SITIO_INVALIDO = "Ingrese la dirección del sitio con https (por ejemplo, https://tienda.cliente.example)."
export const MSG_SITIO_REQUERIDO = (cuenta: string) => `Ingrese el sitio de la tienda de ${cuenta}.`
export const MSG_SITIO_EN_USO = "Ese sitio ya está asignado a otra cuenta."

export interface CuentaFuenteDto {
  id: string
  slug: string
  nombre: string
  principal: boolean
  /** `calculo` si la cuenta todavía no tiene fila. */
  modo: "calculo" | "alegra"
  /** Nombre de la tienda de la cuenta ("Luz Atlántica"). */
  tienda: string
  /** Sitio deducido de la tienda (`resolverSitiosDeCuentas`); null = sin sitio. */
  sitioOrigen: string | null
  alerta: string | null
  configurada: boolean
}

export interface VinculoDto {
  listaId: string
  cuentaId: string
  alegraPriceListId: string
  alegraPriceListNombre: string
  updatedAt: string
  updatedPor: string
}

export interface ListaAlegraOpcion {
  id: string
  nombre: string
}

export interface EstadoFuente {
  cuentas: CuentaFuenteDto[]
  vinculos: VinculoDto[]
  /** Listas de Alegra de cada cuenta, por id de cuenta. */
  listasAlegra: Record<string, ListaAlegraOpcion[]>
  /** Nombres de las cuentas cuyas listas no se pudieron leer. */
  cuentasConAviso: string[]
}

export interface DepsFuente {
  leerListas?: (base: TenantConfig) => Promise<ListasDeAlegra>
  tenant?: (tenantId: string) => Promise<TenantConfig | null>
}

/** Clave de la cuenta en `leerListasDeAlegra`: 'principal' para la principal, el slug para el resto. */
const claveListas = (c: { slug: string; principal: boolean }) => (c.principal ? CUENTA_ALEGRA_PRINCIPAL : c.slug)

const opciones = (xs: AlegraPriceList[] | undefined): ListaAlegraOpcion[] =>
  (xs ?? []).map((l) => ({ id: String(l.alegraId), nombre: l.name.trim() || `Lista ${l.alegraId}` }))

/**
 * Principal + secundarias activas del tenant, con su fila de fuente (si existe), el nombre de su
 * tienda y el sitio DEDUCIDO de las tiendas del tenant (`leerCuentasConSitio`).
 */
export async function listarCuentasFuente(tenantId: string, tenant?: TenantConfig | null): Promise<CuentaFuenteDto[]> {
  const db = getDb()
  const [cuentas, alertas] = await Promise.all([
    leerCuentasConSitio(tenantId, db, tenant),
    db.select({ cuentaId: preciosFuenteCuenta.cuentaId, alerta: preciosFuenteCuenta.alerta }).from(preciosFuenteCuenta).where(eq(preciosFuenteCuenta.tenantId, tenantId)),
  ])
  const alerta = new Map(alertas.map((a) => [a.cuentaId, a.alerta]))
  return cuentas.map((c) => ({
    id: c.cuentaId,
    slug: c.slug,
    nombre: c.cuentaNombre,
    principal: c.principal,
    modo: c.modo,
    tienda: c.tienda,
    sitioOrigen: c.sitioOrigen,
    alerta: alerta.get(c.cuentaId) ?? null,
    configurada: c.configurada,
  }))
}

export async function listarVinculos(tenantId: string): Promise<VinculoDto[]> {
  const filas = await getDb()
    .select()
    .from(listaPrecioFuenteAlegra)
    .where(eq(listaPrecioFuenteAlegra.tenantId, tenantId))
    .orderBy(asc(listaPrecioFuenteAlegra.listaId), asc(listaPrecioFuenteAlegra.cuentaId))
  return filas.map((f) => ({
    listaId: f.listaId,
    cuentaId: f.cuentaId,
    alegraPriceListId: f.alegraPriceListId,
    alegraPriceListNombre: f.alegraPriceListNombre,
    updatedAt: f.updatedAt.toISOString(),
    updatedPor: f.updatedPor,
  }))
}

async function listasDeAlegraDelTenant(tenantId: string, deps: DepsFuente): Promise<ListasDeAlegra> {
  const base = await (deps.tenant ?? getTenantByIdFromDb)(tenantId)
  if (!base) return { porCuenta: {}, cuentasFallidas: [CUENTA_ALEGRA_PRINCIPAL] }
  return (deps.leerListas ?? ((b) => leerListasDeAlegra(b)))(base)
}

/** Estado para la pantalla: cuentas, vínculos y las listas de Alegra de cada cuenta. */
export async function leerEstadoFuente(tenantId: string, deps: DepsFuente = {}): Promise<EstadoFuente> {
  const tenant = deps.tenant ? await deps.tenant(tenantId) : undefined
  const [cuentas, vinculos, api] = await Promise.all([listarCuentasFuente(tenantId, tenant), listarVinculos(tenantId), listasDeAlegraDelTenant(tenantId, deps)])
  const listasAlegra: Record<string, ListaAlegraOpcion[]> = {}
  const cuentasConAviso: string[] = []
  for (const c of cuentas) {
    const clave = claveListas(c)
    listasAlegra[c.id] = opciones(api.porCuenta[clave])
    if (api.cuentasFallidas.includes(clave)) cuentasConAviso.push(c.nombre)
  }
  return { cuentas, vinculos, listasAlegra, cuentasConAviso: cuentasConAviso.sort() }
}

async function cuentaDelTenant(tx: Db | Tx, tenantId: string, cuentaId: string) {
  const [c] = await tx
    .select({ id: alegraCuentas.id, slug: alegraCuentas.slug, nombre: alegraCuentas.nombre, principal: alegraCuentas.principal, activa: alegraCuentas.activa })
    .from(alegraCuentas)
    .where(and(eq(alegraCuentas.tenantId, tenantId), eq(alegraCuentas.id, cuentaId)))
  if (!c || (!c.principal && !c.activa)) throw new PreciosOnlineError(404, "cuenta_no_existe", MSG_CUENTA_NO_EXISTE)
  return c
}

/** Crea la fila de la cuenta en modo `calculo` si no existe (no cambia el modo de una existente). */
async function asegurarFilaCuenta(tx: Tx, tenantId: string, cuentaId: string): Promise<void> {
  await tx.insert(preciosFuenteCuenta).values({ tenantId, cuentaId }).onConflictDoNothing()
}

async function historial(
  tx: Tx,
  tenantId: string,
  usuario: UsuarioActor,
  e: { objeto: string; listaId: string | null; antes: Record<string, unknown> | null; despues: Record<string, unknown> | null },
) {
  await tx.insert(preciosOnlineCambios).values({
    tenantId,
    tipo: "fuente_vinculo",
    objeto: e.objeto,
    listaId: e.listaId,
    antes: e.antes,
    despues: e.despues,
    usuario: usuario.email || usuario.id,
    creadoAt: sql`clock_timestamp()`,
  })
}

export interface EntradaVinculo {
  listaId: string
  cuentaId: string
  /** null = quitar el vínculo. */
  alegraPriceListId: string | null
}

/**
 * Guarda (o quita) el vínculo de una lista web con una lista de Alegra de una cuenta. La lista de
 * Alegra se valida contra las listas de ESA cuenta (nunca de otra). Al primer vínculo de la cuenta
 * crea su fila en `precios_fuente_cuenta` en modo `calculo`. Deja historial `fuente_vinculo`.
 */
export async function guardarVinculo(
  tenantId: string,
  usuario: UsuarioActor,
  entrada: EntradaVinculo,
  deps: DepsFuente = {},
): Promise<VinculoDto | null> {
  const db = getDb()
  // Validación previa fuera de la transacción: la lectura de Alegra puede tardar.
  const cuentaPrevia = await cuentaDelTenant(db, tenantId, entrada.cuentaId)
  let nombreAlegra: string | null = null
  if (entrada.alegraPriceListId !== null) {
    const api = await listasDeAlegraDelTenant(tenantId, deps)
    const clave = claveListas(cuentaPrevia)
    const listas = api.porCuenta[clave]
    if (!listas) throw new PreciosOnlineError(409, "listas_no_leidas", MSG_LISTAS_NO_LEIDAS(cuentaPrevia.nombre))
    const elegida = listas.find((l) => String(l.alegraId) === entrada.alegraPriceListId)
    if (!elegida) throw new PreciosOnlineError(422, "lista_alegra_no_existe", MSG_LISTA_ALEGRA_NO_EXISTE(cuentaPrevia.nombre))
    nombreAlegra = elegida.name.trim() || `Lista ${elegida.alegraId}`
  }

  const { vinculo } = await db.transaction(async (tx) => {
    await lockTenant(tx, tenantId)
    const cuenta = await cuentaDelTenant(tx, tenantId, entrada.cuentaId)
    // Precios desde Alegra (0112/0114): con el vínculo cambiado la sombra de TODA la cuenta queda
    // pendiente; la recalculan los tramos (`avanzarSombra`: el panel de Listas, «Traer precios de
    // Alegra ahora», la sync). Nunca dentro de esta request: con ~28 000 productos retenía el lock
    // de precios del tenant minutos (incidente del 2026-12-03). El Shop se entera cuando el
    // recálculo de una cuenta en modo `alegra` termina.
    const rematerializar = async (v: VinculoDto | null) => {
      await marcarSombraPendiente(tenantId, cuenta.id, tx)
      return { vinculo: v }
    }
    const [lista] = await tx
      .select({ id: listasPrecioOnline.id, nombre: listasPrecioOnline.nombre })
      .from(listasPrecioOnline)
      .where(and(eq(listasPrecioOnline.tenantId, tenantId), eq(listasPrecioOnline.id, entrada.listaId)))
    if (!lista) throw new PreciosOnlineError(404, "lista_no_existe", MSG_LISTA_NO_EXISTE)

    const clave = and(
      eq(listaPrecioFuenteAlegra.tenantId, tenantId),
      eq(listaPrecioFuenteAlegra.listaId, entrada.listaId),
      eq(listaPrecioFuenteAlegra.cuentaId, entrada.cuentaId),
    )
    const [previo] = await tx.select().from(listaPrecioFuenteAlegra).where(clave)
    const antes = previo ? { alegraPriceListId: previo.alegraPriceListId, alegraPriceListNombre: previo.alegraPriceListNombre } : null
    const base = { listaId: lista.id, listaNombre: lista.nombre, cuentaId: cuenta.id, cuenta: cuenta.slug, cuentaNombre: cuenta.nombre }
    const objeto = `fuente:${cuenta.id}:${lista.id}`

    if (entrada.alegraPriceListId === null) {
      if (!previo) return { vinculo: null }
      await tx.delete(listaPrecioFuenteAlegra).where(clave)
      await historial(tx, tenantId, usuario, { objeto, listaId: lista.id, antes: { ...base, ...antes }, despues: { ...base, alegraPriceListId: null } })
      return rematerializar(null)
    }

    await asegurarFilaCuenta(tx, tenantId, cuenta.id)
    const updatedPor = usuario.email || usuario.id
    const [fila] = await tx
      .insert(listaPrecioFuenteAlegra)
      .values({
        tenantId,
        listaId: lista.id,
        cuentaId: cuenta.id,
        alegraPriceListId: entrada.alegraPriceListId,
        alegraPriceListNombre: nombreAlegra as string,
        updatedPor,
      })
      .onConflictDoUpdate({
        target: [listaPrecioFuenteAlegra.tenantId, listaPrecioFuenteAlegra.listaId, listaPrecioFuenteAlegra.cuentaId],
        set: {
          alegraPriceListId: sql`excluded.alegra_price_list_id`,
          alegraPriceListNombre: sql`excluded.alegra_price_list_nombre`,
          updatedPor: sql`excluded.updated_por`,
          updatedAt: sql`now()`,
        },
      })
      .returning()
    if (!previo || previo.alegraPriceListId !== fila.alegraPriceListId || previo.alegraPriceListNombre !== fila.alegraPriceListNombre) {
      await historial(tx, tenantId, usuario, {
        objeto,
        listaId: lista.id,
        antes: antes ? { ...base, ...antes } : null,
        despues: { ...base, alegraPriceListId: fila.alegraPriceListId, alegraPriceListNombre: fila.alegraPriceListNombre },
      })
    }
    return rematerializar({
      listaId: fila.listaId,
      cuentaId: fila.cuentaId,
      alegraPriceListId: fila.alegraPriceListId,
      alegraPriceListNombre: fila.alegraPriceListNombre,
      updatedAt: fila.updatedAt.toISOString(),
      updatedPor: fila.updatedPor,
    })
  })
  return vinculo
}

/**
 * Sitio de la tienda de una cuenta (origen normalizado: https, o http sólo local). En la principal
 * vacío = el sitio principal del tenant (NULL); en una secundaria es obligatorio. Un mismo sitio no
 * puede ser de dos cuentas. Crea la fila de la cuenta en `calculo` si no existe. Deja historial.
 */
export async function guardarSitioCuenta(
  tenantId: string,
  usuario: UsuarioActor,
  entrada: { cuentaId: string; sitioOrigen: string | null },
): Promise<{ sitioOrigen: string | null }> {
  const crudo = entrada.sitioOrigen?.trim() ?? ""
  const sitio = crudo === "" ? null : origenSeguro(crudo)
  if (crudo !== "" && !sitio) throw new PreciosOnlineError(422, "sitio_invalido", MSG_SITIO_INVALIDO)
  const normalizado = sitio ? sitio.toLowerCase() : null

  return getDb().transaction(async (tx) => {
    await lockTenant(tx, tenantId)
    const cuenta = await cuentaDelTenant(tx, tenantId, entrada.cuentaId)
    if (!normalizado && !cuenta.principal) throw new PreciosOnlineError(422, "sitio_requerido", MSG_SITIO_REQUERIDO(cuenta.nombre))
    if (normalizado) {
      const [otra] = await tx
        .select({ cuentaId: preciosFuenteCuenta.cuentaId })
        .from(preciosFuenteCuenta)
        .where(and(eq(preciosFuenteCuenta.tenantId, tenantId), eq(preciosFuenteCuenta.sitioOrigen, normalizado), sql`${preciosFuenteCuenta.cuentaId} <> ${cuenta.id}::uuid`))
      if (otra) throw new PreciosOnlineError(409, "sitio_en_uso", MSG_SITIO_EN_USO)
    }
    await asegurarFilaCuenta(tx, tenantId, cuenta.id)
    const clave = and(eq(preciosFuenteCuenta.tenantId, tenantId), eq(preciosFuenteCuenta.cuentaId, cuenta.id))
    const [previo] = await tx.select({ sitioOrigen: preciosFuenteCuenta.sitioOrigen }).from(preciosFuenteCuenta).where(clave)
    if ((previo?.sitioOrigen ?? null) !== normalizado) {
      await tx.update(preciosFuenteCuenta).set({ sitioOrigen: normalizado, updatedAt: sql`now()` }).where(clave)
      await historial(tx, tenantId, usuario, {
        objeto: `fuente-sitio:${cuenta.id}`,
        listaId: null,
        antes: { cuentaId: cuenta.id, cuenta: cuenta.slug, cuentaNombre: cuenta.nombre, sitioOrigen: previo?.sitioOrigen ?? null },
        despues: { cuentaId: cuenta.id, cuenta: cuenta.slug, cuentaNombre: cuenta.nombre, sitioOrigen: normalizado },
      })
    }
    return { sitioOrigen: normalizado }
  })
}

export const MSG_TIENDA_NO_EXISTE = "La tienda indicada no existe."

export interface StockSoloPropioDto {
  cuentaId: string
  stockSoloPropio: boolean
  cambiadoAt: string | null
  cambiadoPor: string | null
}

/**
 * Interruptor de stock propio de una tienda (change `tiendas-separadas`, S1; columna 0117). Con
 * `true` el Shop de esa cuenta sólo usa las sucursales de su cuenta. Tiendas = la principal (sin
 * fila: se crea en `calculo`, que no cambia ningún precio) y las secundarias activas YA configuradas
 * (con fila); una secundaria sin fila no es tienda → 404 (no se crea su fila por esta vía). Sólo
 * toca las columnas del interruptor y su auditoría. El aviso al Shop lo hace la ruta.
 */
export async function guardarStockSoloPropio(
  tenantId: string,
  cuentaId: string,
  valor: boolean,
  por: string,
  ej: Db = getDb(),
): Promise<StockSoloPropioDto> {
  return ej.transaction(async (tx) => {
    const cuenta = await cuentaDelTenant(tx, tenantId, cuentaId)
    const set = { stockSoloPropio: valor, stockSoloPropioCambiadoAt: sql`now()`, stockSoloPropioCambiadoPor: por }
    const clave = and(eq(preciosFuenteCuenta.tenantId, tenantId), eq(preciosFuenteCuenta.cuentaId, cuenta.id))
    const [fila] = cuenta.principal
      ? await tx
          .insert(preciosFuenteCuenta)
          .values({ tenantId, cuentaId: cuenta.id, ...set })
          .onConflictDoUpdate({ target: [preciosFuenteCuenta.tenantId, preciosFuenteCuenta.cuentaId], set })
          .returning()
      : await tx.update(preciosFuenteCuenta).set(set).where(clave).returning()
    if (!fila) throw new PreciosOnlineError(404, "tienda_no_existe", MSG_TIENDA_NO_EXISTE)
    return {
      cuentaId: fila.cuentaId,
      stockSoloPropio: fila.stockSoloPropio,
      cambiadoAt: fila.stockSoloPropioCambiadoAt ? fila.stockSoloPropioCambiadoAt.toISOString() : null,
      cambiadoPor: fila.stockSoloPropioCambiadoPor ?? null,
    }
  })
}
