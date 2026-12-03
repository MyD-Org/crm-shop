import { describe, expect, it } from "vitest"
import { separarStockAmbiguo, type FilaStock } from "./alegra-sync-cuenta"
import { mensajeDeErrorDeCorrida, TOPE_ERROR_LOG } from "./alegra-sync-guarda"

// Stock de una cuenta secundaria: ninguna clave (tenant, sucursal, alegra_id) ni ningún ítem de la
// cuenta puede repetirse dentro de un mismo INSERT ... ON CONFLICT DO UPDATE (Postgres rechaza el
// lote entero). Las filas en disputa no se escriben: se informan.

const f = (alegraId: string, itemIdCuenta: string, stock: number | null = 1): FilaStock => ({ alegraId, itemIdCuenta, stock })

describe("separarStockAmbiguo", () => {
  it("sin repetidos devuelve todo en el mismo orden", () => {
    const filas = [f("10", "a"), f("11", "b"), f("12", "c")]
    expect(separarStockAmbiguo(filas)).toEqual({ unicas: filas, ambiguas: [] })
  })

  it("una fila repetida idéntica se escribe una sola vez", () => {
    const r = separarStockAmbiguo([f("10", "a", 3), f("11", "b"), f("10", "a", 3)])
    expect(r.unicas).toEqual([f("10", "a", 3), f("11", "b")])
    expect(r.ambiguas).toEqual([])
  })

  it("misma clave con dos ítems de la cuenta: no se escribe ninguno y se informa", () => {
    const r = separarStockAmbiguo([f("10", "a"), f("11", "b"), f("10", "c")])
    expect(r.unicas).toEqual([f("11", "b")])
    expect(r.ambiguas).toEqual([{ alegraId: "10", itemsCuenta: ["a", "c"], motivo: "repetido" }])
  })

  it("mismo ítem de la cuenta para dos claves: no se escribe ninguna", () => {
    const r = separarStockAmbiguo([f("10", "a"), f("11", "a"), f("12", "b")])
    expect(r.unicas).toEqual([f("12", "b")])
    expect(r.ambiguas).toEqual([
      { alegraId: "10", itemsCuenta: ["a"], motivo: "repetido" },
      { alegraId: "11", itemsCuenta: ["a"], motivo: "repetido" },
    ])
  })

  it("la disputa se propaga por la cadena clave → ítem → clave", () => {
    // 10 tiene a y b; b también va a 11; 11 queda en disputa aunque su única fila sea (11, b).
    const r = separarStockAmbiguo([f("10", "a"), f("10", "b"), f("11", "b"), f("12", "c")])
    expect(r.unicas).toEqual([f("12", "c")])
    expect(r.ambiguas.map((x) => x.alegraId)).toEqual(["10", "11"])
  })

  it("lote de más de 500 filas con un repetido al final: el resto se escribe", () => {
    const filas = Array.from({ length: 600 }, (_, i) => f(String(i), `s${i}`))
    filas.push(f("599", "s9999"))
    const r = separarStockAmbiguo(filas)
    expect(r.unicas).toHaveLength(599)
    expect(r.ambiguas).toEqual([{ alegraId: "599", itemsCuenta: ["s599", "s9999"], motivo: "repetido" }])
  })
})

describe("mensajeDeErrorDeCorrida", () => {
  it("con un error de drizzle guarda la causa de Postgres y un recorte de la query, sin parámetros", () => {
    const query = `insert into "catalog_stock_sucursal" (${"x".repeat(5000)})`
    const causa = Object.assign(new Error('duplicate key value violates unique constraint "css_sucursal_item_uniq"'), {
      code: "23505",
      constraint_name: "css_sucursal_item_uniq",
      detail: "Key (tenant_id, sucursal, item_id_cuenta)=(tenant-a, mdp, 77) already exists.",
    })
    const err = Object.assign(new Error(`Failed query: ${query}\nparams: tenant-a,mdp,10,77`), { query, params: ["tenant-a"], cause: causa })
    const msg = mensajeDeErrorDeCorrida(err)
    expect(msg.startsWith('duplicate key value violates unique constraint "css_sucursal_item_uniq"')).toBe(true)
    expect(msg).toContain("código 23505")
    expect(msg).toContain("restricción css_sucursal_item_uniq")
    expect(msg).toContain("(tenant-a, mdp, 77) already exists")
    expect(msg).toContain('insert into "catalog_stock_sucursal"')
    expect(msg).not.toContain("params:")
    expect(msg.length).toBeLessThanOrEqual(TOPE_ERROR_LOG)
  })

  it("un error común conserva su mensaje (recortado)", () => {
    expect(mensajeDeErrorDeCorrida(new Error("alegra caída"))).toBe("alegra caída")
    expect(mensajeDeErrorDeCorrida(new Error("x".repeat(9000)))).toHaveLength(TOPE_ERROR_LOG)
  })

  it("algo que no es un Error", () => {
    expect(mensajeDeErrorDeCorrida("boom")).toBe("sync_failed")
  })
})
