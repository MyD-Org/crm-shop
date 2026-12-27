import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { sql } from "drizzle-orm"
import { NextRequest } from "next/server"
import { getDb } from "@/db"
import { seedOperator, truncateAll } from "./helpers"
import { sembrarMostrador, sembrarProducto } from "./mostrador-seed"

// REQ-M1-10: ninguna respuesta del Mostrador lleva costo, proveedor ni datos internos, tampoco para
// administradores. Las claves del JSON son exactamente éstas.

let session: Record<string, unknown>

vi.mock("next/headers", () => ({
  cookies: async () => ({}),
  headers: async () => new Headers({ "x-tenant-id": "tenant-a" }),
}))
vi.mock("iron-session", () => ({ getIronSession: async () => session }))

const lista = await import("@/app/api/admin/mostrador/productos/route")
const ficha = await import("@/app/api/admin/mostrador/productos/[id]/route")
const codigo = await import("@/app/api/admin/mostrador/codigo/route")

const DE_LISTADO = [
  "codigo", "fotoUrl", "id", "marca", "nombre", "precios", "preciosAl", "promoWeb",
  "sinIva", "stock", "stockAl", "unidad", "variante",
]

const req = (ruta: string) => new NextRequest(`http://tenant-a.localhost${ruta}`, { headers: { host: "tenant-a.localhost" } })

async function respuestas() {
  const r1 = await lista.GET(req("/api/admin/mostrador/productos?q=ficha"))
  const r2 = await ficha.GET(req("/api/admin/mostrador/productos/1"), { params: Promise.resolve({ id: "1" }) })
  const r3 = await codigo.GET(req(`/api/admin/mostrador/codigo?c=${encodeURIComponent("https://tienda.cliente.example/producto/1")}`))
  expect([r1.status, r2.status, r3.status]).toEqual([200, 200, 200])
  return [await r1.json(), await r2.json(), await r3.json()] as const
}

beforeEach(async () => {
  await truncateAll()
  await getDb().execute(sql`truncate table alegra_cuentas cascade`)
  const cuenta = await sembrarMostrador("tenant-a")
  await sembrarProducto("tenant-a", cuenta, {
    id: "1",
    name: "Ficha",
    precios: [["1", 100], ["2", 90], ["3", 80], ["4", 70], ["99", 555.55]],
    atributos: [["ip", 65]],
  })
})

afterAll(async () => {
  await truncateAll()
})

describe.each(["admin", "superadmin"] as const)("como %s", (role) => {
  it("claves exactas y ningún costo", async () => {
    const userId = await seedOperator("tenant-a", { role, email: `${role}@cliente.example` })
    session = { mfa: "ok", userId, role, tenantId: "tenant-a", name: "Ana", email: `${role}@cliente.example`, save: async () => {} }
    const [busqueda, detalle, escaneo] = await respuestas()

    expect(Object.keys(busqueda).sort()).toEqual(["hayMas", "items", "parcial"])
    expect(Object.keys(busqueda.items[0]).sort()).toEqual(DE_LISTADO)
    expect(Object.keys(escaneo)).toEqual(["items"])
    expect(Object.keys(escaneo.items[0]).sort()).toEqual(DE_LISTADO)
    expect(Object.keys(detalle).sort()).toEqual([...DE_LISTADO, "atributos", "descripcion", "fichaPdfUrl", "fotos", "videos"].sort())
    expect(Object.keys(detalle.precios).sort()).toEqual(["efectivo", "lista", "mayorista", "transferenciaDebito"])
    expect(Object.keys(detalle.precios.mayorista).sort()).toEqual(["descuentoPct", "monto"])
    expect(Object.keys(detalle.atributos[0]).sort()).toEqual(["clave", "etiqueta", "valor"])

    // Ni los valores: costo, costo aplicado, costo del crudo, proveedor ni listas sin papel.
    const texto = JSON.stringify([busqueda, detalle, escaneo])
    for (const secreto of ["987.65", "876.54", "765.43", "Proveedor Secreto", "555.55", "672.21", "costo"]) {
      expect(texto).not.toContain(secreto)
    }
  })
})
