import { describe, it, expect } from "vitest"
import { decimalCanonico, validarCambios, MSG_COEF, MSG_MARCAS_VACIAS, MSG_NOMBRE, MSG_SIN_CAMBIOS, MAX_CAMBIOS, MAX_PRODUCTOS_LOTE } from "./precios-online-cambios"

// B.8: validación de los cambios de precios online. Datos inventados.

const ID = "11111111-1111-4111-8111-111111111111"
const CAT = "22222222-2222-4222-8222-222222222222"

describe("decimalCanonico", () => {
  it("normaliza a los decimales pedidos", () => {
    expect(decimalCanonico(1.5, 4)).toBe("1.5000")
    expect(decimalCanonico("1.25", 4)).toBe("1.2500")
    expect(decimalCanonico("1", 4)).toBe("1.0000")
    expect(decimalCanonico("1.50000", 4)).toBe("1.5000")
  })
  it("rechaza lo que no es decimal o tiene más de 4 decimales significativos", () => {
    for (const v of ["", "abc", "1,5", "-1", null, undefined, Number.NaN, Number.POSITIVE_INFINITY, "1.23456", {}]) {
      expect(decimalCanonico(v, 4), String(v)).toBeNull()
    }
  })
})

describe("validarCambios: coeficiente", () => {
  const crear = (coeficiente: unknown) => validarCambios([{ op: "crearLista", nombre: "Lista A", coeficiente }])

  it("acepta 1 y más", () => {
    expect(crear(1)).toMatchObject({ ok: true, cambios: [{ op: "crearLista", nombre: "Lista A", coeficiente: "1.0000" }] })
    expect(crear("1.6")).toMatchObject({ ok: true })
  })
  it.each([0.99, "0.5", 0, -2, "", "abc", null, Number.NaN])("rechaza %s con 'mayor o igual a 1'", (v) => {
    expect(crear(v)).toEqual({ ok: false, campo: "cambios[0].coeficiente", error: MSG_COEF })
    expect(MSG_COEF).toBe("El coeficiente debe ser mayor o igual a 1.")
  })
  it("rechaza demasiados decimales y coeficientes absurdos", () => {
    expect(crear("1.23456")).toMatchObject({ ok: false, error: "El coeficiente admite hasta 4 decimales." })
    expect(crear(1000)).toMatchObject({ ok: false })
  })
})

describe("validarCambios: forma", () => {
  it("rechaza vacío, no arreglo y demasiados cambios", () => {
    expect(validarCambios([])).toEqual({ ok: false, campo: "cambios", error: MSG_SIN_CAMBIOS })
    expect(validarCambios({})).toMatchObject({ ok: false })
    expect(validarCambios(Array.from({ length: MAX_CAMBIOS + 1 }, () => ({ op: "setReferencia", listaId: ID })))).toMatchObject({ ok: false })
  })
  it("rechaza op desconocida y la op interna restaurarLista", () => {
    expect(validarCambios([{ op: "x" }])).toMatchObject({ ok: false })
    expect(validarCambios([{ op: "restaurarLista", lista: {}, overrides: [] }])).toMatchObject({ ok: false })
  })
  it("exige nombre", () => {
    expect(validarCambios([{ op: "crearLista", nombre: "  ", coeficiente: 1.5 }])).toMatchObject({ ok: false, error: MSG_NOMBRE })
  })
  it("editarLista exige al menos un campo y uuid", () => {
    expect(validarCambios([{ op: "editarLista", listaId: ID }])).toMatchObject({ ok: false })
    expect(validarCambios([{ op: "editarLista", listaId: "no-uuid", activa: false }])).toMatchObject({ ok: false })
    expect(validarCambios([{ op: "editarLista", listaId: ID, activa: false, coeficiente: "1.2" }])).toMatchObject({
      ok: true,
      cambios: [{ op: "editarLista", listaId: ID, activa: false, coeficiente: "1.2000" }],
    })
  })
})

