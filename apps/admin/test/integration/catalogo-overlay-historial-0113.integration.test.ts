import { describe, it, expect, beforeEach, afterAll } from "vitest"
import { sql } from "drizzle-orm"
import { getDb } from "@/db"
import { catalogOverlayHistorial, catalogProducts, shopCategories } from "@/db/schema"
import { guardarOverlay, masivaOverlay } from "@/lib/catalogo-overlay-repo"
import { seedTenant, truncateAll } from "./helpers"

// Migración 0113: el trigger de `catalog_overlay` anota cada cambio de campo en
// `catalog_overlay_historial`, venga del repo del admin o de un UPDATE directo. Datos inventados.

const A = "tenant-a"
const USUARIO = "usuario-1"
const OTRO = "usuario-2"
// Así se identifica la conexión de los tests (src/db/index.ts): local o el CI de Actions.
const APLICACION = process.env.GITHUB_ACTIONS ? "crm-actions" : "crm-local"

const db = () => getDb()

async function historial(alegraId?: string) {
  const filas = await db()
    .select()
    .from(catalogOverlayHistorial)
    .where(alegraId ? sql`${catalogOverlayHistorial.alegraId} = ${alegraId}` : sql`true`)
    .orderBy(catalogOverlayHistorial.id)
  return filas
}

async function sembrar(id: string) {
  await db().insert(catalogProducts).values({ tenantId: A, alegraId: id, name: `Producto ${id}`, status: "active", prices: [] })
}

beforeEach(async () => {
  await truncateAll()
  await db().execute(sql`truncate table ${catalogOverlayHistorial}`)
  await seedTenant(A)
})
afterAll(async () => {
  await truncateAll()
})

describe("historial del overlay (0113)", () => {
  it("alta: anota sólo los campos que no quedaron en su valor por defecto", async () => {
    await sembrar("100")
    await guardarOverlay(A, "100", { nombre: "Lámpara de prueba", visible: true }, USUARIO)
    const filas = await historial("100")
    expect(filas.map((f) => [f.operacion, f.campo, f.antes, f.despues, f.updatedBy])).toEqual([
      ["alta", "nombre", null, "Lámpara de prueba", USUARIO],
      ["alta", "visible", false, true, USUARIO],
    ])
    expect(filas[0].aplicacion).toBe(APLICACION)
    expect(filas[0].txid).toBe(filas[1].txid)
  })

  it("cambio: guarda antes y después del campo tocado, y nada si el valor no cambió", async () => {
    await sembrar("100")
    await guardarOverlay(A, "100", { nombre: "Atornillador" }, USUARIO)
    await guardarOverlay(A, "100", { nombre: "Broca" }, OTRO)
    await guardarOverlay(A, "100", { nombre: "Broca" }, OTRO)
    await guardarOverlay(A, "100", { fotos: [{ key: "a.jpg" }] as never }, USUARIO)
    const cambios = (await historial("100")).filter((f) => f.operacion === "cambio")
    expect(cambios.map((f) => [f.campo, f.antes, f.despues, f.updatedBy])).toEqual([
      ["nombre", "Atornillador", "Broca", OTRO],
      ["fotos", [], [{ key: "a.jpg" }], USUARIO],
    ])
  })

  it("una escritura por fuera del repo también queda; sin updated_at nuevo no hereda el autor", async () => {
    await sembrar("100")
    await guardarOverlay(A, "100", { nombre: "Original" }, USUARIO)
    await db().execute(sql`UPDATE catalog_overlay SET nombre = 'Cambiado a mano' WHERE tenant_id = ${A} AND alegra_id = '100'`)
    const [fila] = (await historial("100")).filter((f) => f.operacion === "cambio")
    expect([fila.campo, fila.antes, fila.despues, fila.updatedBy]).toEqual(["nombre", "Original", "Cambiado a mano", null])
  })

  it("un script que mueve updated_at sin updated_by deja el autor anterior: lo distingue `aplicacion`", async () => {
    await sembrar("100")
    await guardarOverlay(A, "100", { nombre: "Original" }, USUARIO)
    await db().execute(
      sql`UPDATE catalog_overlay SET nombre = 'Desde un script', updated_at = now() + interval '1 minute' WHERE tenant_id = ${A} AND alegra_id = '100'`,
    )
    const [fila] = (await historial("100")).filter((f) => f.operacion === "cambio")
    expect([fila.despues, fila.updatedBy, fila.aplicacion]).toEqual(["Desde un script", USUARIO, APLICACION])
  })

  it("tocar sólo updated_at (la sync de Alegra) no deja filas", async () => {
    await sembrar("100")
    await guardarOverlay(A, "100", { visible: true }, USUARIO)
    const antes = (await historial()).length
    await db().execute(sql`UPDATE catalog_overlay SET updated_at = now() + interval '1 minute' WHERE tenant_id = ${A}`)
    expect((await historial()).length).toBe(antes)
  })

  it("un movimiento masivo de categoría deja una fila por producto, todas con la misma txid", async () => {
    const [cat] = await db().insert(shopCategories).values({ tenantId: A, nombre: "Destino", slug: "destino" }).returning()
    for (const id of ["1", "2", "3"]) await sembrar(id)
    await guardarOverlay(A, "1", { visible: true }, USUARIO)
    const r = await masivaOverlay(A, { tipo: "ids", alegraIds: ["1", "2", "3"] }, { tipo: "categoria", categoriaId: cat.id }, OTRO)
    expect(r).toEqual({ kind: "ok", afectados: 3 })
    const filas = (await historial()).filter((f) => f.campo === "categoria_id")
    expect(filas.map((f) => [f.alegraId, f.operacion, f.despues, f.updatedBy])).toEqual([
      ["1", "cambio", cat.id, OTRO],
      ["2", "alta", cat.id, OTRO],
      ["3", "alta", cat.id, OTRO],
    ])
    expect(new Set(filas.map((f) => f.txid)).size).toBe(1)
  })

  it("baja: una fila con los campos seguidos tal como estaban", async () => {
    await sembrar("100")
    await guardarOverlay(A, "100", { nombre: "Por borrar", visible: true }, USUARIO)
    await db().execute(sql`DELETE FROM catalog_overlay WHERE tenant_id = ${A} AND alegra_id = '100'`)
    const baja = (await historial("100")).find((f) => f.operacion === "baja")
    expect(baja?.campo).toBe("*")
    expect(baja?.antes).toMatchObject({ nombre: "Por borrar", visible: true, fotos: [] })
    expect(baja?.despues).toBeNull()
  })

  it("el Shop no puede leer el historial", async () => {
    const r = await db()
      .transaction(async (tx) => {
        await tx.execute(sql`SET LOCAL ROLE shop_app`)
        await tx.execute(sql`SELECT 1 FROM catalog_overlay_historial LIMIT 1`)
      })
      .then(
        () => null,
        (e: { cause?: { code?: string }; code?: string }) => e.cause?.code ?? e.code,
      )
    expect(r).toBe("42501")
  })
})
