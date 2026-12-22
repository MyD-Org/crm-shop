/**
 * Transportistas activos de la tienda (`public.metodos_envio`, `tipo = 'transportista'`). SOLO servidor.
 *
 * Consulta propia y tolerante: si la migración 0122 del CRM no está aplicada o la base falla, no hay
 * transportistas y el envío sigue como siempre.
 */
import { and, asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { crmMetodosEnvio, crmSucursales } from "@/db/crm";
import { shopTenantId } from "../tenant";
import { proveedorEnvio } from "./index";
import type { EntregaTransportista } from "./tipos";

export interface TransportistaTienda {
  metodoId: string;
  slug: string;
  nombre: string;
  /** Id del registro (`lib/envios/index.ts`). */
  proveedor: string;
  /** Sucursal del comercio que despacha: elige la cuenta del transportista. */
  cuenta: string;
  /** Código postal de esa sucursal. */
  cpOrigen: string;
  orden: number;
  gratisAplica: boolean;
  servicios: string[];
  entregas: EntregaTransportista[];
  recargoPct: number;
  recargoFijo: number;
  alegra: { itemId: string | null; ivaPct: number };
}

type Fila = {
  id: string;
  slug: string;
  nombre: string;
  proveedor: string | null;
  sucursalOrigen: string | null;
  cp: string | null;
  orden: number;
  gratisAplica: boolean;
  itemAlegraId: string | null;
  itemAlegraIva: string;
  config: unknown;
};

const positivo = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
const textos = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x !== "") : []);

/** Puro. Una fila sin transportista, sucursal o CP de origen, o sin servicios o entregas, no se ofrece. */
export function armarTransportistas(filas: readonly Fila[]): TransportistaTienda[] {
  return filas.flatMap((f): TransportistaTienda[] => {
    const c = typeof f.config === "object" && f.config !== null ? (f.config as Record<string, unknown>) : {};
    const servicios = textos(c.servicios);
    const entregas = textos(c.entregas).filter((e): e is EntregaTransportista => e === "domicilio" || e === "sucursal");
    if (!f.proveedor || !f.sucursalOrigen || !f.cp || servicios.length === 0 || entregas.length === 0) return [];
    return [
      {
        metodoId: f.id,
        slug: f.slug,
        nombre: f.nombre,
        proveedor: f.proveedor,
        cuenta: f.sucursalOrigen,
        cpOrigen: f.cp,
        orden: f.orden,
        gratisAplica: f.gratisAplica,
        servicios,
        entregas,
        recargoPct: positivo(c.recargoPct),
        recargoFijo: positivo(c.recargoFijo),
        alegra: { itemId: f.itemAlegraId, ivaPct: Number(f.itemAlegraIva) },
      },
    ];
  });
}

export async function leerTransportistas(db: Pick<ReturnType<typeof getDb>, "select"> = getDb()): Promise<TransportistaTienda[]> {
  try {
    const filas = await db
      .select({
        id: crmMetodosEnvio.id,
        slug: crmMetodosEnvio.slug,
        nombre: crmMetodosEnvio.nombre,
        proveedor: crmMetodosEnvio.proveedor,
        sucursalOrigen: crmMetodosEnvio.sucursalOrigen,
        cp: crmSucursales.cp,
        orden: crmMetodosEnvio.orden,
        gratisAplica: crmMetodosEnvio.gratisAplica,
        itemAlegraId: crmMetodosEnvio.itemAlegraId,
        itemAlegraIva: crmMetodosEnvio.itemAlegraIva,
        config: crmMetodosEnvio.config,
      })
      .from(crmMetodosEnvio)
      .innerJoin(
        crmSucursales,
        and(eq(crmSucursales.tenantId, crmMetodosEnvio.tenantId), eq(crmSucursales.slug, crmMetodosEnvio.sucursalOrigen), eq(crmSucursales.activa, true)),
      )
      .where(and(eq(crmMetodosEnvio.tenantId, shopTenantId()), eq(crmMetodosEnvio.tipo, "transportista"), eq(crmMetodosEnvio.activo, true)))
      .orderBy(asc(crmMetodosEnvio.orden), asc(crmMetodosEnvio.slug));
    // Sin credenciales en este despliegue no se ofrece: el checkout pediría el código postal para nada.
    return armarTransportistas(filas).filter((t) => proveedorEnvio(t.proveedor, t.cuenta)?.configurado());
  } catch (err) {
    console.error("[envios] no se pudieron leer los transportistas:", (err as Error)?.message ?? err);
    return [];
  }
}