describe("validarCambios: overrides", () => {
  it("marca o categoría, excluyentes, y la marca se normaliza", () => {
    expect(validarCambios([{ op: "upsertOverride", listaId: ID, tipo: "marca", marca: "  Marca X ", coeficiente: 1.5 }])).toMatchObject({
      ok: true,
      cambios: [{ op: "upsertOverride", tipo: "marca", marca: "marca x", coeficiente: "1.5000" }],
    })
    expect(validarCambios([{ op: "upsertOverride", listaId: ID, tipo: "categoria", categoriaId: CAT, coeficiente: 1.3 }])).toMatchObject({ ok: true })
    // Una marca con categoriaId (o al revés) no se mezcla: se descarta lo que no corresponde al tipo.
    const r = validarCambios([{ op: "upsertOverride", listaId: ID, tipo: "marca", marca: "x", categoriaId: CAT, coeficiente: 1.5 }])
    expect(r.ok && (r.cambios[0] as Record<string, unknown>).categoriaId).toBeFalsy()
    expect(validarCambios([{ op: "upsertOverride", listaId: ID, tipo: "marca", marca: "  ", coeficiente: 1.5 }])).toMatchObject({ ok: false })
    expect(validarCambios([{ op: "upsertOverride", listaId: ID, tipo: "categoria", coeficiente: 1.5 }])).toMatchObject({ ok: false })
    expect(validarCambios([{ op: "upsertOverride", listaId: ID, tipo: "otro", coeficiente: 1.5 }])).toMatchObject({ ok: false })
    expect(validarCambios([{ op: "upsertOverride", listaId: ID, tipo: "producto", alegraId: " 123 ", coeficiente: 1.1 }])).toMatchObject({
      ok: true,
      cambios: [{ op: "upsertOverride", tipo: "producto", alegraId: "123", coeficiente: "1.1000" }],
    })
    expect(validarCambios([{ op: "upsertOverride", listaId: ID, tipo: "producto", alegraId: "  ", coeficiente: 1.1 }])).toMatchObject({ ok: false })
    expect(validarCambios([{ op: "upsertOverride", listaId: ID, tipo: "producto", coeficiente: 1.1 }])).toMatchObject({ ok: false })
    expect(validarCambios([{ op: "upsertOverride", listaId: ID, tipo: "marca", marca: "x", coeficiente: 0.9 }])).toMatchObject({
      ok: false,
      error: MSG_COEF,
    })
  })
})

describe("validarCambios: umbrales", () => {
  it("> 0, hasta 2 decimales; al menos uno", () => {
    expect(validarCambios([{ op: "setUmbrales", confirmacionPct: 15, retencionPct: "7.5" }])).toMatchObject({
      ok: true,
      cambios: [{ op: "setUmbrales", confirmacionPct: "15.00", retencionPct: "7.50" }],
    })
    expect(validarCambios([{ op: "setUmbrales" }])).toMatchObject({ ok: false })
    expect(validarCambios([{ op: "setUmbrales", retencionPct: 0 }])).toMatchObject({ ok: false })
    expect(validarCambios([{ op: "setUmbrales", retencionPct: -5 }])).toMatchObject({ ok: false })
  })
})

describe("validarCambios: monto mínimo de cuotas", () => {
  const cond = (extra: Record<string, unknown>) => [{ op: "setCondicion", medioSlug: "tarjeta", listaId: ID, ...extra }]

  it("acepta un mínimo en filas de cuotas y lo normaliza a dos decimales", () => {
    expect(validarCambios(cond({ cuotas: 6, montoMinimo: "60000" }))).toMatchObject({
      ok: true,
      cambios: [{ cuotas: 6, montoMinimo: "60000.00" }],
    })
    expect(validarCambios(cond({ cuotas: 6, montoMinimo: 80000.5 }))).toMatchObject({
      ok: true,
      cambios: [{ montoMinimo: "80000.50" }],
    })
    expect(validarCambios(cond({ cuotas: 6, montoMinimo: 0 }))).toMatchObject({ ok: true, cambios: [{ montoMinimo: "0.00" }] })
  })

  it("ausente o null = sin mínimo", () => {
    expect(validarCambios(cond({ cuotas: 6 }))).toMatchObject({ ok: true, cambios: [{ montoMinimo: null }] })
    expect(validarCambios(cond({ cuotas: 6, montoMinimo: null }))).toMatchObject({ ok: true, cambios: [{ montoMinimo: null }] })
  })

  it("rechaza negativo, no numérico, más de dos decimales y mínimo en pago único", () => {
    for (const m of [-1, "-5", "abc", "10.123", NaN, Infinity, {}]) {
      expect(validarCambios(cond({ cuotas: 6, montoMinimo: m }))).toMatchObject({ ok: false })
    }
    expect(validarCambios(cond({ cuotas: null, montoMinimo: "1000" }))).toMatchObject({ ok: false })
    expect(validarCambios(cond({ montoMinimo: "1000" }))).toMatchObject({ ok: false })
  })

  it("una baja (listaId null) ignora el mínimo", () => {
    expect(
      validarCambios([{ op: "setCondicion", medioSlug: "tarjeta", cuotas: 6, listaId: null, montoMinimo: "1000" }]),
    ).toMatchObject({ ok: true, cambios: [{ listaId: null, montoMinimo: null }] })
  })
})

