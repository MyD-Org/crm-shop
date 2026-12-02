import { describe, it, expect } from "vitest"
import { leerEntradaSitio, leerEntradaVinculo, MSG_BODY_VINCULO, MSG_ELIJA_LISTA_ALEGRA } from "./precios-fuente-http"
import { MSG_LISTA_ALEGRA_NO_EXISTE, MSG_LISTAS_NO_LEIDAS, MSG_SITIO_INVALIDO, MSG_SITIO_REQUERIDO, MSG_SITIO_EN_USO, MSG_CUENTA_NO_EXISTE, MSG_LISTA_NO_EXISTE } from "./precios-fuente-repo"

// Body de /api/admin/precios-fuente/vinculos (change `precios-desde-listas-alegra`, E1). Datos inventados.

const L = "11111111-1111-4111-8111-111111111111"
const C = "22222222-2222-4222-8222-222222222222"

describe("leerEntradaVinculo", () => {
  it("acepta un vínculo y normaliza el id numérico de Alegra a texto", () => {
    expect(leerEntradaVinculo({ listaId: L, cuentaId: C, alegraPriceListId: 3 })).toEqual({ ok: true, valor: { listaId: L, cuentaId: C, alegraPriceListId: "3" } })
    expect(leerEntradaVinculo({ listaId: L, cuentaId: C, alegraPriceListId: " 12 " })).toEqual({ ok: true, valor: { listaId: L, cuentaId: C, alegraPriceListId: "12" } })
  })
  it("null quita el vínculo", () => {
    expect(leerEntradaVinculo({ listaId: L, cuentaId: C, alegraPriceListId: null })).toEqual({ ok: true, valor: { listaId: L, cuentaId: C, alegraPriceListId: null } })
  })
  it("rechaza ids que no son uuid y una lista de Alegra vacía o rara", () => {
    expect(leerEntradaVinculo({ listaId: "x", cuentaId: C, alegraPriceListId: "1" })).toEqual({ ok: false, error: MSG_BODY_VINCULO, campo: "listaId" })
    expect(leerEntradaVinculo({ listaId: L, cuentaId: 5, alegraPriceListId: "1" })).toEqual({ ok: false, error: MSG_BODY_VINCULO, campo: "cuentaId" })
    for (const v of ["", undefined, "1; drop", 1.5, {}]) {
      expect(leerEntradaVinculo({ listaId: L, cuentaId: C, alegraPriceListId: v })).toEqual({ ok: false, error: MSG_ELIJA_LISTA_ALEGRA, campo: "alegraPriceListId" })
    }
  })
})

describe("leerEntradaSitio", () => {
  it("acepta texto, vacío o null", () => {
    expect(leerEntradaSitio({ cuentaId: C, sitioOrigen: "https://tienda.cliente.example" })).toEqual({ ok: true, valor: { cuentaId: C, sitioOrigen: "https://tienda.cliente.example" } })
    expect(leerEntradaSitio({ cuentaId: C, sitioOrigen: null })).toEqual({ ok: true, valor: { cuentaId: C, sitioOrigen: null } })
    expect(leerEntradaSitio({ cuentaId: C })).toEqual({ ok: true, valor: { cuentaId: C, sitioOrigen: null } })
  })
  it("rechaza tipos inválidos", () => {
    expect(leerEntradaSitio({ cuentaId: C, sitioOrigen: 3 })).toMatchObject({ ok: false, campo: "sitioOrigen" })
    expect(leerEntradaSitio({ cuentaId: "nope" })).toMatchObject({ ok: false, campo: "cuentaId" })
  })
})

describe("mensajes en usted", () => {
  const PROHIBIDAS = [/(?<![\p{L}])(vos|tú|tu|tus|te)(?![\p{L}])/iu, /(?<![\p{L}])(seleccioná|ingresá|intentá|elegí)(?![\p{L}])/iu]
  it.each([
    MSG_BODY_VINCULO, MSG_ELIJA_LISTA_ALEGRA, MSG_LISTA_ALEGRA_NO_EXISTE("MDP"), MSG_LISTAS_NO_LEIDAS("MDP"),
    MSG_SITIO_INVALIDO, MSG_SITIO_REQUERIDO("MDP"), MSG_SITIO_EN_USO, MSG_CUENTA_NO_EXISTE, MSG_LISTA_NO_EXISTE,
  ])("%s", (m) => {
    for (const re of PROHIBIDAS) expect(m.match(re)).toBeNull()
  })
})
