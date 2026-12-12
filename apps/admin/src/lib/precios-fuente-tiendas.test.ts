import { describe, expect, it } from "vitest"
import { avisoTienda, MSG_CALCULO_SIN_USO, nombreTienda, resumirFuente, tocaElCalculo, type TiendaFuente } from "./precios-fuente-tiendas"
import type { CambioPrecios } from "./precios-online-cambios"

// CRM por tienda (precios-desde-listas-alegra, E6): partes puras.

const t = (modo: "calculo" | "alegra", principal = false): TiendaFuente => ({
  cuentaId: principal ? "p" : "m",
  cuenta: principal ? "principal" : "mdp",
  cuentaNombre: principal ? "Iguazú" : "Mar del Plata",
  tienda: principal ? "Central Led" : "Luz Atlántica",
  principal,
  modo,
  sitioOrigen: principal ? null : "https://luz.cliente.example",
  stockSoloPropio: false,
  sucursalesPropias: [],
})

describe("resumirFuente: bloqueo sólo si NINGUNA tienda usa el cálculo", () => {
  it.each([
    [[t("calculo", true), t("calculo")], false, 0],
    [[t("calculo", true), t("alegra")], false, 1],
    [[t("alegra", true), t("calculo")], false, 1],
    [[t("alegra", true), t("alegra")], true, 2],
    [[t("alegra", true)], true, 1],
    [[], false, 0],
  ])("%#", (tiendas, bloqueado, avisos) => {
    const r = resumirFuente(tiendas)
    expect(r.calculoBloqueado).toBe(bloqueado)
    expect(r.avisos).toHaveLength(avisos)
  })

  it("texto del aviso y del bloqueo, en usted", () => {
    expect(avisoTienda(t("alegra"))).toBe("Los precios de Luz Atlántica salen de Alegra Mar del Plata.")
    expect(MSG_CALCULO_SIN_USO).toMatch(/vuelva primero una tienda al cálculo/)
  })
})

describe("tocaElCalculo", () => {
  const coefs = new Map([["l1", "1.6000"]])
  const casos: [CambioPrecios[], boolean][] = [
    [[{ op: "ajusteProductos", alegraIds: ["1"], ajustes: [{ listaId: "l1", coeficiente: "2" }] }], true],
    [[{ op: "upsertOverride", listaId: "l1", tipo: "marca", marca: "acme", coeficiente: "2" }], true],
    [[{ op: "borrarOverride", overrideId: "o1" }], true],
    [[{ op: "setUmbrales", retencionPct: "30" }], true],
    [[{ op: "editarLista", listaId: "l1", coeficiente: "1.7" }], true],
    [[{ op: "editarLista", listaId: "l1", nombre: "Tarjeta", coeficiente: "1.6" }], false],
    [[{ op: "editarLista", listaId: "l1", activa: false }], false],
    [[{ op: "crearLista", nombre: "Nueva", coeficiente: "1.2" }], false],
    [[{ op: "setReferencia", listaId: "l1" }], false],
    [[{ op: "setCondicion", medioSlug: "transferencia", cuotas: null, listaId: "l1" }], false],
    [[{ op: "editarLista", listaId: "otra", coeficiente: "1.6" }], true],
  ]
  it.each(casos)("%j → %s", (cambios, esperado) => expect(tocaElCalculo(cambios, coefs)).toBe(esperado))
})

describe("nombreTienda", () => {
  const tenant = {
    id: "tenant-a",
    name: "Central Led",
    shopUrl: "https://central.cliente.example",
    shopInternalUrl: "",
    shopDestinosExtra: [{ etiqueta: "luz", url: "https://luz.cliente.example", marca: { nombre: "Luz Atlántica" } }],
  }
  it("principal = el tenant; secundaria = la marca de su sitio, o el host, o la cuenta", () => {
    expect(nombreTienda({ principal: true, cuentaNombre: "Iguazú", sitioOrigen: null }, tenant)).toBe("Central Led")
    expect(nombreTienda({ principal: false, cuentaNombre: "Mar del Plata", sitioOrigen: "https://luz.cliente.example" }, tenant)).toBe("Luz Atlántica")
    expect(nombreTienda({ principal: false, cuentaNombre: "Mar del Plata", sitioOrigen: "https://otra.cliente.example" }, tenant)).toBe("otra.cliente.example")
    expect(nombreTienda({ principal: false, cuentaNombre: "Mar del Plata", sitioOrigen: null }, tenant)).toBe("Mar del Plata")
  })
})
