import { describe, it, expect, beforeEach, afterAll, vi } from "vitest"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { NextRequest } from "next/server"
import { sql } from "drizzle-orm"
import postgres from "postgres"
import { getDb } from "@/db"
import { catalogProducts } from "@/db/schema"
import { guardarDatosEnvio, leerDatosEnvio } from "@/lib/catalogo-datos-envio-repo"
import { planearCargaCoresa, type DatosEnvio } from "@/lib/catalogo-datos-envio"
import { TEST_DATABASE_URL, assertLocalTestDb } from "./db-url"
import { seedOperator, seedTenant, truncateAll } from "./helpers"

// Datos de envío por producto (migraciones 0107 y 0116): repo (upsert, 'manual' le gana a la carga
// automática, aislamiento por tenant, `peso_origen`), backfill y CHECK de 0116, y GET .../envio
// con el guard real.

let session: Record<string, unknown>
vi.mock("next/headers", () => ({
  cookies: async () => ({}),
  headers: async () => new Headers({ "x-tenant-id": "tenant-a" }),
}))
vi.mock("iron-session", () => ({ getIronSession: async () => session }))

const ruta = await import("@/app/api/admin/catalogo/productos/[alegraId]/envio/route")

const A = "tenant-a"
const B = "tenant-b"
const req = () => new NextRequest(`http://${A}.localhost/api/admin/catalogo/productos/100/envio`, { headers: { host: `${A}.localhost` } })
const params = (alegraId: string) => ({ params: Promise.resolve({ alegraId }) })

const coresa: DatosEnvio = { pesoKg: 1.12, pesoOrigen: "declarado", altoCm: 9, anchoCm: 11, largoCm: 11.5, unidadMinima: 1, unidadesPorCaja: 60, fuente: "coresa" }

beforeEach(async () => {
  await truncateAll()
  await seedTenant(A)
  await seedTenant(B)
  const admin = await seedOperator(A, { role: "admin", email: "a@example.com" })
  session = { mfa: "ok", userId: admin, role: "admin", tenantId: A, name: "Ana", email: "ana@example.com", save: async () => {} }
  await getDb().insert(catalogProducts).values([
    { tenantId: A, alegraId: "100", name: "REFLECTOR LED 50W", status: "active", prices: [] },
    { tenantId: A, alegraId: "101", name: "TERMICA 2X16", status: "active", prices: [] },
  ])
})
afterAll(async () => {
  await truncateAll()
})

describe("guardarDatosEnvio / leerDatosEnvio", () => {
  it("inserta, lee con números y actualiza", async () => {
    expect(await guardarDatosEnvio(A, [{ alegraId: "100", datos: coresa }])).toBe(1)
    expect(await leerDatosEnvio(A, "100")).toMatchObject({ ...coresa })
    expect(
      await guardarDatosEnvio(A, [{ alegraId: "100", datos: { ...coresa, pesoKg: null, pesoOrigen: null, unidadesPorCaja: 50 } }]),
    ).toBe(1)
    expect(await leerDatosEnvio(A, "100")).toMatchObject({ pesoKg: null, pesoOrigen: null, unidadesPorCaja: 50 })
  })

  it("una carga automática no pisa un dato manual; una manual sí pisa una automática", async () => {
    await guardarDatosEnvio(A, [{ alegraId: "100", datos: { ...coresa, fuente: "manual", pesoKg: 2, pesoOrigen: "manual" } }])
    expect(await guardarDatosEnvio(A, [{ alegraId: "100", datos: coresa }])).toBe(0)
    expect(await leerDatosEnvio(A, "100")).toMatchObject({ pesoKg: 2, pesoOrigen: "manual", fuente: "manual" })

    await guardarDatosEnvio(A, [{ alegraId: "101", datos: coresa }])
    expect(
      await guardarDatosEnvio(A, [{ alegraId: "101", datos: { ...coresa, fuente: "manual", pesoKg: 3, pesoOrigen: "manual" } }]),
    ).toBe(1)
    expect(await leerDatosEnvio(A, "101")).toMatchObject({ pesoKg: 3, fuente: "manual" })
  })

  it("aislado por tenant", async () => {
    await guardarDatosEnvio(B, [{ alegraId: "100", datos: coresa }])
    expect(await leerDatosEnvio(A, "100")).toBeNull()
  })

  it("la base rechaza valores no positivos", async () => {
    await expect(
      getDb().execute(sql`INSERT INTO catalog_datos_envio (tenant_id, alegra_id, peso_kg, fuente) VALUES (${A}, '100', 0, 'manual')`),
    ).rejects.toThrow()
  })
})

