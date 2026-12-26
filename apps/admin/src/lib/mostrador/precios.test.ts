import { describe, expect, it } from "vitest"
import type { ListasMostrador } from "./config"
import { armarPrecios } from "./precios"

// Ids y montos inventados.
const listas: ListasMostrador = {
  lista: { id: "1", nombre: "General" },
  transferencia_debito: { id: "2", nombre: "Dos" },
  efectivo: { id: "3", nombre: "Tres" },
  mayorista: { id: "4", nombre: "Cuatro" },
}
const p = (...precios: [string, number][]) => precios.map(([idPriceList, price]) => ({ idPriceList, price }))

describe("armarPrecios", () => {
  it("cada papel sale de su lista, con IVA y el porcentaje contra lista", () => {
    const r = armarPrecios(p(["4", 15000], ["2", 19580.42], ["1", 22377.62], ["3", 17902.1], ["9", 1]), listas, 21)
    expect(r).toEqual({
      sinIva: false,
      precios: {
        lista: 27076.92,
        transferenciaDebito: { monto: 23692.31, descuentoPct: 12.5 },
        efectivo: { monto: 21661.54, descuentoPct: 20 },
        mayorista: { monto: 18150, descuentoPct: 33 },
      },
    })
  })
  it("sin porcentaje si no es más barato que lista", () => {
    const r = armarPrecios(p(["1", 100], ["2", 100], ["3", 120]), listas, 0)
    expect(r.precios.transferenciaDebito).toEqual({ monto: 100, descuentoPct: null })
    expect(r.precios.efectivo).toEqual({ monto: 120, descuentoPct: null })
  })
  it("cero, negativo o ausente es null; sin precio de lista no hay porcentaje", () => {
    const r = armarPrecios(p(["1", 0], ["2", 100], ["3", -5]), listas, 21)
    expect(r.precios).toEqual({
      lista: null,
      transferenciaDebito: { monto: 121, descuentoPct: null },
      efectivo: null,
      mayorista: null,
    })
  })
  it("sin IVA conocido no se presenta ningún neto como final", () => {
    const r = armarPrecios(p(["1", 100], ["2", 90]), listas, null)
    expect(r).toEqual({ sinIva: true, precios: { lista: null, transferenciaDebito: null, efectivo: null, mayorista: null } })
  })
  it("IVA 0 declarado es válido", () => {
    expect(armarPrecios(p(["1", 100]), listas, 0)).toMatchObject({ sinIva: false, precios: { lista: 100 } })
  })
  it("una lista sin configurar queda en null", () => {
    const r = armarPrecios(p(["1", 100], ["2", 90]), { lista: listas.lista }, 0)
    expect(r.precios).toEqual({ lista: 100, transferenciaDebito: null, efectivo: null, mayorista: null })
  })
})
