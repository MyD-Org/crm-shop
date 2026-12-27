// Lleva a Alegra los códigos asociados desde el Mostrador: los saca de los ítems que ya no los tienen
// y los pone en el que corresponde. Sólo en la cuenta SECUNDARIA de la sucursal (`configSecundaria`)
// y sólo en producción: los datos de prueba pueden tener credenciales reales.
//
// Lo guardado en el CRM ya vale sin esto. Si Alegra no contesta, la fila queda `pendiente` y se
// reintenta con la próxima asociación; cada intento relee el ítem, así que repetirlo es seguro.

import { and, asc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm"
import { getDb } from "@/db"
import { mostradorCodigos } from "@/db/schema"
import { actualizarCodigoBarras, AlegraHttpError } from "@/lib/alegra"
import { configSecundaria } from "@/lib/alegra-cuentas-repo"
import { espejarItemDeCuenta } from "@/lib/alegra-precios-cuenta-repo"
import { codigoAsociable } from "./barras"
import type { EstadoAlegra, MotivoAlegra } from "./codigos"

const RECLAMO = sql`now() - interval '60 seconds'`
const LOTE = 5

type Fila = typeof mostradorCodigos.$inferSelect
type Final = { estado: EstadoAlegra; motivo: MotivoAlegra | null }

const escribeEnAlegra = () => process.env.VERCEL_ENV === "production"

const sinTerminar = (tenantId: string, cuentaId: string) =>
  and(
    eq(mostradorCodigos.tenantId, tenantId),
    eq(mostradorCodigos.cuentaId, cuentaId),
    eq(mostradorCodigos.alegraEstado, "pendiente"),
    isNull(mostradorCodigos.reemplazadoAt),
    or(isNull(mostradorCodigos.alegraIntentoAt), lt(mostradorCodigos.alegraIntentoAt, RECLAMO)),
  )

async function aplicar(f: Fila): Promise<Final> {
  if (!escribeEnAlegra()) return { estado: "omitido", motivo: "entorno" }
  const config = await configSecundaria(f.tenantId, f.cuentaId)
  if (!config || config.alegraMock) return { estado: "omitido", motivo: "sin_cuenta" }
  const esIgual = (v: string) => codigoAsociable(v)?.codigo === f.codigo

  const cambiar = async (itemId: string, accion: "poner" | "quitar") => {
    const leidoAt = new Date()
    const r = await actualizarCodigoBarras(config, itemId, accion, f.codigo, esIgual)
    if ("item" in r) await espejarItemDeCuenta(f.tenantId, f.cuentaId, itemId, r.item, leidoAt)
    return r.kind
  }

  // Primero se saca: si el mismo código queda en dos ítems, la caja no sabe cuál es.
  const quitados = new Set<string>()
  for (const itemId of f.quitarDe) quitados.add(await cambiar(itemId, "quitar"))
  if (f.quitarDe.length > 0) await reabrirDesplazados(f)
  if (quitados.has("no_editable")) return { estado: "omitido", motivo: "no_editable" }

  if (f.itemId === null) return { estado: "ok", motivo: null }
  if (codigoAsociable(f.codigo)?.tipo === "bulto") return { estado: "omitido", motivo: "bulto" }
  const puesto = await cambiar(f.itemId, "poner")
  return puesto === "ok" ? { estado: "ok", motivo: null } : { estado: "omitido", motivo: puesto }
}

/** Un ítem que perdió este código ahora puede recibir el que antes no entraba (dos productos cruzados). */
async function reabrirDesplazados(f: Fila): Promise<void> {
  await getDb()
    .update(mostradorCodigos)
    .set({ alegraEstado: "pendiente", alegraMotivo: null, alegraIntentoAt: null })
    .where(and(
      eq(mostradorCodigos.tenantId, f.tenantId),
      eq(mostradorCodigos.cuentaId, f.cuentaId),
      inArray(mostradorCodigos.itemId, f.quitarDe),
      eq(mostradorCodigos.alegraMotivo, "otro_codigo"),
      isNull(mostradorCodigos.reemplazadoAt),
    ))
}

/** Manda a Alegra lo pendiente de la cuenta, lo más viejo primero. No lanza. */
export async function enviarCodigosPendientes(tenantId: string, cuentaId: string): Promise<void> {
  const db = getDb()
  for (let i = 0; i < LOTE; i++) {
    // El reclamo evita que dos pedidos a la vez manden el mismo.
    const [siguiente] = await db
      .select({ id: mostradorCodigos.id })
      .from(mostradorCodigos)
      .where(sinTerminar(tenantId, cuentaId))
      .orderBy(sql`${mostradorCodigos.alegraIntentoAt} asc nulls first`, asc(mostradorCodigos.creadoAt))
      .limit(1)
    if (!siguiente) return
    const [fila] = await db
      .update(mostradorCodigos)
      .set({ alegraIntentoAt: sql`now()` })
      .where(and(eq(mostradorCodigos.id, siguiente.id), sinTerminar(tenantId, cuentaId)))
      .returning()
    if (!fila) continue

    let final: Final
    try {
      final = await aplicar(fila)
    } catch (err) {
      const rechazado = err instanceof AlegraHttpError && err.status >= 400 && err.status < 500
      final = rechazado ? { estado: "error", motivo: "fallo" } : { estado: "pendiente", motivo: null }
      console.warn(JSON.stringify({ event: "mostrador_codigo_alegra_fallo", tenant: tenantId, id: fila.id, error: err instanceof Error ? err.message : String(err) }))
    }
    await db
      .update(mostradorCodigos)
      .set({ alegraEstado: final.estado, alegraMotivo: final.motivo })
      .where(eq(mostradorCodigos.id, fila.id))
  }
}