describe("peso_origen (0116)", () => {
  it("round-trip de los tres orígenes por el repo", async () => {
    await guardarDatosEnvio(A, [
      { alegraId: "100", datos: { ...coresa, pesoKg: 0.5, pesoOrigen: "derivado_master" } },
      { alegraId: "101", datos: { ...coresa, pesoKg: 2, pesoOrigen: "manual", fuente: "manual" } },
    ])
    expect(await leerDatosEnvio(A, "100")).toMatchObject({ pesoKg: 0.5, pesoOrigen: "derivado_master" })
    expect(await leerDatosEnvio(A, "101")).toMatchObject({ pesoKg: 2, pesoOrigen: "manual" })
  })

  it("el CHECK rechaza un origen desconocido y un origen sin peso (o un peso sin origen)", async () => {
    const insertar = (peso: number | null, origen: string | null) =>
      getDb().execute(
        sql`INSERT INTO catalog_datos_envio (tenant_id, alegra_id, peso_kg, peso_origen, fuente) VALUES (${A}, '100', ${peso}, ${origen}, 'coresa')`,
      )
    await expect(insertar(1, "estimado")).rejects.toThrow()
    await expect(insertar(null, "declarado")).rejects.toThrow()
    await expect(insertar(1, null)).rejects.toThrow()
    await expect(insertar(null, null)).resolves.toBeDefined()
  })

  it("la recarga es idempotente y no pisa una fila manual", async () => {
    await guardarDatosEnvio(A, [{ alegraId: "101", datos: { ...coresa, fuente: "manual", pesoKg: 9, pesoOrigen: "manual" } }])
    const plan = planearCargaCoresa(
      [
        { alegraId: "100", code: "DERIV-MCL" },
        { alegraId: "101", code: "MANO-JDV" },
      ],
      [
        { SKU: "DERIV", "Medidas Venta (cm)": "10 x 10 x 10", "Peso Caja Master (kg)": "12", "Caja Master": "24" },
        { SKU: "MANO", "Peso Venta (kg)": 1 },
      ],
    )
    const filas = plan.cargar.map(({ alegraId, datos }) => ({ alegraId, datos }))
    const contenido = async () => [
      ...(await getDb().execute(
        sql`SELECT alegra_id, peso_kg, peso_origen, alto_cm, ancho_cm, largo_cm, unidad_minima, unidades_por_caja, fuente
              FROM catalog_datos_envio WHERE tenant_id = ${A} ORDER BY alegra_id`,
      )),
    ]
    expect(await guardarDatosEnvio(A, filas)).toBe(1)
    const primera = JSON.stringify(await contenido())
    expect(await guardarDatosEnvio(A, filas)).toBe(1)
    expect(JSON.stringify(await contenido())).toBe(primera)
    expect(await leerDatosEnvio(A, "100")).toMatchObject({ pesoKg: 0.5, pesoOrigen: "derivado_master", fuente: "coresa" })
    expect(await leerDatosEnvio(A, "101")).toMatchObject({ pesoKg: 9, pesoOrigen: "manual", fuente: "manual" })
  })

  it("backfill: con peso → 'declarado' (o 'manual' si la fila es manual); sin peso → NULL", async () => {
    // Re-corre el SQL de 0116 sobre filas "como las dejó el loader v1" (sin peso_origen), dentro
    // de una transacción que siempre se revierte: saca el CHECK, vacía peso_origen y migra.
    assertLocalTestDb(TEST_DATABASE_URL)
    const pg = postgres(TEST_DATABASE_URL, { max: 1, onnotice: () => {} })
    const archivo = fileURLToPath(new URL("../../drizzle/0116_catalog_datos_envio_peso_origen.sql", import.meta.url))
    const statements = readFileSync(archivo, "utf8").split("--> statement-breakpoint")
    let filas: { alegra_id: string; peso_origen: string | null }[] = []
    const ROLLBACK = new Error("rollback")
    try {
      await pg.begin(async (tx) => {
        await tx.unsafe("ALTER TABLE catalog_datos_envio DROP CONSTRAINT catalog_datos_envio_peso_origen_check")
        await tx.unsafe(`
          INSERT INTO catalog_datos_envio (tenant_id, alegra_id, peso_kg, alto_cm, ancho_cm, largo_cm, fuente) VALUES
            ('${A}', '1', 0.45, NULL, NULL, NULL, 'coresa'),
            ('${A}', '2', NULL, 1, 2, 3, 'coresa'),
            ('${A}', '3', 2, NULL, NULL, NULL, 'manual')`)
        for (const st of statements) await tx.unsafe(st)
        // Idempotente: una segunda pasada no cambia nada ni falla.
        for (const st of statements) await tx.unsafe(st)
        filas = await tx<{ alegra_id: string; peso_origen: string | null }[]>`
          SELECT alegra_id, peso_origen FROM catalog_datos_envio WHERE tenant_id = ${A} ORDER BY alegra_id`
        throw ROLLBACK
      })
    } catch (e) {
      if (e !== ROLLBACK) throw e
    } finally {
      await pg.end()
    }
    expect(filas).toEqual([
      { alegra_id: "1", peso_origen: "declarado" },
      { alegra_id: "2", peso_origen: null },
      { alegra_id: "3", peso_origen: "manual" },
    ])
  })

  it("shop_app sigue sin permisos sobre la tabla ni la columna nueva", async () => {
    const r = await getDb().execute(sql`
      SELECT coalesce(c.relacl::text, '') AS acl,
             (SELECT count(*) FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attacl IS NOT NULL)::int AS columnas_con_acl
        FROM pg_class c WHERE c.oid = 'public.catalog_datos_envio'::regclass`)
    const [fila] = [...r] as { acl: string; columnas_con_acl: number }[]
    expect(fila.acl).not.toContain("shop_app")
    expect(fila.columnas_con_acl).toBe(0)
  })
})

describe("GET /api/admin/catalogo/productos/[alegraId]/envio", () => {
  it("devuelve los datos o null", async () => {
    await guardarDatosEnvio(A, [{ alegraId: "100", datos: coresa }])
    const r = await ruta.GET(req(), params("100"))
    expect(r.status).toBe(200)
    expect((await r.json()).datosEnvio).toMatchObject({ pesoKg: 1.12, largoCm: 11.5, fuente: "coresa" })
    const vacio = await ruta.GET(req(), params("101"))
    expect((await vacio.json()).datosEnvio).toBeNull()
  })

  it("producto inexistente → 404", async () => {
    const r = await ruta.GET(req(), params("999"))
    expect(r.status).toBe(404)
  })
})
