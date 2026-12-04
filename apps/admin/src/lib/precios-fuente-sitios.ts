import { extrasPublicos, origenSeguro, urlPublicaShopDeTenant, type DestinoExtra, type EnvShop, type TenantShopUrls } from "./shop-destino"

// Sitio de la tienda de cada cuenta de Alegra (change `precios-desde-listas-alegra`). El CRM no lo
// pregunta: lo deduce de las tiendas que el tenant ya tiene declaradas (`tenants.shop_url` y
// `tenants.shop_destinos_extra`). Módulo PURO (sin base ni process.env salvo el default del env).
//
// Regla, en orden:
//   - Cuenta principal → sitio principal del tenant (sin sitio principal, el guardado si lo hay).
//   - Cuenta secundaria:
//     (a) el destino extra que declara `cuenta: "<slug>"`;
//     (b) si hay exactamente UN destino extra sin cuenta declarada y UNA secundaria sin destino,
//         se emparejan solos;
//     (c) `precios_fuente_cuenta.sitio_origen` guardado (respaldo; si otro ya lo tomó, no);
//     (d) sin sitio.
// Un sitio nunca queda asignado a dos cuentas.

export interface CuentaParaSitio {
  id: string
  /** `alegra_cuentas.slug`. */
  slug: string
  principal: boolean
  /** `precios_fuente_cuenta.sitio_origen` (respaldo). */
  sitioGuardado: string | null
}

export type OrigenSitio = "principal" | "declarado" | "unico" | "guardado"

export interface SitioDeCuenta {
  /** Origen del sitio (minúsculas) o null = sin sitio. */
  sitio: string | null
  /** De dónde salió (null = sin sitio). */
  origen: OrigenSitio | null
  /** El destino extra del sitio, si es uno (marca para el nombre de la tienda). */
  destino: DestinoExtra | null
}

const normalizar = (v: string | null | undefined): string | null => origenSeguro(v)?.toLowerCase() ?? null

const SIN_SITIO: SitioDeCuenta = { sitio: null, origen: null, destino: null }

/** Sitio de cada cuenta (por id). Toda cuenta de `cuentas` tiene entrada. */
export function resolverSitiosDeCuentas(
  tenant: TenantShopUrls | null,
  cuentas: readonly CuentaParaSitio[],
  env: EnvShop = process.env,
): Map<string, SitioDeCuenta> {
  const out = new Map<string, SitioDeCuenta>()
  const extras = tenant ? extrasPublicos(tenant) : []
  const usados = new Set<string>()
  const asignar = (id: string, s: SitioDeCuenta) => {
    out.set(id, s)
    if (s.sitio) usados.add(s.sitio)
  }

  // Principal: el sitio principal del tenant.
  for (const c of cuentas.filter((x) => x.principal)) {
    const delTenant = tenant ? normalizar(urlPublicaShopDeTenant(tenant, env)) : null
    const guardado = normalizar(c.sitioGuardado)
    if (delTenant && !usados.has(delTenant)) asignar(c.id, { sitio: delTenant, origen: "principal", destino: null })
    else if (guardado && !usados.has(guardado)) asignar(c.id, { sitio: guardado, origen: "guardado", destino: extras.find((e) => e.url.toLowerCase() === guardado) ?? null })
    else asignar(c.id, SIN_SITIO)
  }

  const secundarias = cuentas.filter((x) => !x.principal)
  const libre = (e: DestinoExtra) => !usados.has(e.url.toLowerCase())

  // (a) Declarado en el destino.
  for (const c of secundarias) {
    const e = extras.find((x) => x.cuenta === c.slug && libre(x))
    if (e) asignar(c.id, { sitio: e.url.toLowerCase(), origen: "declarado", destino: e })
  }

  // (b) Un solo destino sin cuenta declarada y una sola secundaria sin sitio.
  const sinDeclarar = extras.filter((x) => !x.cuenta && libre(x))
  const pendientes = secundarias.filter((c) => !out.has(c.id))
  if (sinDeclarar.length === 1 && pendientes.length === 1) {
    const e = sinDeclarar[0]
    asignar(pendientes[0].id, { sitio: e.url.toLowerCase(), origen: "unico", destino: e })
  }

  // (c) Guardado, (d) sin sitio.
  for (const c of secundarias) {
    if (out.has(c.id)) continue
    const guardado = normalizar(c.sitioGuardado)
    if (guardado && !usados.has(guardado)) {
      asignar(c.id, { sitio: guardado, origen: "guardado", destino: extras.find((e) => e.url.toLowerCase() === guardado) ?? null })
    } else {
      asignar(c.id, SIN_SITIO)
    }
  }
  return out
}
