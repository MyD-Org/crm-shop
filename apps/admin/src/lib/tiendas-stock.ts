import type { CuentasYAsignaciones } from "./alegra-cuentas-repo"

// Interruptor de stock propio por tienda (change `tiendas-separadas`, S1): partes puras para la UI
// de Sucursales. La clave de una tienda es la de la vista 0115/0117: 'principal' para la cuenta
// principal, el slug de la cuenta para las secundarias.

/** Lo que la pantalla de Sucursales necesita de cada tienda (sólo superadmin). */
export interface TiendaStockDto {
  cuentaId: string
  /** 'principal' o el slug de la cuenta secundaria. */
  cuenta: string
  /** Nombre visible de la tienda ("Luz Atlántica"). */
  tienda: string
  principal: boolean
  stockSoloPropio: boolean
}

export const TEXTO_STOCK_PROPIO = "Usar sólo el stock de las sucursales de esta tienda"
export const AVISO_SIN_SUCURSALES =
  "Esta tienda no tiene sucursales asignadas. Asigne una cuenta de Alegra a sus sucursales antes de activar esta opción."

/** Clave de tienda de una cuenta de Alegra (mismo criterio que las vistas del Shop). */
export const claveTienda = (c: { principal: boolean; slug: string }): string => (c.principal ? "principal" : c.slug)

/** Clave de tienda de la cuenta asignada a la sucursal, o null si no tiene cuenta. */
export function tiendaDeSucursal(slugSucursal: string, cuentas: CuentasYAsignaciones): string | null {
  const slugCuenta = cuentas.asignaciones[slugSucursal]
  const c = slugCuenta ? cuentas.cuentas.find((x) => x.slug === slugCuenta) : undefined
  return c ? claveTienda(c) : null
}

/** Sucursales propias de la tienda `cuenta`, en el orden recibido. */
export function sucursalesDeTienda<S extends { slug: string }>(cuenta: string, sucursales: readonly S[], cuentas: CuentasYAsignaciones): S[] {
  return sucursales.filter((s) => tiendaDeSucursal(s.slug, cuentas) === cuenta)
}
