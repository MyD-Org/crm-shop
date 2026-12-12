/**
 * Datos de las cuentas de cobro que salen del CRM (`public.sucursales`) y la cuenta prevista de cada
 * pedido. SOLO servidor.
 *
 * Las candidatas salen de los slugs de las sucursales del tenant (explícito y auditable), no de escanear
 * el entorno: el mapeo inverso `_` -> `-` de las variables sería ambiguo.
 */

import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { crmSucursales } from "@/db/crm";
import { shopTenantId } from "@/lib/tenant";
import { cuentaConfigurada } from "./credenciales";
import { cuentaDeCobro, elegirCuenta, ordenarCandidatas, slugAVariable, type Candidata, type CuentaElegida } from "./cuenta-cobro";
import { cuentasRechazadasDelPedido } from "@/lib/pedidos";
import { cuentaDeLaTienda, leerAlcanceTienda } from "@/lib/sucursales-repo";
import { recortarATienda } from "@/lib/sucursales";
import { proveedorPago } from "./index";
import type { ProveedorPago } from "./tipos";

export interface DatosCuentas {
  /** Slug de la sucursal predeterminada del tenant (cuenta de los pedidos sin sucursal), o null. */
  predeterminada: string | null;
  /** Slugs de todas las sucursales del tenant, en orden estable (predeterminada primero, luego slug). */
  slugs: string[];
}

/** Lo mínimo que hace falta de una conexión de drizzle. */
type Ejecutor = Pick<ReturnType<typeof getDb>, "select">;

/** Lectura SIN memo. La usa también el footer (`'use cache'`), que ya cachea por su cuenta. */
export async function leerDatosCuentas(db: Ejecutor = getDb()): Promise<DatosCuentas> {
  const todas = await db
    .select({
      slug: crmSucursales.slug,
      activa: crmSucursales.activa,
      predeterminada: crmSucursales.predeterminada,
      orden: crmSucursales.orden,
    })
    .from(crmSucursales)
    .where(eq(crmSucursales.tenantId, shopTenantId()));
  const filas = await recortarCuentasATienda(todas, db);
  // Una predeterminada activa antes que una inactiva (el CRM mantiene una sola, pero no se confía).
  const pred =
    filas.find((f) => f.predeterminada && f.activa)?.slug ?? filas.find((f) => f.predeterminada)?.slug ?? null;
  const slugs = [...new Set(filas.map((f) => f.slug))].sort((a, b) =>
    a === pred ? -1 : b === pred ? 1 : a.localeCompare(b),
  );

  // Dos slugs con el mismo sufijo de variables cobrarían con la misma cuenta: sólo se avisa.
  const vistos = new Map<string, string>();
  for (const s of slugs) {
    const v = slugAVariable(s);
    const otro = vistos.get(v);
    if (otro) console.error(`[pagos] las sucursales ${otro} y ${s} comparten el sufijo de variables _${v}`);
    else vistos.set(v, s);
  }
  return { predeterminada: pred, slugs };
}

/**
 * Recorte de las cuentas a la tienda (change `tiendas-separadas`, S1), con la MISMA regla que
 * `leerSucursalesYZonas` (`recortarATienda`): con `stock_solo_propio` encendido sólo quedan las
 * sucursales de la cuenta de la tienda y la predeterminada pasa a ser la propia (la del tenant si es
 * propia y activa; si no, la primera propia activa por orden). Así un pedido sin sucursal no se cobra
 * por la cuenta de la otra tienda. Apagado, sin la vista o con error: las filas tal cual.
 */
async function recortarCuentasATienda<F extends { slug: string; activa: boolean; predeterminada: boolean; orden: number }>(
  filas: F[],
  db: Ejecutor,
): Promise<F[]> {
  const cuenta = cuentaDeLaTienda();
  if (!cuenta) return filas;
  const alcance = await leerAlcanceTienda(cuenta, db);
  if (!alcance?.activo || alcance.propias.length === 0) return filas;
  const propias = new Set(alcance.propias);
  const { sucursales } = recortarATienda(
    {
      sucursales: filas.map((f) => ({ ...f, aceptaRetiro: true, aceptaEnvio: true, envioCiudades: [] as string[] })),
      zonas: [],
    },
    alcance,
  );
  // `recortarATienda` conserva el orden y la cantidad: el índice empareja cada fila con su recorte.
  return filas
    .map((f, i) => ({ ...f, activa: sucursales[i].activa, predeterminada: sucursales[i].predeterminada }))
    .filter((f) => propias.has(f.slug));
}

/**
 * Memo en memoria por instancia: el cobro no puede usar un mapeo de días (`'use cache'`), pero el dato
 * casi no cambia. Un cambio de predeterminada tarda hasta esto en verse en cada instancia.
 */
