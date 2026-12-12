/**
 * Decisión de sucursal al crear un pedido (rebanada A). Puro: recibe las reglas frescas (leídas
 * SIN caché dentro de la transacción de `crearPedido`) y devuelve lo que se congela en el pedido.
 *
 * - Sin sucursales cargadas, o ninguna activa: `null` (el pedido queda con la sucursal en NULL y
 *   NO falla: una configuración a medias no frena una venta). Con ninguna activa se avisa en el log.
 * - Retiro/envío que las reglas no admiten: `SucursalPedidoError` (la ruta responde en usted).
 */
import {
  asignarSucursal,
  resolverZona,
  type Asignacion,
  type EntradaAsignacion,
  type ReglasVenta,
  type StockFn,
} from "./sucursales";
import type { DatosSucursales } from "./sucursales-repo";
import type { ElegirTexto } from "./registro";

/**
 * Error de asignación. `sin_retiro` y `sin_envio` son de la rebanada A; con el flag
 * `disponibilidad-sucursal` suma `sin_stock` (ninguna sucursal cubre la línea), `no_servible`
 * (oculta en todas las que la despacharían) y `sin_retiro` con `ids` (líneas ocultas en el local
 * elegido). `ids` = las líneas afectadas. La ruta responde 409 con el mensaje en usted.
 */
export class SucursalPedidoError extends Error {
  constructor(
    readonly codigo: "sin_retiro" | "sin_envio" | "sin_stock" | "no_servible",
    mensaje: string,
    readonly ids: string[] = [],
  ) {
    super(mensaje);
    this.name = "SucursalPedidoError";
  }
}

export const MENSAJE_SIN_RETIRO =
  "La sucursal seleccionada no admite retiro. Seleccione otro local de retiro.";
export const MENSAJE_SIN_ENVIO =
  "El envío a domicilio no está disponible para la provincia o la ciudad indicada. Seleccione retiro en el local.";

export const MENSAJE_SIN_RETIRO_PRODUCTOS =
  "Algunos productos no se ofrecen para retiro en el local seleccionado. Seleccione otro local o el envío a domicilio.";
export const MENSAJE_SIN_STOCK =
  "No hay disponibilidad de algunos productos para la sucursal que atiende su pedido. Revise el carrito.";

export function mensajeNoServible(cantidad: number): string {
  return cantidad === 1
    ? "El producto ya no está disponible."
    : "Algunos productos ya no están disponibles. Quítelos del carrito para continuar.";
}

/**
 * El mensaje de un `SucursalPedidoError` (siempre la versión de usted: lo arma la lógica del pedido,
 * que no conoce la marca) con el trato de la marca. Lo llama la ruta que lo devuelve al comprador.
 */
export function mensajeSucursalPedido(mensaje: string, r: ElegirTexto): string {
  switch (mensaje) {
    case MENSAJE_SIN_RETIRO:
      return r(mensaje, "El local elegido no admite retiro. Elegí otro local de retiro.");
    case MENSAJE_SIN_ENVIO:
      return r(
        mensaje,
        "El envío a domicilio no está disponible para la provincia o la ciudad indicada. Elegí retiro en el local.",
      );
    case MENSAJE_SIN_RETIRO_PRODUCTOS:
      return r(
        mensaje,
        "Algunos productos no se ofrecen para retiro en el local elegido. Elegí otro local o el envío a domicilio.",
      );
    case MENSAJE_SIN_STOCK:
      return r(mensaje, "No hay disponibilidad de algunos productos para la sucursal que atiende tu pedido. Revisá el carrito.");
    case mensajeNoServible(2):
      return r(mensaje, "Algunos productos ya no están disponibles. Quitalos del carrito para continuar.");
    default:
      return mensaje;
  }
}

/**
 * Con `stock` y `entrada.lineas` (flag `disponibilidad-sucursal`) también resuelve el origen de cada
 * línea con las reglas de venta de `datos.reglas` (lo que se lee fresco dentro de la transacción).
 */
export function decidirSucursalDePedido(
  entrada: EntradaAsignacion,
  datos: DatosSucursales & { reglas?: ReglasVenta },
  stock?: StockFn,
): Asignacion | null {
  if (datos.sucursales.length === 0) return null;
  const r = asignarSucursal(conLocalDeRetiro(entrada, datos), datos, stock);
  if (!("error" in r)) return r;
  if ("ids" in r) {
    if (r.error === "sin_retiro")
      throw new SucursalPedidoError("sin_retiro", MENSAJE_SIN_RETIRO_PRODUCTOS, r.ids);
    if (r.error === "no_servible")
      throw new SucursalPedidoError("no_servible", mensajeNoServible(r.ids.length), r.ids);
    throw new SucursalPedidoError("sin_stock", MENSAJE_SIN_STOCK, r.ids);
  }
  if (r.error === "sin_sucursal_activa") {
    // Decisión de negocio: una configuración a medias (sucursales cargadas pero todas inactivas) NO
    // frena ventas. El pedido queda con la sucursal en NULL y se avisa en el log para corregirlo.
    console.error(
      "[sucursales] hay sucursales cargadas pero ninguna activa: el pedido queda sin sucursal",
    );
    return null;
  }
  if (r.error === "sin_retiro")
    throw new SucursalPedidoError("sin_retiro", MENSAJE_SIN_RETIRO);
  throw new SucursalPedidoError("sin_envio", MENSAJE_SIN_ENVIO);
}

/**
 * Local de retiro de la entrada: el elegido, si lo hay. Sin local elegido (el checkout todavía no
 * ofrece el selector): la sucursal de la zona del visitante si admite retiro; si no, la
 * predeterminada; si tampoco, la primera activa que admita retiro por `orden`. null en el envío o
 * si ningún local admite retiro. Un local elegido explícitamente NUNCA se reemplaza: si no admite
 * retiro, `asignarSucursal` lo rechaza.
 */
export function localDeRetiro(
  entrada: EntradaAsignacion,
  datos: DatosSucursales,
): string | null {
  if (entrada.entregaTipo !== "retiro") return null;
  if (entrada.sucursalRetiro) return entrada.sucursalRetiro;
  const admiten = datos.sucursales
    .filter((s) => s.activa && s.aceptaRetiro)
    .sort((a, b) => a.orden - b.orden || a.slug.localeCompare(b.slug));
  const zona = resolverZona(entrada.provincia, datos.zonas, datos.sucursales);
  const deLaZona =
    "error" in zona ? undefined : admiten.find((s) => s.slug === zona.sucursal);
  const local = deLaZona ?? admiten.find((s) => s.predeterminada) ?? admiten[0];
  return local?.slug ?? null;
}

/** Completa `sucursalRetiro` con `localDeRetiro` cuando el retiro no trae local elegido. */
function conLocalDeRetiro(
  entrada: EntradaAsignacion,
  datos: DatosSucursales,
): EntradaAsignacion {
  if (entrada.entregaTipo !== "retiro" || entrada.sucursalRetiro)
    return entrada;
  const local = localDeRetiro(entrada, datos);
  return local ? { ...entrada, sucursalRetiro: local } : entrada;
}