describe("validarCambios: marcas de tarjeta por condición", () => {
  const cond = (extra: Record<string, unknown>) => [{ op: "setCondicion", medioSlug: "tarjeta", listaId: ID, ...extra }]

  it("acepta marcas válidas en filas de cuotas y las devuelve en el orden de la lista", () => {
    expect(validarCambios(cond({ cuotas: 6, marcas: ["mastercard", "visa"] }))).toMatchObject({
      ok: true,
      cambios: [{ cuotas: 6, marcas: ["visa", "mastercard"] }],
    })
  })

  it("ausente o null = todas las tarjetas", () => {
    expect(validarCambios(cond({ cuotas: 6 }))).toMatchObject({ ok: true, cambios: [{ marcas: null }] })
    expect(validarCambios(cond({ cuotas: 6, marcas: null }))).toMatchObject({ ok: true, cambios: [{ marcas: null }] })
  })

  it("rechaza vacío, ids desconocidos, duplicados y no arreglos", () => {
    for (const m of [[], ["Visa"], ["maestro"], ["visa", "visa"], "visa", [1], {}]) {
      expect(validarCambios(cond({ cuotas: 6, marcas: m }))).toMatchObject({ ok: false, campo: "cambios[0].marcas" })
    }
    expect(validarCambios(cond({ cuotas: 6, marcas: [] }))).toMatchObject({ error: MSG_MARCAS_VACIAS })
  })

  it("el pago único no lleva marcas", () => {
    expect(validarCambios(cond({ cuotas: null, marcas: ["visa"] }))).toMatchObject({ ok: false, campo: "cambios[0].marcas" })
    expect(validarCambios(cond({ marcas: ["visa"] }))).toMatchObject({ ok: false })
  })

  it("una baja (listaId null) ignora las marcas", () => {
    expect(
      validarCambios([{ op: "setCondicion", medioSlug: "tarjeta", cuotas: 6, listaId: null, marcas: ["visa"] }]),
    ).toMatchObject({ ok: true, cambios: [{ listaId: null, marcas: null }] })
  })
})

describe("validarCambios: condiciones de medios de pago", () => {
  it("medio + lista (o null para quitar); cuotas null o entero 2..24", () => {
    expect(validarCambios([{ op: "setCondicion", medioSlug: "transferencia", cuotas: null, listaId: ID }])).toMatchObject({
      ok: true,
      cambios: [{ op: "setCondicion", medioSlug: "transferencia", cuotas: null, listaId: ID }],
    })
    expect(validarCambios([{ op: "setCondicion", medioSlug: "tarjeta", cuotas: 6, listaId: null }])).toMatchObject({ ok: true })
    // `cuotas` ausente = pago único.
    expect(validarCambios([{ op: "setCondicion", medioSlug: "tarjeta", listaId: ID }])).toMatchObject({
      ok: true,
      cambios: [{ cuotas: null }],
    })
  })

  it("rechaza slug inválido, cuotas fuera de rango o no enteras y lista que no es uuid", () => {
    expect(validarCambios([{ op: "setCondicion", medioSlug: "Medio Pago", cuotas: null, listaId: ID }])).toMatchObject({ ok: false })
    expect(validarCambios([{ op: "setCondicion", medioSlug: "tarjeta", cuotas: 1, listaId: ID }])).toMatchObject({ ok: false })
    expect(validarCambios([{ op: "setCondicion", medioSlug: "tarjeta", cuotas: 25, listaId: ID }])).toMatchObject({ ok: false })
    expect(validarCambios([{ op: "setCondicion", medioSlug: "tarjeta", cuotas: 2.5, listaId: ID }])).toMatchObject({ ok: false })
    expect(validarCambios([{ op: "setCondicion", medioSlug: "tarjeta", cuotas: null, listaId: "x" }])).toMatchObject({ ok: false })
    expect(validarCambios([{ op: "setCondicion", medioSlug: "tarjeta", cuotas: null }])).toMatchObject({ ok: false })
  })
})

