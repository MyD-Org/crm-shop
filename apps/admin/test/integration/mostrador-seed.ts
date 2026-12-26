import { eq, sql } from "drizzle-orm"
import { getDb } from "@/db"
import {
  catalogAlegraPreciosCuenta,
  catalogAtributos,
  catalogOverlay,
  catalogProducts,
  catalogStockSucursal,
  mostradorConfig,
} from "@/db/schema"
import { crearSucursal } from "@/lib/sucursales-repo"
import { seedTenant } from "./helpers"

// Siembra común de los tests de lectura del Mostrador. Todo inventado.

const db = () => getDb()

/** Tenant con cuenta principal, cuenta "dos" y la sucursal "norte" con el Mostrador activo. */
export async function sembrarMostrador(tenant: string, sucursal = "norte"): Promise<string> {
  await seedTenant(tenant)
  await db().execute(sql`INSERT INTO alegra_cuentas (tenant_id, slug, nombre, principal) VALUES (${tenant}, 'principal', 'Cuenta uno', true)`)
  await db().execute(sql`INSERT INTO alegra_cuentas (tenant_id, slug, nombre, alegra_email, alegra_token) VALUES (${tenant}, 'dos', 'Cuenta dos', 'dos@cliente.example', ${`tok-${tenant}`})`)
  const [cuenta] = (await db().execute(sql`SELECT id FROM alegra_cuentas WHERE tenant_id = ${tenant} AND slug = 'dos'`)) as unknown as { id: string }[]
  await activarSucursal(tenant, sucursal, cuenta.id)
  return cuenta.id
}

export async function activarSucursal(tenant: string, sucursal: string, cuentaId: string) {
  await crearSucursal(tenant, { slug: sucursal, nombre: sucursal })
  await db().execute(sql`UPDATE sucursales SET cuenta_alegra_id = ${cuentaId}::uuid WHERE tenant_id = ${tenant} AND slug = ${sucursal}`)
  await db().insert(mostradorConfig).values({
    tenantId: tenant,
    sucursal,
    cuentaId,
    activo: true,
    listas: {
      lista: { id: "1", nombre: "General" },
      transferencia_debito: { id: "2", nombre: "Dos" },
      efectivo: { id: "3", nombre: "Tres" },
      mayorista: { id: "4", nombre: "Cuatro" },
    },
  })
}

export interface Producto {
  id: string
  name: string
  code?: string | null
  brand?: string
  description?: string
  /** null: sin fila de stock en la sucursal. */
  stock?: number | null
  /** Id del ítem en la cuenta "dos". */
  item?: string
  /** true: el producto vive sólo en la cuenta "dos". */
  propio?: boolean
  estado?: "active" | "inactive"
  precios?: [string, number][]
  iva?: number | null
  unidad?: string
  barras?: string
  tipo?: string
  reemplazadoPor?: string
  grupo?: string
  atributos?: [string, number | string][]
}

export const LEIDO = new Date("2030-01-02T10:00:00.000Z")

export async function sembrarProducto(tenant: string, cuentaId: string, p: Producto, sucursal = "norte") {
  const item = p.item ?? `i-${p.id}`
  await db().insert(catalogProducts).values({
    tenantId: tenant,
    alegraId: p.id,
    code: p.code ?? null,
    name: p.name,
    description: p.description,
    brand: p.brand,
    tipo: p.tipo ?? "simple",
    cuentaId: p.propio ? cuentaId : null,
    alegraIdCuenta: p.propio ? item : null,
    reemplazadoPorAlegraId: p.reemplazadoPor,
    grupoId: p.grupo,
    // Datos internos que la API del Mostrador nunca debe devolver.
    costo: "987.6543",
    costoAplicado: "876.5432",
    raw: { inventory: { unitCost: 765.4321 }, proveedor: "Proveedor Secreto" },
  })
  await db().insert(catalogAlegraPreciosCuenta).values({
    tenantId: tenant,
    cuentaId,
    itemId: item,
    estado: p.estado ?? "active",
    precios: (p.precios ?? [["1", 100]]).map(([idPriceList, price]) => ({ idPriceList, price })),
    ivaPorcentaje: p.iva === null ? null : String(p.iva ?? 21),
    unidad: p.unidad ?? "unit",
    codigoBarras: p.barras,
    leidoAt: LEIDO,
  })
  if (p.stock !== null) {
    await db().insert(catalogStockSucursal).values({
      tenantId: tenant,
      sucursal,
      alegraId: p.id,
      itemIdCuenta: item,
      stock: String(p.stock ?? 5),
      origen: "sync",
      leidoAt: LEIDO,
    })
  }
  if (p.atributos) {
    await db().insert(catalogAtributos).values(
      p.atributos.map(([clave, v]) => ({
        tenantId: tenant,
        alegraId: p.id,
        clave,
        valorNum: typeof v === "number" ? String(v) : null,
        valorTexto: typeof v === "string" ? v : null,
        fuente: "manual",
      })),
    )
  }
}

export async function sembrarOverlay(tenant: string, alegraId: string, datos: Partial<typeof catalogOverlay.$inferInsert>) {
  await db().insert(catalogOverlay).values({ tenantId: tenant, alegraId, ...datos })
}

export async function quitarConfig(tenant: string) {
  await db().delete(mostradorConfig).where(eq(mostradorConfig.tenantId, tenant))
}
