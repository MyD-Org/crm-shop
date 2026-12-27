// Clientes del Mostrador y Alegra. Sólo la cuenta SECUNDARIA de la sucursal (`configSecundaria`), y
// crear, sólo en producción: los datos de prueba pueden tener credenciales reales.
//
// Lo guardado en el CRM ya vale sin esto: si Alegra no contesta la venta sigue, la fila queda
// `pendiente` y se reintenta con la próxima búsqueda o alta. `/contacts` admite unas 5
// consultas por minuto por cuenta: por eso buscar en vivo es a pedido y no por cada tecla.

import { and, asc, eq, isNull, lt, or, sql } from "drizzle-orm"
import { getDb } from "@/db"
import { mostradorClientes } from "@/db/schema"
import {
  AlegraHttpError,
  createContactRaw,
  findContactRawByIdentifier,
  getContactRaw,
  mapRawContactRow,
  normalizePhone,
  searchContactsRaw,
} from "@/lib/alegra"
import { upsertContactos } from "@/lib/alegra-contacts-repo"
import { configSecundaria } from "@/lib/alegra-cuentas-repo"
import { normalizarTexto } from "./busqueda"
import { leerDocumento, terminosCliente } from "./clientes"
import { slugDeCuentaId } from "./clientes-repo"
import type { ConfigActiva } from "./config-repo"

const RECLAMO = sql`now() - interval '60 seconds'`
const LOTE = 3

type Fila = typeof mostradorClientes.$inferSelect
type Crudo = Record<string, unknown>

const sinTerminar = (tenantId: string, cuentaId: string) =>
  and(
    eq(mostradorClientes.tenantId, tenantId),
    eq(mostradorClientes.cuentaId, cuentaId),
    eq(mostradorClientes.alegraEstado, "pendiente"),
    or(isNull(mostradorClientes.alegraIntentoAt), lt(mostradorClientes.alegraIntentoAt, RECLAMO)),
  )

/** El mismo cliente, si un intento anterior llegó a crearlo y se cortó antes de saberlo. */
async function yaCreado(config: Parameters<typeof searchContactsRaw>[0], f: Fila): Promise<Crudo | undefined> {
  const telefono = normalizePhone(f.telefono)
  return (await searchContactsRaw(config, f.nombre)).find((raw) => {
    const c = mapRawContactRow(raw)
    return normalizarTexto(c.name) === normalizarTexto(f.nombre) && (telefono ? c.phonesNorm.includes(telefono) : c.phonesNorm.length === 0)
  })
}

async function aplicar(f: Fila, esReintento: boolean): Promise<"ok" | "omitido"> {
  if (process.env.VERCEL_ENV !== "production") return "omitido"
  const [config, cuenta] = await Promise.all([configSecundaria(f.tenantId, f.cuentaId), slugDeCuentaId(f.tenantId, f.cuentaId)])
  if (!config || !cuenta) return "omitido"

  let raw: Crudo | null | undefined
  if (f.alegraId) raw = await getContactRaw(config, f.alegraId)
  else {
    raw = f.documento ? await findContactRawByIdentifier(config, f.documento) : esReintento ? await yaCreado(config, f) : undefined
    raw ??= await createContactRaw(config, {
      name: f.nombre,
      type: "client",
      ivaCondition: f.iva,
      ...(f.documento && { identification: f.documento, identificationType: f.documento.length === 11 ? "CUIT" : "DNI" }),
      ...(f.telefono && { phone: f.telefono }),
    })
    // Antes que nada el id: si lo que sigue falla, el reintento no crea otro.
    await getDb().update(mostradorClientes).set({ alegraId: String(raw.id) }).where(eq(mostradorClientes.id, f.id))
  }
  if (raw) await upsertContactos(f.tenantId, [mapRawContactRow(raw)], "write_through", { cuenta })
  return "ok"
}

/** Crea en Alegra lo pendiente de la cuenta, lo más viejo primero. No lanza. */
export async function enviarClientesPendientes(tenantId: string, cuentaId: string): Promise<void> {
  const db = getDb()
  for (let i = 0; i < LOTE; i++) {
    const [siguiente] = await db
      .select({ id: mostradorClientes.id, intentoAt: mostradorClientes.alegraIntentoAt })
      .from(mostradorClientes)
      .where(sinTerminar(tenantId, cuentaId))
      .orderBy(sql`${mostradorClientes.alegraIntentoAt} asc nulls first`, asc(mostradorClientes.creadoAt))
      .limit(1)
    if (!siguiente) return
    // El reclamo evita que dos pedidos a la vez creen el mismo.
    const [fila] = await db
      .update(mostradorClientes)
      .set({ alegraIntentoAt: sql`now()` })
      .where(and(eq(mostradorClientes.id, siguiente.id), sinTerminar(tenantId, cuentaId)))
      .returning()
    if (!fila) continue

    let estado: Fila["alegraEstado"]
    try {
      estado = await aplicar(fila, siguiente.intentoAt !== null)
    } catch (err) {
      const status = err instanceof AlegraHttpError ? err.status : null
      // Un rechazo de los datos no cambia por reintentar; la clave o un corte, sí.
      estado = status !== null && status >= 400 && status < 500 && status !== 401 && status !== 403 ? "error" : "pendiente"
      // Sin el mensaje: puede traer datos del cliente.
      const codigo = err instanceof Error ? /"code"\s*:\s*"?(\d+)/.exec(err.message)?.[1] : undefined
      console.warn(JSON.stringify({ event: "mostrador_cliente_alegra_fallo", tenant: tenantId, id: fila.id, status, codigo, tipo: err instanceof Error ? err.name : "error" }))
    }
    await db.update(mostradorClientes).set({ alegraEstado: estado }).where(eq(mostradorClientes.id, fila.id))
    if (estado === "pendiente") return
  }
}

/**
 * Trae al espejo los clientes de Alegra que coinciden: para el que se cargó allí hoy. false si Alegra
 * no contestó. Alegra no busca por teléfono.
 */
export async function traerDeAlegra(tenantId: string, cfg: ConfigActiva, q: string): Promise<boolean> {
  if (terminosCliente(q).length === 0) return true
  try {
    const [config, cuenta] = await Promise.all([configSecundaria(tenantId, cfg.cuentaId), slugDeCuentaId(tenantId, cfg.cuentaId)])
    if (!config || !cuenta) return false
    const doc = leerDocumento(q)
    const raw = doc.ok && doc.numero
      ? await findContactRawByIdentifier(config, doc.numero)
      : await searchContactsRaw(config, q.trim(), 30)
    const encontrados = Array.isArray(raw) ? raw : raw ? [raw] : []
    if (encontrados.length > 0) await upsertContactos(tenantId, encontrados.map(mapRawContactRow), "fallback", { cuenta })
    return true
  } catch (err) {
    console.warn(JSON.stringify({ event: "mostrador_cliente_busqueda_fallo", tenant: tenantId, tipo: err instanceof Error ? err.name : "error" }))
    return false
  }
}
