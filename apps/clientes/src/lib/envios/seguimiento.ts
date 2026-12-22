/** Consulta periódica del seguimiento (cron `envios-seguimiento`) y su lectura para Mi cuenta. SOLO servidor. */
import { and, eq, gt, isNotNull, isNull, lt, notInArray, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { envios, orders } from "@/db/schema";
import { shopTenantId } from "../tenant";
import { proveedorEnvio, urlSeguimiento } from "./index";
import type { TransportePedidoVista } from "./vista-pedido";

const CADA_MS = 5 * 60 * 60_000;
const HASTA_MS = 60 * 24 * 60 * 60_000;
const TANDA = 60;
const EN_PARALELO = 5;

/**
 * Consulta los envíos con número de pedidos todavía en curso, los que hace más que no se miran primero. Los eventos
 * se guardan tal cual: el estado del pedido lo cambia el operador. Una falla no frena a los demás ni borra nada.
 */
export async function consultarSeguimientos(ahora = new Date()): Promise<{ revisados: number; errores: number }> {
  const db = getDb();
  const filas = await db
    .select({ id: envios.id, proveedor: envios.proveedor, cuenta: envios.cuenta, tracking: envios.tracking })
    .from(envios)
    .innerJoin(orders, eq(orders.id, envios.orderId))
    .where(
      and(
        eq(envios.tenantId, shopTenantId()),
        eq(envios.estado, "cargado"),
        isNotNull(envios.tracking),
        gt(envios.cargadoEn, new Date(ahora.getTime() - HASTA_MS)),
        or(isNull(envios.consultadoEn), lt(envios.consultadoEn, new Date(ahora.getTime() - CADA_MS))),
        notInArray(orders.estado, ["entregado", "cancelado"]),
      ),
    )
    .orderBy(sql`${envios.consultadoEn} asc nulls first`)
    .limit(TANDA);

  let errores = 0;
  const consultar = async (f: (typeof filas)[number]) => {
    let eventos;
    try {
      const p = proveedorEnvio(f.proveedor, f.cuenta);
      if (p?.seguimiento && p.configurado()) eventos = await p.seguimiento(f.tracking!);
      else {
        errores++;
        console.error(`[envios] seguimiento ${f.proveedor} cuenta=${f.cuenta}: sin credenciales en este despliegue`);
      }
    } catch (err) {
      errores++;
      console.error(`[envios] seguimiento ${f.proveedor} envio=${f.id}:`, (err as Error)?.message ?? err);
    }
    // El número pudo corregirse mientras se consultaba: los eventos son de ESTE número.
    await db
      .update(envios)
      .set({ consultadoEn: ahora, ...(eventos && eventos.length > 0 ? { eventos } : {}) })
      .where(and(eq(envios.id, f.id), eq(envios.tracking, f.tracking!)));
  };
  for (let i = 0; i < filas.length; i += EN_PARALELO) await Promise.all(filas.slice(i, i + EN_PARALELO).map(consultar));
  return { revisados: filas.length, errores };
}

/** Número, enlace y eventos del envío de un pedido; null = sin número todavía, o no se pudo leer. */
export async function seguimientoDePedido(pedidoId: string): Promise<TransportePedidoVista["seguimiento"] | null> {
  try {
    const [f] = await getDb()
      .select({ proveedor: envios.proveedor, tracking: envios.tracking, eventos: envios.eventos })
      .from(envios)
      .where(and(eq(envios.orderId, pedidoId), eq(envios.tenantId, shopTenantId()), eq(envios.estado, "cargado")))
      .limit(1);
    return f?.tracking ? { numero: f.tracking, url: urlSeguimiento(f.proveedor), eventos: f.eventos } : null;
  } catch (err) {
    console.error("[envios] no se pudo leer el seguimiento:", (err as Error)?.message ?? err);
    return null;
  }
}
