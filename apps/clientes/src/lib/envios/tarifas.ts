/**
 * Pide las tarifas de los transportistas para un carrito, ANTES de `planEnvio` (que es sincrónico). SOLO servidor.
 *
 * NUNCA lanza: si un transportista falla, tarda o el carrito no se puede cotizar, no hay opciones de ese
 * transportista y la compra sigue como siempre. Las tarifas se guardan en Redis 15 minutos (o hasta que venzan)
 * por transportista, cuenta, códigos postales y bulto; un error no se guarda.
 */
import { guardarEnRedis, leerDeRedis } from "../rate-limit";
import { armarBulto, dentroDeLimites } from "./bulto";
import { cp4 } from "./cp";
import { datosEnvioDeProductos } from "./datos-producto";
import { limitesProveedorEnvio, proveedorEnvio } from "./index";
import type { TransportistaTienda } from "./repo";
import { ErrorTransportista, type Bulto, type SucursalTransportista, type Tarifa } from "./tipos";

const TTL_TARIFAS_MS = 15 * 60_000;
const TTL_SUCURSALES_MS = 24 * 60 * 60_000;

/** Tarifas de un transportista para un carrito: el dato que recibe `planEnvio`. */
export interface TarifasTransportista {
  transportista: TransportistaTienda;
  bulto: Bulto;
  tarifas: Tarifa[];
  /** Sucursal del transportista elegida por el comprador y validada contra su lista. */
  sucursal: SucursalTransportista | null;
}

/** Lo que el comprador eligió, saneado. La sucursal es sólo su código: nombre, dirección y CP salen de la lista. */
export interface EleccionEnvio {
  opcionId: string | null;
  sucursal: string | null;
}

export function leerEleccionEnvio(opcion: unknown, sucursal: unknown): EleccionEnvio {
  return {
    opcionId: typeof opcion === "string" && /^[a-z0-9-]{1,60}:[A-Za-z0-9_-]{1,60}(:(domicilio|sucursal))?$/.test(opcion) ? opcion : null,
    sucursal: typeof sucursal === "string" && /^[A-Za-z0-9-]{1,20}$/.test(sucursal) ? sucursal : null,
  };
}

const avisar = (proveedor: string, cuenta: string, que: string, err: unknown) =>
  console.error(
    `[envios] ${proveedor} cuenta=${cuenta} ${que}:`,
    err instanceof ErrorTransportista ? err.motivo : ((err as Error)?.message ?? "error"),
  );

async function cotizarConCache(t: TransportistaTienda, cpDestino: string, bulto: Bulto): Promise<Tarifa[]> {
  const clave = `envios:tarifa:${t.proveedor}:${t.cuenta}:${t.cpOrigen}:${cpDestino}:${bulto.pesoG}:${bulto.altoCm}x${bulto.anchoCm}x${bulto.largoCm}`;
  const guardadas = await leerDeRedis(clave);
  if (Array.isArray(guardadas)) return guardadas as Tarifa[];
  const p = proveedorEnvio(t.proveedor, t.cuenta);
  if (!p?.configurado()) return [];
  const tarifas = await p.cotizar({ cpOrigen: t.cpOrigen, cpDestino, bulto });
  const vence = Math.min(...tarifas.map((x) => (x.validoHasta ? Date.parse(x.validoHasta) - Date.now() : TTL_TARIFAS_MS)), TTL_TARIFAS_MS);
  if (tarifas.length > 0) await guardarEnRedis(clave, tarifas, vence);
  return tarifas;
}

/** Sucursales del transportista en una provincia (caché de 24 h). Tira si no se pudieron leer. */
export async function sucursalesDe(proveedor: string, cuenta: string, provinciaClave: string): Promise<SucursalTransportista[]> {
  const clave = `envios:sucursales:${proveedor}:${cuenta}:${provinciaClave}`;
  const guardadas = await leerDeRedis(clave);
  if (Array.isArray(guardadas)) return guardadas as SucursalTransportista[];
  const p = proveedorEnvio(proveedor, cuenta);
  if (!p?.configurado() || !p.sucursales) return [];
  const lista = await p.sucursales(provinciaClave);
  if (lista.length > 0) await guardarEnRedis(clave, lista, TTL_SUCURSALES_MS);
  return lista;
}

