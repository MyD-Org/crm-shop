import { describe, it, expect } from "vitest"
import type { MedioPagoConAvisos } from "@/lib/medios-pago-shop-repo"
import {
  aplicarMedioGuardado,
  cambiosDeCuotas,
  cambiosDeListasPorForma,
  mapearListasDeFormas,
  hayPrecioDistinto,
  pestanaDeError,
  LISTA_POR_DEFECTO,
  LISTA_IGUAL_QUE_EL_MEDIO,
  listasPorFormaDesdeDto,
  listasPorFormaDelEditor,
  listasEfectivasDelEditor,
  cuerpoDeOpciones,
  cuerpoDePrecios,
  validarFilasCuotas,
} from "@/lib/medios-pago-shop-form"

const medio = (slug: string, extra: Partial<MedioPagoConAvisos> = {}): MedioPagoConAvisos => ({
  slug,
  nombre: slug,
  instrucciones: "",
  activo: true,
  aplicaRetiro: true,
  aplicaEnvio: true,
  cobroOnline: false,
  orden: 0,
  listaOnlineId: null,
  listaOnlineNombre: null,
  listaOnlineActiva: false,
  condicionesCuotas: [],
  destacarEnCatalogo: false,
  mostrarEnFicha: false,
  audiencia: "publico",
  chips: [],
  opcionesCobro: ["credito", "debito", "cuenta_mp"],
  listasPorForma: [],
  avisos: [],
  ...extra,
})

describe("cuerpoDePrecios", () => {
  it("viaja sólo el destacado y la ficha (la lista se enlaza por Precios online)", () => {
    expect(cuerpoDePrecios({ destacarEnCatalogo: true, mostrarEnFicha: true })).toEqual({
      destacarEnCatalogo: true,
      mostrarEnFicha: true,
    })
  })
})

describe("aplicarMedioGuardado", () => {
  it("destacar otro medio desmarca al anterior en la lista local", () => {
    const antes = [medio("aa", { destacarEnCatalogo: true }), medio("bb")]
    const despues = aplicarMedioGuardado(antes, medio("bb", { destacarEnCatalogo: true }))
    expect(despues.map((m) => [m.slug, m.destacarEnCatalogo])).toEqual([
      ["aa", false],
      ["bb", true],
    ])
  })

  it("prender 'Mostrar en ficha' en varios no desmarca a los demás", () => {
    let lista = [medio("aa"), medio("bb"), medio("cc")]
    lista = aplicarMedioGuardado(lista, medio("aa", { mostrarEnFicha: true }))
    lista = aplicarMedioGuardado(lista, medio("bb", { mostrarEnFicha: true }))
    expect(lista.map((m) => m.mostrarEnFicha)).toEqual([true, true, false])
  })

  it("un medio nuevo se agrega y la lista queda por orden", () => {
    const lista = aplicarMedioGuardado([medio("aa", { orden: 1 })], medio("bb", { orden: 0 }))
    expect(lista.map((m) => m.slug)).toEqual(["bb", "aa"])
  })

  it("guardar un medio no destacado no toca al destacado de otro", () => {
    const lista = aplicarMedioGuardado([medio("aa", { destacarEnCatalogo: true }), medio("bb")], medio("bb", { nombre: "Otro" }))
    expect(lista[0].destacarEnCatalogo).toBe(true)
  })
})