export const MEMO_CUENTAS_MS = 60_000;
let memo: { vence: number; datos: Promise<DatosCuentas> } | null = null;

export function datosCuentas(ahora = Date.now()): Promise<DatosCuentas> {
  if (memo && memo.vence > ahora) return memo.datos;
  const datos = leerDatosCuentas();
  const entrada = { vence: ahora + MEMO_CUENTAS_MS, datos };
  memo = entrada;
  // Una lectura fallida no queda memorizada: la próxima llamada vuelve a intentar.
  datos.catch(() => {
    if (memo === entrada) memo = null;
  });
  return datos;
}

/** Para tests. */
export function limpiarMemoCuentas(): void {
  memo = null;
}

/** Lo que hace falta del pedido para saber su cuenta (los dos campos son inmutables tras crearlo). */
export interface PedidoConCuenta {
  /** `orders.sucursal`: la que despacha, o el local del retiro. */
  sucursal?: string | null;
  /** `orders.sucursal_regla.facturaSucursal`: la que factura si la zona lo fuerza. */
  facturaSucursal?: string | null;
}

/** Cuenta prevista del pedido: `facturaSucursal ?? sucursal ?? predeterminada` (null = ninguna). */
export async function cuentaPrevistaDelPedido(p: PedidoConCuenta): Promise<string | null> {
  const sucursal = p.sucursal ?? null;
  const facturaSucursal = p.facturaSucursal ?? null;
  // Sin leer la base cuando el pedido ya define la cuenta.
  if (facturaSucursal || sucursal) return cuentaDeCobro({ sucursal, facturaSucursal }, null);
  return cuentaDeCobro({ sucursal, facturaSucursal }, (await datosCuentas()).predeterminada);
}

/** Pedido con su id: sin id no se puede leer la evidencia de credenciales rechazadas (se toma ninguna). */
export type PedidoParaCuenta = PedidoConCuenta & { id?: string };

/**
 * Candidatas a cobrar el pedido, en orden (la prevista primero, después la predeterminada y el resto por
 * slug), con si están configuradas y si el procesador ya rechazó sus credenciales en ESTE pedido. Si las
 * sucursales no se pueden leer, queda sólo la prevista que el pedido define por sí mismo.
 */
export async function candidatasDelPedido(
  procesadorId: string,
  pedido: PedidoParaCuenta,
): Promise<{ prevista: string | null; candidatas: Candidata[] }> {
  let datos: DatosCuentas;
  try {
    datos = await datosCuentas();
  } catch (err) {
    console.error("[pagos] no se pudieron leer las sucursales; sólo se considera la cuenta del pedido:", err);
    datos = { predeterminada: null, slugs: [] };
  }
  const prevista = cuentaDeCobro(
    { sucursal: pedido.sucursal ?? null, facturaSucursal: pedido.facturaSucursal ?? null },
    datos.predeterminada,
  );
  const rechazadas = new Set(pedido.id ? await cuentasRechazadasDelPedido(pedido.id, procesadorId) : []);
  const orden = ordenarCandidatas(prevista ? [...datos.slugs, prevista] : datos.slugs, {
    prevista,
    predeterminada: datos.predeterminada,
  });
  return {
    prevista,
    candidatas: orden.map((cuenta) => ({
      cuenta,
      configurada: cuentaConfigurada(procesadorId, cuenta),
      rechazada: rechazadas.has(cuenta),
    })),
  };
}

/**
 * Cuenta con la que se cobra el pedido (`elegirCuenta`): la prevista si está configurada y el procesador
 * no rechazó sus credenciales en este pedido; si no, la primera otra cuenta usable del MISMO procesador
 * (fallback). `declarada` es la que dice el navegador que usó para tokenizar: se valida contra esta
 * política, nunca la elige él.
 */
export async function cuentaParaCobrar(
  procesadorId: string,
  pedido: PedidoParaCuenta,
  declarada?: string | null,
): Promise<CuentaElegida> {
  const { prevista, candidatas } = await candidatasDelPedido(procesadorId, pedido);
  return elegirCuenta({ prevista, candidatas, declarada });
}

/**
 * Proveedor ligado a la cuenta de un intento ya abierto: la congelada en el intento; si es anterior a la
 * migración 0035 (sin cuenta), la derivada del pedido (inmutable en sucursal y regla), que es la misma con
 * la que se reservó. Nunca otra: un intento se consulta y se cancela con la cuenta que lo cobró.
 */
export async function proveedorDeIntento(
  intento: { proveedor: string; cuenta?: string | null } & PedidoConCuenta,
): Promise<ProveedorPago | null> {
  const cuenta = intento.cuenta || (await cuentaPrevistaDelPedido(intento));
  return cuenta ? proveedorPago(intento.proveedor, cuenta) : null;
}