/**
 * Los transportistas que despachan desde `sucursalOrigen`. Sin origen conocido (null) se toma uno por
 * transportista, el primero; el pedido vuelve a comprobar el origen al crearse. Puro.
 */
export function transportistasDeOrigen(todos: readonly TransportistaTienda[], sucursalOrigen: string | null): TransportistaTienda[] {
  if (sucursalOrigen) return todos.filter((t) => t.cuenta === sucursalOrigen);
  return todos.filter((t, i) => todos.findIndex((x) => x.proveedor === t.proveedor) === i);
}

async function tarifasDe(
  t: TransportistaTienda,
  a: { cp: string; provinciaClave: string | null; eleccion: EleccionEnvio },
  bulto: Bulto,
): Promise<TarifasTransportista | null> {
  try {
    const limites = limitesProveedorEnvio(t.proveedor);
    if (!limites || !dentroDeLimites(bulto, limites)) return null;
    const admite = (x: Tarifa) => t.servicios.includes(x.servicio) && t.entregas.includes(x.entrega);
    const quiereSucursal =
      Boolean(a.eleccion.sucursal) && a.eleccion.opcionId?.startsWith(`${t.proveedor}:`) && a.eleccion.opcionId.endsWith(":sucursal");
    const [tarifas, sucursal] = await Promise.all([
      cotizarConCache(t, a.cp, bulto),
      quiereSucursal && a.provinciaClave
        ? sucursalesDe(t.proveedor, t.cuenta, a.provinciaClave)
            .then((l) => l.find((s) => s.codigo === a.eleccion.sucursal) ?? null)
            // Sin la lista no se puede retirar en sucursal, pero a domicilio se sigue ofreciendo.
            .catch((err: unknown) => (avisar(t.proveedor, t.cuenta, "sucursales", err), null))
        : null,
    ]);
    // Con la sucursal elegida, el precio a sucursal es el de SU código postal (el del comprador sólo lo anticipa).
    const finales =
      sucursal?.cp && sucursal.cp !== a.cp
        ? [...tarifas.filter((x) => x.entrega === "domicilio"), ...(await cotizarConCache(t, sucursal.cp, bulto)).filter((x) => x.entrega === "sucursal")]
        : tarifas;
    const ofrecidas = finales.filter(admite);
    return ofrecidas.length > 0 ? { transportista: t, bulto, tarifas: ofrecidas, sucursal } : null;
  } catch (err) {
    avisar(t.proveedor, t.cuenta, "cotizar", err);
    return null;
  }
}

export async function pedirTarifas(a: {
  transportistas: readonly TransportistaTienda[];
  sucursalOrigen: string | null;
  /** Código postal y provincia de entrega. */
  cp: string | null | undefined;
  provinciaClave: string | null;
  lineas: readonly { id: string; qty: number }[];
  eleccion: EleccionEnvio;
}): Promise<TarifasTransportista[]> {
  const cp = cp4(a.cp);
  const elegibles = transportistasDeOrigen(a.transportistas, a.sucursalOrigen);
  if (!cp || elegibles.length === 0 || a.lineas.length === 0) return [];
  try {
    const datos = await datosEnvioDeProductos(a.lineas.map((l) => l.id));
    if (a.lineas.some((l) => !datos.has(l.id))) return [];
    const bulto = armarBulto(a.lineas.map((l) => ({ qty: l.qty, ...datos.get(l.id)! })));
    if (!bulto) return [];
    const r = await Promise.all(elegibles.map((t) => tarifasDe(t, { cp, provinciaClave: a.provinciaClave, eleccion: a.eleccion }, bulto)));
    return r.filter((x) => x !== null);
  } catch (err) {
    console.error("[envios] no se pudo armar el bulto del carrito:", (err as Error)?.message ?? err);
    return [];
  }
}