describe("cuotas sin interés del medio", () => {
  const LISTA_A = "5b0c0a7e-1d6e-4c1b-8e2a-6c1f4d9a0b11"
  const LISTA_B = "5b0c0a7e-1d6e-4c1b-8e2a-6c1f4d9a0b22"

  it("validarFilasCuotas acepta cantidades enteras de 2 a 24, con lista y sin repetir", () => {
    expect(
      validarFilasCuotas([
        { cuotas: "6", listaId: LISTA_B },
        { cuotas: " 3 ", listaId: LISTA_A },
      ]),
    ).toEqual({
      ok: true,
      filas: [
        { cuotas: 3, listaId: LISTA_A, montoMinimo: null, marcas: null },
        { cuotas: 6, listaId: LISTA_B, montoMinimo: null, marcas: null },
      ],
    })
    expect(validarFilasCuotas([])).toEqual({ ok: true, filas: [] })
  })

  it("validarFilasCuotas: el mínimo 'Desde $' es opcional, >= 0 y se normaliza a dos decimales", () => {
    const r = validarFilasCuotas([
      { cuotas: "3", listaId: LISTA_A, montoMinimo: "" },
      { cuotas: "6", listaId: LISTA_A, montoMinimo: " 60000 " },
      { cuotas: "9", listaId: LISTA_A, montoMinimo: "80000,5" },
      { cuotas: "12", listaId: LISTA_A, montoMinimo: "0" },
    ])
    expect(r).toEqual({
      ok: true,
      filas: [
        { cuotas: 3, listaId: LISTA_A, montoMinimo: null, marcas: null },
        { cuotas: 6, listaId: LISTA_A, montoMinimo: "60000.00", marcas: null },
        { cuotas: 9, listaId: LISTA_A, montoMinimo: "80000.50", marcas: null },
        { cuotas: 12, listaId: LISTA_A, montoMinimo: "0.00", marcas: null },
      ],
    })
  })

  it("rechaza un mínimo negativo o que no es un número, en usted", () => {
    for (const montoMinimo of ["-1", "abc", "10.123", "1.000,50", "1e5"]) {
      expect(validarFilasCuotas([{ cuotas: "3", listaId: LISTA_A, montoMinimo }])).toEqual({
        ok: false,
        error: "Indique un monto válido, igual o mayor que cero, o deje 'Desde $' vacío.",
      })
    }
  })

  it("rechaza cantidades fuera de rango o no enteras, en usted", () => {
    for (const cuotas of ["", "1", "25", "3,5", "abc", "-3"]) {
      const r = validarFilasCuotas([{ cuotas, listaId: LISTA_A }])
      expect(r).toEqual({ ok: false, error: "Indique una cantidad de cuotas entera, de 2 a 24." })
    }
  })

  it("rechaza repetidas y filas sin lista", () => {
    expect(
      validarFilasCuotas([
        { cuotas: "3", listaId: LISTA_A },
        { cuotas: "3", listaId: LISTA_B },
      ]),
    ).toEqual({ ok: false, error: "No puede repetir la cantidad de cuotas: 3." })
    expect(validarFilasCuotas([{ cuotas: "3", listaId: "" }])).toEqual({
      ok: false,
      error: "Seleccione la lista de precios de cada cantidad de cuotas.",
    })
  })

  it("cambiosDeCuotas: alta, cambio de lista y baja; lo igual no genera cambio", () => {
    const actuales = [
      { cuotas: 3, listaId: LISTA_A, montoMinimo: null, marcas: null },
      { cuotas: 6, listaId: LISTA_A, montoMinimo: null, marcas: null },
      { cuotas: 9, listaId: LISTA_A, montoMinimo: null, marcas: null },
    ]
    const deseadas = [
      { cuotas: 3, listaId: LISTA_A, montoMinimo: null, marcas: null },
      { cuotas: 6, listaId: LISTA_B, montoMinimo: null, marcas: null },
      { cuotas: 12, listaId: LISTA_B, montoMinimo: null, marcas: null },
    ]
    expect(cambiosDeCuotas("mercadopago", actuales, deseadas)).toEqual([
      { op: "setCondicion", medioSlug: "mercadopago", cuotas: 6, listaId: LISTA_B, montoMinimo: null, marcas: null },
      { op: "setCondicion", medioSlug: "mercadopago", cuotas: 12, listaId: LISTA_B, montoMinimo: null, marcas: null },
      { op: "setCondicion", medioSlug: "mercadopago", cuotas: 9, listaId: null },
    ])
    expect(cambiosDeCuotas("mercadopago", actuales, actuales)).toEqual([])
  })

  it("cambiosDeCuotas: cambiar solo el mínimo genera un cambio; quitarlo también", () => {
    const base = [{ cuotas: 6, listaId: LISTA_A, montoMinimo: "50000.00", marcas: null }]
    expect(cambiosDeCuotas("mercadopago", base, [{ cuotas: 6, listaId: LISTA_A, montoMinimo: "80000.00", marcas: null }])).toEqual([
      { op: "setCondicion", medioSlug: "mercadopago", cuotas: 6, listaId: LISTA_A, montoMinimo: "80000.00", marcas: null },
    ])
    expect(cambiosDeCuotas("mercadopago", base, [{ cuotas: 6, listaId: LISTA_A, montoMinimo: null, marcas: null }])).toEqual([
      { op: "setCondicion", medioSlug: "mercadopago", cuotas: 6, listaId: LISTA_A, montoMinimo: null, marcas: null },
    ])
  })

  it("validarFilasCuotas: tarjetas 'Todas' (null) o elegidas; 'Elegir' sin ninguna es un error en usted", () => {
    expect(
      validarFilasCuotas([
        { cuotas: "3", listaId: LISTA_A, marcas: null },
        { cuotas: "6", listaId: LISTA_A, marcas: ["mastercard", "visa"] },
      ]),
    ).toEqual({
      ok: true,
      filas: [
        { cuotas: 3, listaId: LISTA_A, montoMinimo: null, marcas: null },
        { cuotas: 6, listaId: LISTA_A, montoMinimo: null, marcas: ["visa", "mastercard"] },
      ],
    })
    expect(validarFilasCuotas([{ cuotas: "6", listaId: LISTA_A, marcas: [] }])).toEqual({
      ok: false,
      error: "Seleccione al menos una tarjeta o elija todas.",
    })
  })

  it("cambiosDeCuotas: cambiar solo las tarjetas genera un cambio, sin importar el orden; todo cambio lleva las marcas", () => {
    const base = [{ cuotas: 6, listaId: LISTA_A, montoMinimo: "50000.00", marcas: ["visa", "mastercard"] }]
    expect(cambiosDeCuotas("mercadopago", base, [{ ...base[0], marcas: ["mastercard", "visa"] }])).toEqual([])
    expect(cambiosDeCuotas("mercadopago", base, [{ ...base[0], marcas: ["visa"] }])).toEqual([
      { op: "setCondicion", medioSlug: "mercadopago", cuotas: 6, listaId: LISTA_A, montoMinimo: "50000.00", marcas: ["visa"] },
    ])
    expect(cambiosDeCuotas("mercadopago", base, [{ ...base[0], marcas: null }])).toEqual([
      { op: "setCondicion", medioSlug: "mercadopago", cuotas: 6, listaId: LISTA_A, montoMinimo: "50000.00", marcas: null },
    ])
    // Cambiar el mínimo no borra las tarjetas elegidas.
    expect(cambiosDeCuotas("mercadopago", base, [{ ...base[0], montoMinimo: null }])).toEqual([
      { op: "setCondicion", medioSlug: "mercadopago", cuotas: 6, listaId: LISTA_A, montoMinimo: null, marcas: ["visa", "mastercard"] },
    ])
  })
})

