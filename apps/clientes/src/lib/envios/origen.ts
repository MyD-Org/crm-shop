/**
 * Sucursal cuya cuenta del transportista cotiza un carrito: la MISMA que `crearPedido` le va a asignar al pedido. Si
 * difirieran, el pedido respondería `envio_cambio` cada vez. SOLO servidor.
 *
 * `origen` se conoce sólo con el flag `disponibilidad-sucursal`; con `sucursales` solo se resuelve por la zona, con
 * la misma regla que el pedido. null = la tienda no asigna sucursal: vale cualquier cuenta.
 */
import { resolverZona } from "../sucursales";
import { sucursalesCacheadas } from "../sucursales-datos";
import { sucursalesHabilitadas } from "../sucursales-flag";

export async function sucursalQueDespacha(origen: { sucursal: string | null } | null, provincia: string | null): Promise<string | null> {
  if (origen?.sucursal) return origen.sucursal;
  if (!(await sucursalesHabilitadas())) return null;
  const { zonas, sucursales } = await sucursalesCacheadas();
  const zona = resolverZona(provincia, zonas, sucursales);
  return "error" in zona ? null : zona.sucursal;
}
