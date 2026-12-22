import { resolverDestinosShop } from "@/lib/shop-destino"
import { leerFilaShop } from "@/lib/shop-destino-db"

// Qué transportistas tienen credenciales en cada tienda. Las credenciales viven SÓLO en el Shop
// (variables de entorno por sucursal); el CRM pregunta y muestra lo que falta.
// Contrato: GET {shop}/api/internal/envios/proveedores (Bearer) →
//   { ok: true, proveedores: [{ id: "correo-argentino", cuentas: ["mdp"] }] }

const TIMEOUT_MS = 5000

/** `<proveedor>:<sucursal>` con credenciales en TODAS las tiendas; null = alguna no contestó. */
export async function cuentasConCredenciales(tenantId: string): Promise<string[] | null> {
  const { destinos, omitidos } = resolverDestinosShop(tenantId, await leerFilaShop(tenantId), process.env)
  if (destinos.length === 0 || omitidos.length > 0) return null
  const porTienda = await Promise.all(
    destinos.map(async (d): Promise<Set<string> | null> => {
      try {
        const res = await fetch(`${d.urlInterna}/api/internal/envios/proveedores`, {
          headers: { authorization: `Bearer ${d.secret}` },
          signal: AbortSignal.timeout(TIMEOUT_MS),
          cache: "no-store",
        })
        if (!res.ok) return null
        const cuerpo = (await res.json()) as { ok?: unknown; proveedores?: unknown }
        if (cuerpo.ok !== true || !Array.isArray(cuerpo.proveedores)) return null
        return new Set(
          (cuerpo.proveedores as { id?: unknown; cuentas?: unknown }[]).flatMap((p) =>
            typeof p?.id === "string" && Array.isArray(p.cuentas) ? p.cuentas.map((c) => `${p.id}:${c}`) : [],
          ),
        )
      } catch {
        return null
      }
    }),
  )
  if (porTienda.some((t) => t === null)) return null
  const [primera, ...resto] = porTienda as Set<string>[]
  return [...primera].filter((c) => resto.every((t) => t.has(c)))
}