describe("cuerpoDeOpciones", () => {
  it("sin cambios no manda el campo (aunque el orden sea otro)", () => {
    expect(cuerpoDeOpciones(["debito", "credito"], ["credito", "debito"])).toEqual({})
  })

  it("con cambios manda la lista completa en orden canónico", () => {
    expect(cuerpoDeOpciones(["cuenta_mp", "credito"], ["credito", "debito", "cuenta_mp"])).toEqual({
      opcionesCobro: ["credito", "cuenta_mp"],
    })
    expect(cuerpoDeOpciones([], ["debito"])).toEqual({ opcionesCobro: [] })
  })
})

describe("cambiosDeListasPorForma", () => {
  const B = "00000000-0000-4000-8000-00000000000b"
  const C = "00000000-0000-4000-8000-00000000000c"

  it("sin cambios no genera nada, y 'igual que el medio' equivale a ausente", () => {
    expect(cambiosDeListasPorForma("mercadopago", { debito: B }, { debito: B })).toEqual([])
    expect(cambiosDeListasPorForma("mercadopago", {}, { debito: LISTA_IGUAL_QUE_EL_MEDIO })).toEqual([])
  })

  it("alta y cambio llevan la forma y cuotas null; la baja va al final con listaId null", () => {
    const cambios = cambiosDeListasPorForma("payway", { credito: B, debito: B }, { credito: LISTA_IGUAL_QUE_EL_MEDIO, debito: C })
    expect(cambios).toEqual([
      { op: "setCondicion", medioSlug: "payway", cuotas: null, forma: "debito", listaId: C },
      { op: "setCondicion", medioSlug: "payway", cuotas: null, forma: "credito", listaId: null },
    ])
  })

  it("credito_1pago (0118) también genera alta y baja", () => {
    expect(cambiosDeListasPorForma("mercadopago", {}, { credito_1pago: B })).toEqual([
      { op: "setCondicion", medioSlug: "mercadopago", cuotas: null, forma: "credito_1pago", listaId: B },
    ])
    expect(cambiosDeListasPorForma("mercadopago", { credito_1pago: B }, {})).toEqual([
      { op: "setCondicion", medioSlug: "mercadopago", cuotas: null, forma: "credito_1pago", listaId: null },
    ])
    expect(listasPorFormaDesdeDto([{ forma: "credito_1pago", listaId: C }])).toEqual({ credito_1pago: C })
  })

  it("listasPorFormaDesdeDto arma el estado inicial", () => {
    expect(listasPorFormaDesdeDto([{ forma: "debito", listaId: B }])).toEqual({ debito: B })
  })
})

