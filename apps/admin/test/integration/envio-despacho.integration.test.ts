import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { getDb } from "@/db"
import { shopEnvios } from "@/db/shop-schema"
import { truncateAll, seedShopOrder, seedTenant } from "./helpers"

/** Despacho por transportista desde el CRM (change `envios-multiproveedor`), con un Shop simulado. Datos inventados. */
const guard = vi.fn()
vi.mock("@/lib/admin-route-guard", async (orig) => ({ ...(await orig<typeof import("@/lib/admin-route-guard")>()), requireSeccion: () => guard() }))

import { GET, PATCH, POST } from "@/app/api/admin/pedidos/[id]/envio/route"

const A = "tenant-a"
const DETALLE = {
  v: 2, tipo: "transportista", proveedor: "correo-argentino", cuenta: "mdp", servicio: "CP", entrega: "domicilio", nombre: "Correo Argentino Clásico",
  tarifa: 100, precio: 100, sucursal: null, bulto: { pesoG: 1200, altoCm: 20, anchoCm: 20, largoCm: 30, estimado: true }, alegra: { itemId: "1", ivaPct: 21 },
}
const pedido = (extra = {}) =>
  seedShopOrder(A, {
    estado: "confirmado", entregaTipo: "envio", entregaDireccion: "Av. Ejemplo 1234", entregaCiudad: "Rosario", entregaProvincia: "Santa Fe",
    entregaCp: "2000", costoEnvio: "100.00", total: "1310.00", envioMetodo: "correo-argentino", envioDetalle: DETALLE, ...extra,
  })
const ctx = (id: string) => ({ params: Promise.resolve({ id }) })
const req = (method: string, body?: unknown) => new Request("http://localhost/x", { method, ...(body ? { body: JSON.stringify(body) } : {}) })
const fetchShop = vi.fn()

beforeEach(async () => {
  await truncateAll()
  await seedTenant(A)
  guard.mockResolvedValue({ ok: true, tenantId: A, user: { id: "u1", name: "Operador Uno", email: "op@cliente.example", role: "operator" } })
  vi.stubEnv("SHOP_INTERNAL_URL", "https://shop.example")
  vi.stubEnv("SHOP_CRM_SECRET", "placeholder-para-tests")
  vi.stubEnv("SHOP_TENANT_LEGACY", "")
  vi.stubGlobal("fetch", fetchShop)
  fetchShop.mockReset().mockResolvedValue(Response.json({ estado: "cargado", referencia: "PED-1", error: null }))
  vi.spyOn(console, "info").mockImplementation(() => {})
  vi.spyOn(console, "error").mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
afterAll(async () => {
  await truncateAll()
})

describe("/api/admin/pedidos/[id]/envio", () => {
  it("GET precarga la dirección separada y avisa que el bulto es estimado", async () => {
    const p = await pedido()
    const d = await (await GET(req("GET"), ctx(p.id))).json()
    expect(d).toMatchObject({ envio: null, bultoEstimado: true, formulario: { calle: "Av. Ejemplo", altura: "1234", provincia: "santafe", cp: "2000", pesoG: "1200" } })
  })

  it("404 igual para un pedido de otro tenant y para uno sin transportista", async () => {
    await seedTenant("tenant-b")
    const ajeno = await seedShopOrder("tenant-b", { envioMetodo: "correo-argentino", envioDetalle: DETALLE })
    const comun = await seedShopOrder(A)
    expect((await GET(req("GET"), ctx(ajeno.id))).status).toBe(404)
    expect((await POST(req("POST", { accion: "cargar", formulario: {} }), ctx(comun.id))).status).toBe(404)
    expect(fetchShop).not.toHaveBeenCalled()
  })

  it("POST: el valor declarado y el operador los pone el servidor", async () => {
    const p = await pedido()
    await POST(req("POST", { accion: "cargar", formulario: { nombre: "X", pesoG: "900" }, valorDeclarado: 1, operador: "otro" }), ctx(p.id))
    const [url, init] = fetchShop.mock.calls[0]
    expect(url).toBe("https://shop.example/api/internal/envios")
    expect(init.headers.authorization).toBe("Bearer placeholder-para-tests")
    expect(JSON.parse(init.body)).toMatchObject({ pedidoId: p.id, accion: "cargar", valorDeclarado: 1210, operador: "Operador Uno", bulto: { pesoG: 900 } })
  })

  it("devuelve el campo a corregir, y no confunde una falla de la tienda con un dato inválido", async () => {
    const p = await pedido()
    const cargar = () => POST(req("POST", { accion: "cargar", formulario: {} }), ctx(p.id))
    fetchShop.mockResolvedValue(Response.json({ error: "Indique la altura.", motivo: "dato_invalido", campo: "altura" }, { status: 400 }))
    const mal = await cargar()
    expect([mal.status, await mal.json()]).toEqual([400, { error: "Indique la altura.", code: "dato_invalido", campo: "altura" }])
    fetchShop.mockResolvedValue(Response.json({ error: "unauthorized" }, { status: 401 }))
    expect((await cargar()).status).toBe(502)
    fetchShop.mockRejectedValue(new Error("x"))
    expect((await cargar()).status).toBe(504)
    expect((await POST(req("POST", { accion: "borrar" }), ctx(p.id))).status).toBe(400)
  })

  it("con un intento previo precarga esos datos; PATCH manda el número al Shop", async () => {
    const p = await pedido()
    await getDb().insert(shopEnvios).values({
      tenantId: A, orderId: p.id, intento: 1, proveedor: "correo-argentino", cuenta: "mdp", referencia: "PED-1", estado: "cargado",
      datos: { destinatario: { nombre: "Corregido" }, direccion: { altura: "99" }, bulto: { pesoG: 500 } },
    })
    const d = await (await PATCH(req("PATCH", { tracking: "ABC123" }), ctx(p.id))).json()
    expect(d).toMatchObject({ envio: { estado: "cargado", referencia: "PED-1" }, bultoEstimado: false, formulario: { nombre: "Corregido", altura: "99", pesoG: "500" } })
    expect(fetchShop.mock.calls[0][0]).toBe(`https://shop.example/api/internal/envios/${p.id}`)
    expect((await PATCH(req("PATCH", {}), ctx(p.id))).status).toBe(400)
  })
})
