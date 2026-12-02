import { describe, it, expect, beforeEach, afterAll, vi } from "vitest"
import { sql } from "drizzle-orm"
import { getDb } from "@/db"
import { alegraCuentas, alertasFacturaCola, alertasVenta, pedidoFacturaCuenta, telegramBots, telegramDestinos } from "@/db/schema"
import type { AlegraFacturaResumen } from "@/lib/alegra"
import { crearSucursal } from "@/lib/sucursales-repo"
import type { TenantConfig } from "@/lib/tenants"
import { vincularGrupo } from "@/lib/telegram/repo"
import {
  entregarPendientes,
  evaluarFacturasPendientes,
  prepararAlertas,
  revisarPedidosRecientes,
  sincronizarPedido,
  type Deps,
} from "@/lib/ventas-alertas/servicio"
import { totalHoy } from "@/lib/ventas-alertas/libro"
import { RESERVA_EMISION_SENTINEL } from "@/lib/pedidos-repo"
import { hoyBA } from "@/lib/ventas-alertas/mensajes"
import { seedShopOrder, seedTenant, truncateAll } from "./helpers"

// Alertas de venta de punta a punta contra Postgres real (crm_test). Alegra y Telegram se
// reemplazan por funciones falsas: nada sale a la red. Datos inventados.

const T = "tenant-ventas"
const config = { id: T, alegraMock: false, alegraEmail: "api@plataforma.example", alegraToken: "token-de-prueba" } as unknown as TenantConfig
const db = () => getDb()

let enviados: string[] = []
let facturas: Record<string, AlegraFacturaResumen | null> = {}
let mdpId = ""

const deps: Deps = {
  esperar: async () => {},
  leerFactura: async (_cfg, id) => {
    if (facturas[id] === undefined) throw new Error("alegra caída")
    return facturas[id]
  },
  enviar: async (_t, _c, texto) => {
    enviados.push(texto)
    return { ok: true }
  },
}

const factura = (id: string, o: Partial<AlegraFacturaResumen> = {}): AlegraFacturaResumen => ({
  alegraId: id,
  numero: `0003-${id}`,
  fecha: hoyBA(new Date()),
  total: 45000,
  estado: "open",
  clienteAlegraId: null,
  clienteNombre: "Cliente Inventado",
  ...o,
})

const lejos = () => Date.now() + 30_000
const aviso = (id: string) => JSON.stringify({ invoice: { id, status: "open", items: [{ id: "1" }] } })

async function avisoDeFactura(cuenta: string, evento: string, id: string) {
  expect(await prepararAlertas(T, cuenta, evento, JSON.parse(aviso(id)))).toBe(true)
  await evaluarFacturasPendientes(config, { deadline: lejos() }, deps)
  await entregarPendientes(T, { deadline: lejos() }, deps)
}

async function cambioDePedido(id: string) {
  await sincronizarPedido(T, id, deps)
  await entregarPendientes(T, { deadline: lejos() }, deps)
}

beforeEach(async () => {
  await truncateAll()
  await db().execute(sql`truncate table ${alertasVenta}, ${alertasFacturaCola}`)
  enviados = []
  facturas = {}
  await seedTenant(T)
  await db().insert(alegraCuentas).values({ tenantId: T, slug: "igz", nombre: "Iguazú", principal: true })
  const [mdp] = await db().insert(alegraCuentas).values({ tenantId: T, slug: "mdp", nombre: "Mar del Plata", alegraEmail: "mdp@plataforma.example", alegraToken: "otro-token" }).returning()
  mdpId = mdp.id
  await crearSucursal(T, { slug: "mdp", nombre: "Mar del Plata" })
  await crearSucursal(T, { slug: "igz", nombre: "Iguazú" })
  const [bot] = await db()
    .insert(telegramBots)
    .values({ tenantId: T, nombre: "Ventas", username: "ventas_bot", token: "token-de-prueba", secretoWebhook: "s".repeat(32) })
    .returning()
  const { destinoId } = await vincularGrupo(bot.id, -1001, "Socios")
  await db().update(telegramDestinos).set({ cuentas: ["mdp"], sucursales: ["mdp"] }).where(sql`id = ${destinoId}`)
})

afterAll(async () => {
  await truncateAll()
  await db().execute(sql`truncate table ${alertasVenta}, ${alertasFacturaCola}`)
})