describe("mapearListasDeFormas", () => {
  const REF = "00000000-0000-4000-8000-0000000000aa"
  const B = "00000000-0000-4000-8000-00000000000b"
  const C = "00000000-0000-4000-8000-00000000000c"
  const formas = ["credito", "debito", "cuenta_mp"] as const
  const todas = ["credito", "debito", "cuenta_mp"] as const

  it("la lista del medio es la de crédito; las otras formas sólo llevan fila si difieren", () => {
    expect(
      mapearListasDeFormas({ formas, ofrecidas: todas, listaDeForma: { credito: B, debito: B, cuenta_mp: C }, referenciaId: REF }),
    ).toEqual({ listaOnlineId: B, listasPorForma: { cuenta_mp: C } })
  })

  it("si el crédito usa la de referencia, el medio queda sin lista (por defecto) y las demás llevan fila", () => {
    expect(
      mapearListasDeFormas({ formas, ofrecidas: todas, listaDeForma: { credito: REF, debito: B, cuenta_mp: REF }, referenciaId: REF }),
    ).toEqual({ listaOnlineId: LISTA_POR_DEFECTO, listasPorForma: { debito: B } })
  })

  it("sin crédito ofrecido, el medio toma la primera forma ofrecida en orden", () => {
    expect(
      mapearListasDeFormas({ formas, ofrecidas: ["cuenta_mp", "debito"], listaDeForma: { credito: C, debito: B, cuenta_mp: REF }, referenciaId: REF }),
    ).toEqual({ listaOnlineId: B, listasPorForma: { cuenta_mp: REF } })
  })

  it("las formas no ofrecidas no dejan fila (se borra la que hubiera)", () => {
    expect(
      mapearListasDeFormas({ formas, ofrecidas: ["credito"], listaDeForma: { credito: B, debito: C, cuenta_mp: C }, referenciaId: REF }),
    ).toEqual({ listaOnlineId: B, listasPorForma: {} })
  })

  it("todas en la referencia: sin lista del medio ni filas", () => {
    expect(
      mapearListasDeFormas({ formas, ofrecidas: todas, listaDeForma: { credito: REF, debito: REF, cuenta_mp: REF }, referenciaId: REF }),
    ).toEqual({ listaOnlineId: LISTA_POR_DEFECTO, listasPorForma: {} })
  })

  it("sin lista de referencia definida, LISTA_POR_DEFECTO hace de referencia", () => {
    expect(
      mapearListasDeFormas({ formas: ["credito", "debito"], ofrecidas: ["credito", "debito"], listaDeForma: { credito: LISTA_POR_DEFECTO, debito: B }, referenciaId: null }),
    ).toEqual({ listaOnlineId: LISTA_POR_DEFECTO, listasPorForma: { debito: B } })
  })

  it("sin ninguna forma ofrecida conserva la lista de la primera forma", () => {
    expect(
      mapearListasDeFormas({ formas, ofrecidas: [], listaDeForma: { credito: B, debito: C }, referenciaId: REF }),
    ).toEqual({ listaOnlineId: B, listasPorForma: {} })
  })

  describe("crédito en 1 pago (0118)", () => {
    it("lleva fila solo si su lista difiere de la de crédito en cuotas (la base del medio)", () => {
      expect(
        mapearListasDeFormas({ formas, ofrecidas: todas, listaDeForma: { credito: B, credito_1pago: C, debito: B, cuenta_mp: B }, referenciaId: REF }),
      ).toEqual({ listaOnlineId: B, listasPorForma: { credito_1pago: C } })
    })

    it("igual a la de crédito en cuotas, o 'igual que crédito en cuotas', no deja fila", () => {
      expect(
        mapearListasDeFormas({ formas, ofrecidas: todas, listaDeForma: { credito: B, credito_1pago: B, debito: B, cuenta_mp: B }, referenciaId: REF }),
      ).toEqual({ listaOnlineId: B, listasPorForma: {} })
      expect(
        mapearListasDeFormas({
          formas,
          ofrecidas: todas,
          listaDeForma: { credito: B, credito_1pago: LISTA_IGUAL_QUE_EL_MEDIO, debito: B, cuenta_mp: B },
          referenciaId: REF,
        }),
      ).toEqual({ listaOnlineId: B, listasPorForma: {} })
    })

    it("la lista de referencia cuenta como lista propia si difiere de la de cuotas", () => {
      expect(
        mapearListasDeFormas({ formas, ofrecidas: todas, listaDeForma: { credito: B, credito_1pago: LISTA_POR_DEFECTO, debito: B, cuenta_mp: B }, referenciaId: REF }),
      ).toEqual({ listaOnlineId: B, listasPorForma: { credito_1pago: REF } })
    })

    it("sin crédito ofrecido no deja fila", () => {
      expect(
        mapearListasDeFormas({ formas, ofrecidas: ["debito"], listaDeForma: { credito: B, credito_1pago: C, debito: B, cuenta_mp: B }, referenciaId: REF }),
      ).toEqual({ listaOnlineId: B, listasPorForma: {} })
    })

    it("medio viejo (sin fila de 1 pago): guardar sin cambios no genera cambios", () => {
      const m = mapearListasDeFormas({ formas, ofrecidas: todas, listaDeForma: { credito: B, debito: C, cuenta_mp: B }, referenciaId: REF })
      expect(cambiosDeListasPorForma("mercadopago", { debito: C }, m.listasPorForma)).toEqual([])
    })

    it("si se iguala a la de cuotas, se borra la fila existente", () => {
      const m = mapearListasDeFormas({ formas, ofrecidas: todas, listaDeForma: { credito: B, credito_1pago: B, debito: B, cuenta_mp: B }, referenciaId: REF })
      expect(cambiosDeListasPorForma("mercadopago", { credito_1pago: C }, m.listasPorForma)).toEqual([
        { op: "setCondicion", medioSlug: "mercadopago", cuotas: null, forma: "credito_1pago", listaId: null },
      ])
    })
  })

  it("el resultado alimenta cambiosDeListasPorForma: borra la fila que ya no hace falta", () => {
    const m = mapearListasDeFormas({ formas, ofrecidas: ["credito", "debito"], listaDeForma: { credito: B, debito: B }, referenciaId: REF })
    expect(cambiosDeListasPorForma("mercadopago", { debito: C }, m.listasPorForma)).toEqual([
      { op: "setCondicion", medioSlug: "mercadopago", cuotas: null, forma: "debito", listaId: null },
    ])
  })
})