describe("validarCambios: lista privada y enlace con la lista de Alegra", () => {
  it("crearLista y editarLista aceptan `privada` booleana; editarLista con solo `privada` es válido", () => {
    expect(validarCambios([{ op: "crearLista", nombre: "L5", coeficiente: "1.2", privada: true }])).toMatchObject({
      ok: true,
      cambios: [{ op: "crearLista", nombre: "L5", coeficiente: "1.2000", privada: true }],
    })
    expect(validarCambios([{ op: "editarLista", listaId: ID, privada: true }])).toEqual({
      ok: true,
      cambios: [{ op: "editarLista", listaId: ID, privada: true }],
    })
    expect(validarCambios([{ op: "editarLista", listaId: ID, privada: false }])).toMatchObject({ ok: true })
  })
  it("rechaza `privada` que no es booleana", () => {
    expect(validarCambios([{ op: "editarLista", listaId: ID, privada: "si" }])).toMatchObject({ ok: false, campo: "cambios[0].privada" })
    expect(validarCambios([{ op: "crearLista", nombre: "L5", coeficiente: "1.2", privada: 1 }])).toMatchObject({ ok: false })
  })
  it("setMapeo: cuenta + lista de Alegra + lista online (o null para quitar el enlace)", () => {
    expect(validarCambios([{ op: "setMapeo", alegraAccount: "principal", alegraPriceListId: "5", listaId: ID }])).toEqual({
      ok: true,
      cambios: [{ op: "setMapeo", alegraAccount: "principal", alegraPriceListId: "5", listaId: ID }],
    })
    expect(validarCambios([{ op: "setMapeo", alegraAccount: "mdp", alegraPriceListId: "5", listaId: null }])).toMatchObject({ ok: true })
  })
  it("setMapeo rechaza cuenta o lista de Alegra vacías o raras y lista que no es uuid", () => {
    const m = (extra: Record<string, unknown>) =>
      validarCambios([{ op: "setMapeo", alegraAccount: "principal", alegraPriceListId: "5", listaId: ID, ...extra }])
    expect(m({ alegraAccount: "" })).toMatchObject({ ok: false, campo: "cambios[0].alegraAccount" })
    expect(m({ alegraAccount: "a b" })).toMatchObject({ ok: false })
    expect(m({ alegraPriceListId: "" })).toMatchObject({ ok: false, campo: "cambios[0].alegraPriceListId" })
    expect(m({ alegraPriceListId: "x'; --" })).toMatchObject({ ok: false })
    expect(m({ listaId: "no-uuid" })).toMatchObject({ ok: false, campo: "cambios[0].listaId" })
    expect(m({ listaId: undefined })).toMatchObject({ ok: false })
  })
})

describe("validarCambios: setCondicion por forma de pago (0076)", () => {
  const cond = (extra: Record<string, unknown>) => [{ op: "setCondicion", medioSlug: "mercadopago", cuotas: null, listaId: ID, ...extra }]

  it("acepta credito, debito y cuenta_mp en Mercado Pago y las incluye en el cambio", () => {
    for (const forma of ["credito", "debito", "cuenta_mp"]) {
      expect(validarCambios(cond({ forma }))).toMatchObject({ ok: true, cambios: [{ op: "setCondicion", forma }] })
    }
  })
  it("acepta credito y debito en Payway, pero no cuenta_mp", () => {
    expect(validarCambios(cond({ medioSlug: "payway", forma: "debito" }))).toMatchObject({ ok: true })
    expect(validarCambios(cond({ medioSlug: "payway", forma: "credito" }))).toMatchObject({ ok: true })
    expect(validarCambios(cond({ medioSlug: "payway", forma: "cuenta_mp" }))).toEqual({
      ok: false,
      campo: "cambios[0].forma",
      error: "Payway no admite la forma Cuenta de Mercado Pago.",
    })
  })
  it("rechaza la forma en otros medios", () => {
    expect(validarCambios(cond({ medioSlug: "transferencia", forma: "debito" }))).toEqual({
      ok: false,
      campo: "cambios[0].forma",
      error: "Las listas por forma de pago solo aplican a Mercado Pago y Payway.",
    })
  })
  it("rechaza la forma con cuotas y los valores desconocidos", () => {
    expect(validarCambios(cond({ cuotas: 6, forma: "credito" }))).toEqual({
      ok: false,
      campo: "cambios[0].forma",
      error: "La forma de pago solo se elige para el pago único.",
    })
    expect(validarCambios(cond({ forma: "efectivo" }))).toMatchObject({ ok: false, campo: "cambios[0].forma" })
  })
  it("acepta credito_1pago (0118) solo en Mercado Pago y solo en el pago único", () => {
    expect(validarCambios(cond({ forma: "credito_1pago" }))).toMatchObject({
      ok: true,
      cambios: [{ op: "setCondicion", medioSlug: "mercadopago", cuotas: null, forma: "credito_1pago" }],
    })
    expect(validarCambios(cond({ forma: "credito_1pago", listaId: null }))).toMatchObject({ ok: true })
    expect(validarCambios(cond({ medioSlug: "payway", forma: "credito_1pago" }))).toEqual({
      ok: false,
      campo: "cambios[0].forma",
      error: "La forma Tarjeta de crédito en 1 pago solo aplica a Mercado Pago.",
    })
    expect(validarCambios(cond({ cuotas: 3, forma: "credito_1pago" }))).toEqual({
      ok: false,
      campo: "cambios[0].forma",
      error: "La forma de pago solo se elige para el pago único.",
    })
  })
  it("sin forma (o null) el cambio queda idéntico al de siempre", () => {
    expect(validarCambios(cond({ forma: null }))).toMatchObject({
      ok: true,
      cambios: [{ op: "setCondicion", medioSlug: "mercadopago", cuotas: null, listaId: ID, montoMinimo: null, marcas: null }],
    })
    const r = validarCambios(cond({}))
    expect(r.ok && "forma" in r.cambios[0]).toBe(false)
  })
})