describe("ventas de mostrador (facturas de Alegra)", () => {
  it("una factura nueva de MdP se avisa una sola vez", async () => {
    facturas["500"] = factura("500")
    await avisoDeFactura("mdp", "new-invoice", "500")
    expect(enviados).toHaveLength(1)
    expect(enviados[0]).toContain("Mostrador · Mar del Plata")
    expect(enviados[0]).toContain("Hoy: 1 venta · $45.000")
    expect(await db().select().from(alertasFacturaCola)).toEqual([])

    await avisoDeFactura("mdp", "edit-invoice", "500")
    expect(enviados).toHaveLength(1)
  })

  it("las facturas de otra cuenta no se encolan", async () => {
    facturas["501"] = factura("501")
    await prepararAlertas(T, "igz", "new-invoice", JSON.parse(aviso("501")))
    expect(await db().select().from(alertasFacturaCola)).toEqual([])
  })

  it("si Alegra falla, el aviso queda en la cola para la próxima", async () => {
    await avisoDeFactura("mdp", "new-invoice", "502")
    const cola = await db().select().from(alertasFacturaCola)
    expect(cola).toHaveLength(1)
    expect(cola[0].intentos).toBe(1)
    expect(enviados).toEqual([])
  })

  it("anular una venta avisada se avisa y deja de sumar", async () => {
    facturas["503"] = factura("503")
    await avisoDeFactura("mdp", "new-invoice", "503")
    await avisoDeFactura("mdp", "delete-invoice", "503")
    expect(enviados[1]).toContain("Se anuló la factura 0003-503")
    expect(await totalHoy(db(), T, { cuentas: ["mdp"], sucursales: [] }, hoyBA(new Date()))).toEqual({ cantidad: 0, total: 0 })
  })

  it("con una emisión en curso, una factura sin pedido espera en vez de avisarse como mostrador", async () => {
    await seedShopOrder(T, { sucursal: "mdp", facturaAlegraId: RESERVA_EMISION_SENTINEL })
    facturas["505"] = factura("505")
    await avisoDeFactura("mdp", "new-invoice", "505")
    expect(enviados).toEqual([])
    const cola = await db().select().from(alertasFacturaCola)
    expect(cola).toHaveLength(1)
    expect(cola[0].intentos).toBe(0)
  })

  it("la factura de un pedido web no se avisa como mostrador", async () => {
    const p = await seedShopOrder(T, { sucursal: "mdp", facturaAlegraId: "504" })
    await db().insert(pedidoFacturaCuenta).values({ tenantId: T, orderId: p.id, facturaCuentaId: mdpId })
    facturas["504"] = factura("504")
    await avisoDeFactura("mdp", "new-invoice", "504")
    expect(enviados.filter((m) => m.includes("Mostrador"))).toEqual([])
  })
})

describe("ventas web (pedidos)", () => {
  it("pagado → venta; facturado después → línea corta; repetir → nada", async () => {
    const p = await seedShopOrder(T, { sucursal: "mdp", pagoEstado: "pagado", total: "62300.00" })
    await cambioDePedido(p.id)
    expect(enviados).toHaveLength(1)
    expect(enviados[0]).toContain("Venta web $62.300")
    expect(enviados[0]).toContain("pagada")

    await db().execute(sql`update shop.orders set factura_alegra_id = '600', factura_numero = '0003-600' where id = ${p.id}`)
    await db().insert(pedidoFacturaCuenta).values({ tenantId: T, orderId: p.id, facturaCuentaId: mdpId })
    await cambioDePedido(p.id)
    expect(enviados[1]).toContain("Facturado el pedido")

    await cambioDePedido(p.id)
    expect(enviados).toHaveLength(2)
  })

  it("facturado sin pagar (paga al retirar) se avisa como venta facturada y al pagarse no suma de nuevo", async () => {
    const p = await seedShopOrder(T, { sucursal: "mdp", facturaAlegraId: "601", total: "1000.00" })
    await cambioDePedido(p.id)
    expect(enviados).toHaveLength(1)
    expect(enviados[0]).toContain("facturada")
    await db().execute(sql`update shop.orders set pago_estado = 'pagado' where id = ${p.id}`)
    await cambioDePedido(p.id)
    expect(enviados).toHaveLength(1)
  })

  it("un pedido cancelado después de avisado se avisa y deja de sumar", async () => {
    const p = await seedShopOrder(T, { sucursal: "mdp", pagoEstado: "pagado", total: "1000.00" })
    await cambioDePedido(p.id)
    await db().execute(sql`update shop.orders set estado = 'cancelado' where id = ${p.id}`)
    await cambioDePedido(p.id)
    expect(enviados[1]).toContain("Se canceló el pedido")
    expect(await totalHoy(db(), T, { cuentas: [], sucursales: ["mdp"] }, hoyBA(new Date()))).toEqual({ cantidad: 0, total: 0 })
  })

  it("los pedidos de otra sucursal no se avisan", async () => {
    const p = await seedShopOrder(T, { sucursal: "igz", pagoEstado: "pagado" })
    expect(await sincronizarPedido(T, p.id, deps)).toBe("sin_destinos")
  })

  it("la red de seguridad avisa un pedido pagado que nadie sincronizó", async () => {
    await seedShopOrder(T, { sucursal: "mdp", pagoEstado: "pagado", total: "5000.00" })
    expect(await revisarPedidosRecientes(T, { limite: 10, deadline: lejos() }, deps)).toBe(1)
    await entregarPendientes(T, { deadline: lejos() }, deps)
    expect(enviados).toHaveLength(1)
    expect(await revisarPedidosRecientes(T, { limite: 10, deadline: lejos() }, deps)).toBe(0)
  })
})

describe("entrega", () => {
  it("si Telegram falla, el mensaje queda pendiente y sale en la próxima entrega", async () => {
    const p = await seedShopOrder(T, { sucursal: "mdp", pagoEstado: "pagado" })
    await sincronizarPedido(T, p.id, deps)
    const caido: Deps = { ...deps, enviar: vi.fn(async () => ({ ok: false as const, motivo: "red" as const })) }
    const r = await entregarPendientes(T, { deadline: lejos() }, caido)
    expect(r.pendientes).toBe(1)
    await entregarPendientes(T, { deadline: lejos() }, deps)
    expect(enviados).toHaveLength(1)
  })
})
