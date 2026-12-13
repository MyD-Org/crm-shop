import { describe, it, expect, beforeEach, afterAll } from "vitest"
import { and, eq } from "drizzle-orm"
import { getDb } from "@/db"
import { shopOrders } from "@/db/shop-schema"
import { cambiarEstado } from "@/lib/pedidos-repo"
import { seedOperator, seedShopOrder, seedTenant, truncateAll } from "./helpers"

// Change `pedidos-abandonados` (R1): el Shop marca `pago_revision = 'sin_stock'` cuando se aprueba el pago de un
// pedido que ya no reservaba y el stock no alcanza. Confirmar el pedido es la decisión del operador de que hay
// stock: limpia esa marca (y sólo esa). Datos inventados.

const TENANT = "tenant-a"
const actor = { id: "00000000-0000-4000-8000-000000000001", name: "Ope Rador" }
const AHORA = new Date("2026-12-13T15:00:00Z")

async function revisionDe(id: string) {
  const [f] = await getDb()
    .select({ r: shopOrders.pagoRevision, iniciado: shopOrders.pagoIniciadoEn, auto: shopOrders.cancelacionAutomatica })
    .from(shopOrders)
    .where(and(eq(shopOrders.id, id), eq(shopOrders.tenantId, TENANT)))
  return f
}

describe("CRM: pago tardío sin stock (sin_stock)", () => {
  beforeEach(async () => {
    await truncateAll()
    await seedTenant(TENANT)
    await seedOperator(TENANT, { role: "admin", name: "Ope Rador", email: "ope@cliente.example" })
  })
  afterAll(async () => {
    await truncateAll()
  })

  const pagadoSinStock = (over: Record<string, unknown> = {}) =>
    seedShopOrder(TENANT, { pagoMetodo: "mercadopago", pagoEstado: "pagado", pagoRevision: "sin_stock", ...over })

  it("las columnas nuevas de la 0052 existen con sus defaults", async () => {
    const p = await seedShopOrder(TENANT)
    expect(await revisionDe(p.id)).toEqual({ r: null, iniciado: null, auto: false })
  })

  it("pendiente → confirmado limpia 'sin_stock'", async () => {
    const p = await pagadoSinStock()
    const res = await cambiarEstado(TENANT, p.id, { nuevo: "confirmado", esperado: "pendiente", motivo: null, actor, now: AHORA })
    expect(res.kind).toBe("ok")
    if (res.kind === "ok") expect(res.pedido.pagoRevision).toBeNull()
    expect((await revisionDe(p.id)).r).toBeNull()
  })

  it("confirmar NO limpia otra marca de revisión", async () => {
    const p = await pagadoSinStock({ pagoRevision: "cobro_duplicado" })
    await cambiarEstado(TENANT, p.id, { nuevo: "confirmado", esperado: "pendiente", motivo: null, actor, now: AHORA })
    expect((await revisionDe(p.id)).r).toBe("cobro_duplicado")
  })

  it("otro cambio de estado (cancelar con devolución) no toca 'sin_stock'", async () => {
    const p = await pagadoSinStock()
    const res = await cambiarEstado(TENANT, p.id, {
      nuevo: "cancelado",
      esperado: "pendiente",
      motivo: "Sin stock para cumplirlo",
      actor,
      now: AHORA,
      forzar: true,
    })
    expect(res.kind).toBe("ok")
    expect((await revisionDe(p.id)).r).toBe("sin_stock")
  })

  it("el CHECK de la base acepta 'sin_stock' y rechaza un valor desconocido", async () => {
    await expect(pagadoSinStock()).resolves.toBeDefined()
    await expect(pagadoSinStock({ pagoRevision: "inventado" })).rejects.toThrow()
  })
})
