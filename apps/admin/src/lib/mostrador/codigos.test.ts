import { describe, expect, it } from "vitest"
import { textoAlegra, validarEntradaAsociar } from "./codigos"

const base = { id: "11111111-1111-4111-8111-111111111111", codigo: "200000000004", producto: "1", desde: null }

describe("validarEntradaAsociar", () => {
  it("normaliza el código", () => {
    expect(validarEntradaAsociar(base)).toEqual({ ...base, codigo: "0200000000004" })
  })

  it("quitar el código exige decir de qué producto", () => {
    expect(validarEntradaAsociar({ ...base, producto: null, desde: "1" })).toMatchObject({ producto: null, desde: "1" })
    expect(validarEntradaAsociar({ ...base, producto: null })).toBeNull()
  })

  it("rechaza lo incompleto o con otro tipo", () => {
    for (const e of [null, [], { ...base, id: "1" }, { ...base, codigo: "a b" }, { ...base, codigo: 7790 }, { ...base, producto: "" }, { ...base, producto: 1 }, { ...base, desde: undefined }]) {
      expect(validarEntradaAsociar(e)).toBeNull()
    }
  })
})

it("textoAlegra dice cómo quedó", () => {
  expect(textoAlegra({ estado: "ok", motivo: null })).toMatch(/actualizado en Alegra/)
  expect(textoAlegra({ estado: "pendiente", motivo: null })).toMatch(/se hace solo/)
  expect(textoAlegra({ estado: "omitido", motivo: "otro_codigo" })).toMatch(/conserva otro código/)
})
