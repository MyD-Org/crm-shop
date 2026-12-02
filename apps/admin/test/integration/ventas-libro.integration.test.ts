import { describe, it, expect, beforeEach, afterAll } from "vitest"
import { sql } from "drizzle-orm"
import { getDb } from "@/db"
import { alertasVenta } from "@/db/schema"
import {
  anular,
  claveFactura,
  clavePedido,
  ligarFacturaAPedido,
  marcarFacturadoAvisado,
  registrarVenta,
  totalHoy,
} from "@/lib/ventas-alertas/libro"

// Libro de ventas avisadas contra Postgres real (crm_test). Datos inventados.

const T = "tenant-libro"
const DIA = "2026-11-30"
const PEDIDO = "00000000-0000-4000-8000-000000000001"
const db = () => getDb()

beforeEach(async () => {
  await db().execute(sql`truncate table ${alertasVenta}`)
})

afterAll(async () => {
  await db().execute(sql`truncate table ${alertasVenta}`)
})

const factura = (id: string, total: string) => ({
  tenantId: T,
  clave: claveFactura("mdp", id),
  tipo: "factura",
  cuenta: "mdp",
  total,
  fecha: DIA,
})

describe("libro de ventas", () => {
  it("la misma clave se registra una sola vez", async () => {
    expect(await registrarVenta(db(), factura("1", "100"))).toBe(true)
    expect(await registrarVenta(db(), factura("1", "100"))).toBe(false)
  })

  it("el total del día no cuenta anuladas ni facturas de pedido, y sí el pedido", async () => {
    await registrarVenta(db(), factura("1", "100"))
    await registrarVenta(db(), factura("2", "50"))
    await registrarVenta(db(), factura("3", "70"))
    await registrarVenta(db(), { tenantId: T, clave: clavePedido(PEDIDO), tipo: "pedido", sucursal: "mar-del-plata", pedidoId: PEDIDO, total: "300", fecha: DIA })
    await anular(db(), T, claveFactura("mdp", "2"), new Date())
    await ligarFacturaAPedido(db(), T, "mdp", "3", PEDIDO)

    expect(await totalHoy(db(), T, { cuentas: ["mdp"], sucursales: ["mar-del-plata"] }, DIA)).toEqual({ cantidad: 2, total: 400 })
    expect(await totalHoy(db(), T, { cuentas: ["mdp"], sucursales: [] }, DIA)).toEqual({ cantidad: 1, total: 100 })
    expect(await totalHoy(db(), T, { cuentas: [], sucursales: [] }, DIA)).toEqual({ cantidad: 0, total: 0 })
  })

  it("anular y marcar facturado sólo valen la primera vez", async () => {
    await registrarVenta(db(), factura("1", "100"))
    expect(await anular(db(), T, claveFactura("mdp", "1"), new Date())).not.toBeNull()
    expect(await anular(db(), T, claveFactura("mdp", "1"), new Date())).toBeNull()

    await registrarVenta(db(), { tenantId: T, clave: clavePedido(PEDIDO), tipo: "pedido", sucursal: "mar-del-plata", total: "1", fecha: DIA })
    expect(await marcarFacturadoAvisado(db(), T, clavePedido(PEDIDO), new Date())).toBe(true)
    expect(await marcarFacturadoAvisado(db(), T, clavePedido(PEDIDO), new Date())).toBe(false)
  })
})
