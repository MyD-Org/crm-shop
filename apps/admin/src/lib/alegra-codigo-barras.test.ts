import { afterEach, describe, expect, it, vi } from "vitest"
import { actualizarCodigoBarras, CodigoBarrasNoAplicadoError } from "./alegra"
import type { TenantConfig } from "./tenants"

// Código de barras de un ítem, con fetch falso. Se mira qué se manda a Alegra: un PUT de ítem que
// omite un campo adicional lo borra.

const tenant = { id: "t1", alegraMock: false, alegraEmail: "api@plataforma.example", alegraToken: "x" } as unknown as TenantConfig
const CODIGO = "2000000000015"
const igual = (v: string) => v.trim() === CODIGO

const CAMPOS = [{ id: 7, key: "marca", status: "active" }, { id: 9, key: "barcode", status: "active" }]
const item = (barras: string | null, d: object = {}) => ({
  id: 1, name: "Térmica", type: "product", status: "active", inventory: { unit: "meter", unitCost: 10, availableQuantity: 3 },
  customFields: [{ id: 7, key: "marca", value: "MARCA" }, { id: 8, value: "" }, ...(barras === null ? [] : [{ id: 9, key: "barcode", name: "Código de barras", value: barras }])],
  ...d,
})

function responde(...r: unknown[]) {
  const f = vi.fn(async (...a: unknown[]) => {
    void a
    const x = r.shift()
    return x instanceof Response ? x : Response.json(x)
  })
  vi.stubGlobal("fetch", f)
  return f
}
const puts = (f: ReturnType<typeof responde>) =>
  f.mock.calls.filter((c) => (c[1] as RequestInit | undefined)?.method === "PUT").map((c) => JSON.parse(String((c[1] as RequestInit).body)))

afterEach(() => vi.unstubAllGlobals())

describe("actualizarCodigoBarras", () => {
  it("poner: conserva los otros campos, la unidad y la venta sin stock, y no toca precio ni costo", async () => {
    const f = responde(item(null), CAMPOS, item(CODIGO))
    const r = await actualizarCodigoBarras(tenant, "1", "poner", CODIGO, igual)
    expect(r).toMatchObject({ kind: "ok", item: { codigoBarras: CODIGO } })
    expect(puts(f)).toEqual([{ customFields: [{ id: 7, value: "MARCA" }, { id: "9", value: CODIGO }], inventory: { unit: "meter", negativeSale: true } }])
  })

  it("poner: si ya lo tiene no escribe; si tiene otro, no lo pisa", async () => {
    let f = responde(item(CODIGO))
    expect((await actualizarCodigoBarras(tenant, "1", "poner", CODIGO, igual)).kind).toBe("ok")
    expect(puts(f)).toEqual([])
    f = responde(item("OTRO-1"))
    expect((await actualizarCodigoBarras(tenant, "1", "poner", CODIGO, igual)).kind).toBe("otro_codigo")
    expect(puts(f)).toEqual([])
  })

  it("quitar: sólo si tiene ese mismo código", async () => {
    let f = responde(item(CODIGO), CAMPOS, item(null))
    expect(await actualizarCodigoBarras(tenant, "1", "quitar", CODIGO, igual)).toMatchObject({ kind: "ok", item: { codigoBarras: null } })
    expect(puts(f)[0].customFields).toEqual([{ id: 7, value: "MARCA" }, { id: "9", value: "" }])
    f = responde(item("OTRO-1"))
    expect((await actualizarCodigoBarras(tenant, "1", "quitar", CODIGO, igual)).kind).toBe("ok")
    expect(puts(f)).toEqual([])
  })

  it("quitar: si Alegra no acepta el vacío, manda los campos sin el código; si sigue, avisa", async () => {
    const f = responde(item(CODIGO), CAMPOS, Response.json({ message: "inválido" }, { status: 400 }), item(null))
    expect((await actualizarCodigoBarras(tenant, "1", "quitar", CODIGO, igual)).kind).toBe("ok")
    expect(puts(f)[1].customFields).toEqual([{ id: 7, value: "MARCA" }])
    responde(item(CODIGO), CAMPOS, item(CODIGO), item(CODIGO))
    await expect(actualizarCodigoBarras(tenant, "1", "quitar", CODIGO, igual)).rejects.toBeInstanceOf(CodigoBarrasNoAplicadoError)
  })

  it("variantes y kits no se escriben; un ítem que no existe se informa", async () => {
    for (const type of ["variant", "variantParent", "kit"]) {
      const f = responde(item(null, { type }))
      expect((await actualizarCodigoBarras(tenant, "1", "poner", CODIGO, igual)).kind, type).toBe("no_editable")
      expect(puts(f)).toEqual([])
    }
    responde(Response.json({}, { status: 404 }))
    expect((await actualizarCodigoBarras(tenant, "1", "poner", CODIGO, igual)).kind).toBe("no_existe")
  })
})
