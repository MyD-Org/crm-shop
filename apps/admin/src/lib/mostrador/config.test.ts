import { describe, expect, it } from "vitest"
import { validarEntradaConfig } from "./config"

describe("validarEntradaConfig", () => {
  it("acepta la lista obligatoria y las opcionales; vacías = sin lista", () => {
    expect(validarEntradaConfig({ activo: true, listas: { lista: "1", mayorista: "3", efectivo: "", transferencia_debito: null } })).toEqual({
      ok: true,
      valor: { activo: true, ids: { lista: "1", mayorista: "3" } },
    })
  })

  it("sin la lista del precio de lista se rechaza", () => {
    expect(validarEntradaConfig({ activo: false, listas: { mayorista: "3" } })).toMatchObject({ ok: false, campo: "lista" })
  })

  it("cuerpo mal formado o id que no es texto se rechaza", () => {
    for (const body of [null, "x", {}, { activo: "si", listas: { lista: "1" } }, { activo: true }]) {
      expect(validarEntradaConfig(body)).toMatchObject({ ok: false, campo: "body" })
    }
    expect(validarEntradaConfig({ activo: true, listas: { lista: 1 } })).toMatchObject({ ok: false, campo: "lista" })
  })

  it("ignora papeles desconocidos", () => {
    expect(validarEntradaConfig({ activo: true, listas: { lista: "1", costo: "9" } })).toEqual({
      ok: true,
      valor: { activo: true, ids: { lista: "1" } },
    })
  })
})