describe("validarCambios: ajusteProductos (asignación masiva)", () => {
  const L1 = "11111111-1111-4111-8111-111111111111"
  const L2 = "22222222-2222-4222-8222-222222222222"
  const lote = (o: Record<string, unknown> = {}) => [
    { op: "ajusteProductos", alegraIds: ["a1", "a2"], ajustes: [{ listaId: L1, coeficiente: "1.85" }], ...o },
  ]
  it("acepta ids y ajustes válidos y canoniza el coeficiente", () => {
    expect(validarCambios(lote())).toEqual({
      ok: true,
      cambios: [{ op: "ajusteProductos", alegraIds: ["a1", "a2"], ajustes: [{ listaId: L1, coeficiente: "1.8500" }] }],
    })
  })
  it("acepta coeficiente null (quitar) y varias listas", () => {
    const r = validarCambios(lote({ ajustes: [{ listaId: L1, coeficiente: "1.85" }, { listaId: L2, coeficiente: null }] }))
    expect(r).toMatchObject({ ok: true })
  })
  it("rechaza ids vacíos o repetidos", () => {
    expect(validarCambios(lote({ alegraIds: [] }))).toMatchObject({ ok: false, campo: "cambios[0].alegraIds" })
    expect(validarCambios(lote({ alegraIds: ["a1", "a1"] }))).toMatchObject({ ok: false, campo: "cambios[0].alegraIds" })
  })
  it("rechaza más de 2000 productos", () => {
    const ids = Array.from({ length: MAX_PRODUCTOS_LOTE + 1 }, (_, i) => `p${i}`)
    expect(validarCambios(lote({ alegraIds: ids }))).toMatchObject({ ok: false, campo: "cambios[0].alegraIds" })
    expect(validarCambios(lote({ alegraIds: ids.slice(0, MAX_PRODUCTOS_LOTE) }))).toMatchObject({ ok: true })
  })
  it("rechaza más de 12 ajustes y listas repetidas", () => {
    const muchos = Array.from({ length: 13 }, (_, i) => ({ listaId: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, coeficiente: "1.5" }))
    expect(validarCambios(lote({ ajustes: muchos }))).toMatchObject({ ok: false, campo: "cambios[0].ajustes" })
    expect(validarCambios(lote({ ajustes: [{ listaId: L1, coeficiente: "1.5" }, { listaId: L1, coeficiente: "1.6" }] }))).toMatchObject({
      ok: false,
    })
  })
  it("rechaza coeficiente menor a 1 y con más de 4 decimales", () => {
    expect(validarCambios(lote({ ajustes: [{ listaId: L1, coeficiente: "0.9" }] }))).toEqual({
      ok: false,
      campo: "cambios[0].ajustes[0].coeficiente",
      error: MSG_COEF,
    })
    expect(validarCambios(lote({ ajustes: [{ listaId: L1, coeficiente: "1.23456" }] }))).toMatchObject({ ok: false })
  })
  it("no acepta restaurarAjustes desde el cliente", () => {
    expect(validarCambios([{ op: "restaurarAjustes", alegraIds: ["a1"], previos: [] }])).toMatchObject({ ok: false })
  })
})
