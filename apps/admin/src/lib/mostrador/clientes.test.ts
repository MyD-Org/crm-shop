import { describe, expect, it } from "vitest"
import { altaDesdeBusqueda, detalleCliente, esIdCliente, leerDocumento, telefonoValido, terminosCliente, validarEntradaCliente } from "./clientes"

const ID = "11111111-1111-4111-8111-111111111111"
const CUIT = "20123456786"

describe("terminosCliente", () => {
  it("un número escrito de cualquier forma es uno solo; el teléfono vale sin 0 ni +54 9", () => {
    expect(terminosCliente("20-12345678-6")).toEqual([[CUIT, "0123456786"]])
    expect(terminosCliente("12.345.678")).toEqual([["12345678"]])
    expect(terminosCliente("223 555 0112")).toEqual([["2235550112"]])
    expect(terminosCliente("+54 9 223 555-0112")).toEqual([["5492235550112", "2235550112"]])
  })
  it("palabras en cualquier orden, sin tildes ni signos", () => {
    expect(terminosCliente(" Pérez,  JUAN 223 ")).toEqual([["perez"], ["juan"], ["223"]])
    expect(terminosCliente(" -. ")).toEqual([])
  })
})

describe("leerDocumento", () => {
  it("CUIT con dígito verificador, DNI y vacío", () => {
    expect(leerDocumento("20-12345678-6")).toEqual({ ok: true, numero: CUIT, tipo: "CUIT" })
    expect(leerDocumento("12.345.678")).toEqual({ ok: true, numero: "12345678", tipo: "DNI" })
    expect(leerDocumento("  ")).toEqual({ ok: true, numero: null, tipo: null })
    for (const mal of ["20-12345678-5", "123", "abc", "123456789"]) expect(leerDocumento(mal).ok, mal).toBe(false)
  })
})

describe("validarEntradaCliente", () => {
  it("alcanza con el nombre: queda como consumidor final", () => {
    expect(validarEntradaCliente({ id: ID, nombre: "  Juan   Pérez " }))
      .toEqual({ id: ID, nombre: "Juan Pérez", documento: null, iva: "FINAL_CONSUMER", telefono: null })
  })
  it("con CUIT la condición de IVA es obligatoria; con DNI no se usa", () => {
    expect(validarEntradaCliente({ id: ID, nombre: "A", documento: CUIT })).toBeNull()
    expect(validarEntradaCliente({ id: ID, nombre: "A", documento: CUIT, iva: "toString" })).toBeNull()
    expect(validarEntradaCliente({ id: ID, nombre: "A", documento: CUIT, iva: "IVA_RESPONSABLE" })?.iva).toBe("IVA_RESPONSABLE")
    expect(validarEntradaCliente({ id: ID, nombre: "A", documento: "12345678", iva: "IVA_RESPONSABLE" })?.iva).toBe("FINAL_CONSUMER")
  })
  it.each([null, {}, { id: "x", nombre: "A" }, { id: ID, nombre: " " }, { id: ID, nombre: "A".repeat(101) }, { id: ID, nombre: "A", telefono: "123" }, { id: ID, nombre: "A", documento: 20 }])(
    "rechaza %j", (b) => expect(validarEntradaCliente(b)).toBeNull(),
  )
})

it("altaDesdeBusqueda: lo escrito va al campo que corresponde", () => {
  expect(altaDesdeBusqueda(" Juan 2 ")).toEqual({ nombre: "Juan 2", documento: "", telefono: "" })
  expect(altaDesdeBusqueda("12.345.678")).toEqual({ nombre: "", documento: "12.345.678", telefono: "" })
  expect(altaDesdeBusqueda("223 555-0112")).toEqual({ nombre: "", documento: "", telefono: "223 555-0112" })
  expect(altaDesdeBusqueda("")).toEqual({ nombre: "", documento: "", telefono: "" })
})

it("detalleCliente: lo que no se reconoce no se muestra", () => {
  const c = { id: "a:1", nombre: "A", documento: CUIT, iva: "IVA_RESPONSABLE", telefono: "223 555-0112" }
  expect(detalleCliente(c)).toEqual(["CUIT 20-12345678-6", "Responsable inscripto", "223 555-0112"])
  expect(detalleCliente({ ...c, documento: "1234567", iva: "FINAL_CONSUMER", telefono: null })).toEqual(["DNI 1.234.567", "Consumidor final"])
  expect(detalleCliente({ ...c, documento: "000", iva: "UNCATEGORIZED_SUBJECT", telefono: null })).toEqual([])
})

it("ids y teléfonos", () => {
  expect([`n:${ID}`, "a:123"].every(esIdCliente)).toBe(true)
  expect(["a:", "n:1", "123", "a:1'--", 1, null].some(esIdCliente)).toBe(false)
  expect(telefonoValido("0223 15-555-0112")).toBe(true)
  expect(telefonoValido("555")).toBe(false)
})
