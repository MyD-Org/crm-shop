import { describe, expect, it } from "vitest"
import { cargadoConCamara, interpretarLectura, recorteDelVisor } from "./escaneo"

describe("interpretarLectura", () => {
  it.each([
    ["https://tienda.cliente.example/producto/123", "123"],
    ["https://otra.cliente.example/producto/mdp%3A12/", "mdp:12"],
    ["HTTP://tienda.cliente.example/producto/123?utm_source=qr#foto", "123"],
  ])("QR de la tienda %s", (texto, id) => {
    expect(interpretarLectura(texto)).toEqual({ tipo: "producto", id })
  })

  it.each(["7790001000019", " U150-ABC ", "AB 12"])("código %s", (texto) => {
    expect(interpretarLectura(texto)).toEqual({ tipo: "codigo", codigo: texto.trim() })
  })

  it.each([
    "",
    "https://cliente.example/",
    "https://tienda.cliente.example/producto/",
    "https://tienda.cliente.example/producto/1/2",
    "https://tienda.cliente.example/producto/%E0%A4%A",
    "https://",
    "WIFI:T:WPA;S:local;P:clave;;",
    "mailto:ana@cliente.example",
    "BEGIN:VCARD\nFN:Ana",
    "x".repeat(65),
  ])("no es un producto: %j", (texto) => {
    expect(interpretarLectura(texto)).toEqual({ tipo: "invalido" })
  })
})

describe("recorteDelVisor", () => {
  const visor = { x: 50, y: 350, width: 300, height: 200 }
  const pantalla = { x: 0, y: 0, width: 400, height: 900 }

  it("cámara apaisada en un celular vertical: descuenta lo que queda fuera de la pantalla", () => {
    // Escala 900/720 = 1,25: el visor centrado mide 240 × 160 en el cuadro.
    expect(recorteDelVisor({ width: 1280, height: 720 }, pantalla, visor)).toEqual({ x: 520, y: 280, width: 240, height: 160 })
  })

  it("cámara vertical y pantalla corrida", () => {
    const corrida = (r: typeof visor) => ({ ...r, x: r.x + 10, y: r.y + 20 })
    expect(recorteDelVisor({ width: 720, height: 1280 }, corrida(pantalla), corrida(visor))).toEqual({
      x: 147, y: 498, width: 426, height: 284,
    })
  })

  it("no se sale del cuadro, y sin imagen da null", () => {
    expect(recorteDelVisor({ width: 400, height: 900 }, pantalla, { x: -20, y: -20, width: 1000, height: 2000 })).toEqual(pantalla)
    expect(recorteDelVisor({ width: 0, height: 0 }, pantalla, visor)).toBeNull()
  })
})

describe("cargadoConCamara", () => {
  it.each([
    ["https://crm.cliente.example/admin/mostrador", true],
    ["https://crm.cliente.example/admin/mostrador?q=cable&escanear=1", true],
    ["https://crm.cliente.example/admin", false],
    ["https://crm.cliente.example/admin/login?next=/admin/mostrador", false],
    ["https://crm.cliente.example/admin/mostradores", false],
    [undefined, true],
  ])("%s → %s", (url, esperado) => {
    expect(cargadoConCamara(url)).toBe(esperado)
  })
})