describe("hayPrecioDistinto", () => {
  it("es falso si todas las listas son la de referencia", () => {
    expect(hayPrecioDistinto(["r", "r", LISTA_POR_DEFECTO], "r")).toBe(false)
    expect(hayPrecioDistinto([], "r")).toBe(false)
  })
  it("es verdadero si alguna difiere", () => {
    expect(hayPrecioDistinto(["r", "b"], "r")).toBe(true)
  })
})

describe("pestanaDeError", () => {
  it("lleva a la pestaña del primer campo con error", () => {
    expect(pestanaDeError({ nombre: "x" })).toBe("general")
    expect(pestanaDeError({ listaOnlineId: "x", cuotas: "y" })).toBe("precios")
    expect(pestanaDeError({ cuotas: "y" })).toBe("cuotas")
    expect(pestanaDeError({ general: "z" })).toBeNull()
  })
})

describe("listasPorFormaDelEditor (crédito en 1 pago, 0118)", () => {
  const mpCon = (listasPorForma: MedioPagoConAvisos["listasPorForma"]) =>
    medio("mercadopago", { cobroOnline: true, listaOnlineId: "L1", listasPorForma })

  it("Mercado Pago: cada forma con su lista o la del medio; 1 pago igual que cuotas si no tiene fila", () => {
    expect(listasPorFormaDelEditor(mpCon([{ forma: "debito", listaId: "L2", listaNombre: "L2", listaActiva: true }]), "REF")).toEqual({
      credito: "L1",
      credito_1pago: LISTA_IGUAL_QUE_EL_MEDIO,
      debito: "L2",
      cuenta_mp: "L1",
    })
  })

  it("Mercado Pago: la fila de 1 pago guardada se carga en el editor", () => {
    expect(listasPorFormaDelEditor(mpCon([{ forma: "credito_1pago", listaId: "L3", listaNombre: "L3", listaActiva: true }]), "REF").credito_1pago).toBe("L3")
  })

  it("Payway no tiene crédito en 1 pago", () => {
    const pw = medio("payway", { cobroOnline: true, listaOnlineId: null, opcionesCobro: ["credito", "debito"] })
    expect(listasPorFormaDelEditor(pw, "REF")).toEqual({ credito: "REF", debito: "REF" })
  })

  it("guardar Mercado Pago sin tocar nada no borra la fila de crédito en 1 pago", () => {
    const m = mpCon([{ forma: "credito_1pago", listaId: "L3", listaNombre: "L3", listaActiva: true }])
    const mapeo = mapearListasDeFormas({
      formas: ["credito", "debito", "cuenta_mp"],
      ofrecidas: ["credito", "debito", "cuenta_mp"],
      listaDeForma: listasPorFormaDelEditor(m, "REF"),
      referenciaId: "REF",
    })
    expect(mapeo.listaOnlineId).toBe("L1")
    expect(cambiosDeListasPorForma("mercadopago", listasPorFormaDesdeDto(m.listasPorForma), mapeo.listasPorForma)).toEqual([])
  })

  it("1 pago igual que cuotas (o la misma lista) borra la fila propia", () => {
    const m = mpCon([{ forma: "credito_1pago", listaId: "L3", listaNombre: "L3", listaActiva: true }])
    for (const v of [LISTA_IGUAL_QUE_EL_MEDIO, "L1"]) {
      const mapeo = mapearListasDeFormas({
        formas: ["credito", "debito", "cuenta_mp"],
        ofrecidas: ["credito", "debito", "cuenta_mp"],
        listaDeForma: { ...listasPorFormaDelEditor(m, "REF"), credito_1pago: v },
        referenciaId: "REF",
      })
      expect(cambiosDeListasPorForma("mercadopago", listasPorFormaDesdeDto(m.listasPorForma), mapeo.listasPorForma)).toEqual([
        { op: "setCondicion", medioSlug: "mercadopago", cuotas: null, forma: "credito_1pago", listaId: null },
      ])
    }
  })
})

describe("listasEfectivasDelEditor", () => {
  it("las formas ofrecidas; el crédito en 1 pago solo si tiene lista propia y el crédito se ofrece", () => {
    const listas = { credito: "L1", credito_1pago: "L3", debito: "L2", cuenta_mp: "L1" }
    expect(listasEfectivasDelEditor("mercadopago", ["credito", "debito", "cuenta_mp"], listas)).toEqual(["L1", "L3", "L2", "L1"])
    expect(listasEfectivasDelEditor("mercadopago", ["debito"], listas)).toEqual(["L2"])
    expect(
      listasEfectivasDelEditor("mercadopago", ["credito"], { ...listas, credito_1pago: LISTA_IGUAL_QUE_EL_MEDIO }),
    ).toEqual(["L1"])
  })

  it("Payway ignora el crédito en 1 pago", () => {
    expect(listasEfectivasDelEditor("payway", ["credito", "debito"], { credito: "L1", credito_1pago: "L3", debito: "L2" })).toEqual([
      "L1",
      "L2",
    ])
  })
})
