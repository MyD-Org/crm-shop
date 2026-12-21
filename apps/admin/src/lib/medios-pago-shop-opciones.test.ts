import { describe, it, expect } from "vitest"
import {
  MSG_OPCIONES_INVALIDAS,
  MSG_SIN_OPCIONES,
  errorDeOpcionesResultantes,
  lineaEnLaTienda,
  filasDeFormas,
  ROTULO_FORMA,
  opcionesAplicables,
  OPCIONES_POR_MEDIO,
  validarOpciones,
  type OpcionCobro,
} from "@/lib/medios-pago-shop-opciones"

describe("validarOpciones", () => {
  it("acepta las conocidas y las devuelve en el orden canónico", () => {
    expect(validarOpciones(["cuenta_mp", "credito"])).toEqual({ ok: true, opciones: ["credito", "cuenta_mp"] })
    expect(validarOpciones([])).toEqual({ ok: true, opciones: [] })
  })

  it("rechaza valores desconocidos, repetidos o algo que no es un array", () => {
    for (const v of [["efectivo"], ["credito", "credito"], "credito", null, { credito: true }, [1]]) {
      expect(validarOpciones(v), JSON.stringify(v)).toEqual({ ok: false, error: MSG_OPCIONES_INVALIDAS })
    }
  })
})

describe("opcionesAplicables", () => {
  it("Mercado Pago cobra las tres", () => {
    expect(opcionesAplicables("mercadopago", ["credito", "debito", "cuenta_mp"])).toEqual(["credito", "debito", "cuenta_mp"])
  })

  it("Payway ignora la cuenta de Mercado Pago", () => {
    expect(opcionesAplicables("payway", ["credito", "debito", "cuenta_mp"])).toEqual(["credito", "debito"])
    expect(opcionesAplicables("payway", ["cuenta_mp"])).toEqual([])
  })

  it("Nave cobra crédito y débito (sin cuenta de Mercado Pago)", () => {
    expect(OPCIONES_POR_MEDIO.nave).toEqual(["credito", "debito"])
    expect(opcionesAplicables("nave", ["credito", "debito", "cuenta_mp"])).toEqual(["credito", "debito"])
  })
})

describe("errorDeOpcionesResultantes", () => {
  const mp = { slug: "mercadopago", activo: true, cobroOnline: true, opcionesCobro: ["debito"] }

  it("activo con cobro en línea y al menos una aplicable: válido", () => {
    expect(errorDeOpcionesResultantes(mp)).toBeNull()
  })

  it("activo con cobro en línea y ninguna aplicable: error en usted", () => {
    expect(errorDeOpcionesResultantes({ ...mp, opcionesCobro: [] })).toBe(MSG_SIN_OPCIONES)
    expect(errorDeOpcionesResultantes({ ...mp, slug: "payway", opcionesCobro: ["cuenta_mp"] })).toBe(MSG_SIN_OPCIONES)
  })

  it("inactivo o sin cobro en línea: no se exigen opciones", () => {
    expect(errorDeOpcionesResultantes({ ...mp, activo: false, opcionesCobro: [] })).toBeNull()
    expect(errorDeOpcionesResultantes({ ...mp, slug: "transferencia", cobroOnline: false, opcionesCobro: [] })).toBeNull()
  })
})

describe("lineaEnLaTienda", () => {
  const mp = { slug: "mercadopago", nombre: "Mercado Pago", activo: true }
  const payway = { slug: "payway", nombre: "Tarjeta de crédito o débito", activo: true }
  const transferencia = { slug: "transferencia", nombre: "Transferencia", activo: true }

  it("Mercado Pago se abre en una card por forma", () => {
    expect(lineaEnLaTienda(mp, [mp])).toBe("En la tienda: Tarjeta de débito · Tarjeta de crédito · Mercado Pago")
    expect(lineaEnLaTienda({ ...mp, opcionesCobro: ["credito", "cuenta_mp"] }, [])).toBe("En la tienda: Tarjeta de crédito · Mercado Pago")
  })

  it("Mercado Pago con lista propia de crédito en 1 pago separa el crédito en dos cards", () => {
    const conSplit = { ...mp, listaOnlineId: "L1", listasPorForma: [{ forma: "credito_1pago" as const, listaId: "L3" }] }
    expect(lineaEnLaTienda(conSplit, [])).toBe(
      "En la tienda: Tarjeta de débito · Crédito en 1 pago · Crédito en cuotas · Dinero en Mercado Pago",
    )
    // Misma lista que el crédito en cuotas: no hay split.
    const igual = { ...mp, listaOnlineId: "L1", listasPorForma: [{ forma: "credito_1pago" as const, listaId: "L1" }] }
    expect(lineaEnLaTienda(igual, [])).toBe("En la tienda: Tarjeta de débito · Tarjeta de crédito · Mercado Pago")
    // Sin crédito ofrecido, la fila de 1 pago no cuenta.
    expect(lineaEnLaTienda({ ...conSplit, opcionesCobro: ["debito", "cuenta_mp"] }, [])).toBe("En la tienda: Tarjeta de débito · Mercado Pago")
  })

  it("Payway no se muestra si Mercado Pago cobra las tarjetas", () => {
    expect(lineaEnLaTienda(payway, [payway, mp])).toBe("No se muestra en la tienda: las tarjetas las cobra Mercado Pago.")
  })

  it("Payway aporta lo que Mercado Pago no ofrece, o todo si está apagado", () => {
    const mpSinDebito = { ...mp, opcionesCobro: ["credito", "cuenta_mp"] as OpcionCobro[] }
    expect(lineaEnLaTienda(payway, [payway, mpSinDebito])).toBe("En la tienda: Tarjeta de débito")
    expect(lineaEnLaTienda(payway, [payway, { ...mp, activo: false }])).toBe("En la tienda: Tarjeta de débito · Tarjeta de crédito")
  })

  it("los demás medios, con su nombre; inactivo, nada", () => {
    expect(lineaEnLaTienda(transferencia, [])).toBe("En la tienda: Transferencia")
    // Nave muestra UNA card con el nombre del medio (el comprador elige tarjeta, QR o MODO en Nave).
    const nave = { slug: "nave", nombre: "Tarjeta, QR o MODO - Nave", activo: true }
    expect(lineaEnLaTienda(nave, [nave])).toBe("En la tienda: Tarjeta, QR o MODO - Nave")
    expect(lineaEnLaTienda({ ...transferencia, activo: false }, [])).toBeNull()
  })
})

describe("filasDeFormas", () => {
  it("Mercado Pago: el crédito tiene dos listas, primero 1 pago y después cuotas", () => {
    expect(filasDeFormas("mercadopago")).toEqual([
      { opcion: "credito", formas: ["credito_1pago", "credito"] },
      { opcion: "debito", formas: ["debito"] },
      { opcion: "cuenta_mp", formas: ["cuenta_mp"] },
    ])
  })

  it("Payway: una lista por forma, sin crédito en 1 pago", () => {
    expect(filasDeFormas("payway")).toEqual([
      { opcion: "credito", formas: ["credito"] },
      { opcion: "debito", formas: ["debito"] },
    ])
  })

  it("rótulos de las formas de precio", () => {
    expect(ROTULO_FORMA).toEqual({
      credito: "Tarjeta de crédito en cuotas",
      credito_1pago: "Tarjeta de crédito en 1 pago",
      debito: "Tarjeta de débito",
      cuenta_mp: "Cuenta de Mercado Pago",
    })
  })
})
