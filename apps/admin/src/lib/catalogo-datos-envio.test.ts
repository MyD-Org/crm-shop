import { describe, expect, it } from "vitest"
import {
  datosEnvioDeCoresa,
  diagnosticoSinSufijo,
  pesoDeCoresa,
  planearCargaCoresa,
  normalizarSku,
  numeroPositivo,
  parsearMedidas,
  skuCoresaDeCodigo,
  textosDatosEnvio,
} from "./catalogo-datos-envio"

describe("parsearMedidas", () => {
  it("lee 'a x b x c' en cm, en el orden en que viene", () => {
    expect(parsearMedidas("1.4 x 7.4 x 19.1")).toEqual({ altoCm: 1.4, anchoCm: 7.4, largoCm: 19.1 })
  })
  it("admite sufijo cm, coma decimal y convierte mm", () => {
    expect(parsearMedidas("10 x 20 x 30 cm")).toEqual({ altoCm: 10, anchoCm: 20, largoCm: 30 })
    expect(parsearMedidas("1,5 x 2 x 3")).toEqual({ altoCm: 1.5, anchoCm: 2, largoCm: 3 })
    expect(parsearMedidas("15 x 20 x 35 mm")).toEqual({ altoCm: 1.5, anchoCm: 2, largoCm: 3.5 })
  })
  it("sin dato, dos medidas o un cero → null", () => {
    expect(parsearMedidas("")).toBeNull()
    expect(parsearMedidas("10 x 20")).toBeNull()
    expect(parsearMedidas("0 x 20 x 30")).toBeNull()
    expect(parsearMedidas(12)).toBeNull()
  })
})

describe("numeroPositivo", () => {
  it("0, vacío y basura son sin dato", () => {
    expect(numeroPositivo(0)).toBeNull()
    expect(numeroPositivo("")).toBeNull()
    expect(numeroPositivo("abc")).toBeNull()
    expect(numeroPositivo(-1)).toBeNull()
    expect(numeroPositivo("0,25")).toBe(0.25)
    expect(numeroPositivo(1.12)).toBe(1.12)
  })
})

describe("datosEnvioDeCoresa", () => {
  it("arma los datos de una fila completa", () => {
    expect(
      datosEnvioDeCoresa({ "Medidas Venta (cm)": "9 x 11 x 11", "Peso Venta (kg)": 1.12, "Unidad Mínima": "1", "Caja Master": "60" }),
    ).toEqual({
      pesoKg: 1.12,
      pesoOrigen: "declarado",
      altoCm: 9,
      anchoCm: 11,
      largoCm: 11,
      unidadMinima: 1,
      unidadesPorCaja: 60,
      fuente: "coresa",
    })
  })
  it("peso 0 queda sin dato pero las medidas se guardan", () => {
    const d = datosEnvioDeCoresa({ "Medidas Venta (cm)": "3.2 x 6.1 x 15", "Peso Venta (kg)": 0, "Unidad Mínima": "1", "Caja Master": "50" })
    expect(d?.pesoKg).toBeNull()
    expect(d?.pesoOrigen).toBeNull()
    expect(d?.largoCm).toBe(15)
  })
  it("medida de 2 dimensiones: sin lados pero con el peso declarado", () => {
    const d = datosEnvioDeCoresa({ "Medidas Venta (cm)": "17.5 x 49 mm", "Peso Venta (kg)": "0.02" })
    expect(d).toMatchObject({ altoCm: null, anchoCm: null, largoCm: null, pesoKg: 0.02, pesoOrigen: "declarado" })
  })
  it("sin peso declarado usa el derivado de la caja master", () => {
    const d = datosEnvioDeCoresa({ "Medidas Venta (cm)": "10 x 10 x 10", "Peso Caja Master (kg)": "12", "Caja Master": "24" })
    expect(d).toMatchObject({ pesoKg: 0.5, pesoOrigen: "derivado_master", unidadesPorCaja: 24 })
  })
  it("no carga las medidas de la caja master", () => {
    expect(datosEnvioDeCoresa({ "Medidas Caja Master (cm)": "40 x 40 x 40", "Peso Venta (kg)": 1 } as never)).toMatchObject({
      altoCm: null,
      pesoKg: 1,
    })
  })
  it("fila sin ningún dato → null", () => {
    expect(datosEnvioDeCoresa({ "Medidas Venta (cm)": "", "Peso Venta (kg)": 0, "Unidad Mínima": "", "Caja Master": "" })).toBeNull()
  })
  it("unidades no enteras se descartan", () => {
    expect(datosEnvioDeCoresa({ "Unidad Mínima": "1.5", "Caja Master": "20" })?.unidadMinima).toBeNull()
  })
})

describe("skuCoresaDeCodigo", () => {
  it("saca el sufijo de marca", () => {
    expect(skuCoresaDeCodigo("RMS-2M-NEG-MCL")).toBe("RMS-2M-NEG")
    expect(skuCoresaDeCodigo("NXB-63 1P C16-CHINT")).toBe("NXB-63 1P C16")
    expect(skuCoresaDeCodigo("TW SAK 4/10 BL-WDM")).toBe("TW SAK 4/10 BL")
    expect(skuCoresaDeCodigo("ipc-123-unv")).toBe("ipc-123")
    expect(skuCoresaDeCodigo("ABC123-JDV")).toBe("ABC123")
  })
  it("sin sufijo de Coresa → null", () => {
    expect(skuCoresaDeCodigo("ADAPT-UNIV-SM")).toBeNull()
    expect(skuCoresaDeCodigo(null)).toBeNull()
    expect(skuCoresaDeCodigo("-MCL")).toBeNull()
  })
  it("normalizarSku es tolerante a mayúsculas y espacios", () => {
    expect(normalizarSku(" tw  sak 4/10 bl ")).toBe("TW SAK 4/10 BL")
  })
})

describe("textosDatosEnvio", () => {
  it("muestra 'Sin dato' donde falta", () => {
    const t = textosDatosEnvio({ pesoKg: null, pesoOrigen: null, altoCm: 9, anchoCm: 11, largoCm: 11.5, unidadMinima: 1, unidadesPorCaja: null, fuente: "coresa" })
    expect(t.map((x) => x.valor)).toEqual(["Sin dato", "9 × 11 × 11,5 cm", "1", "Sin dato", "Datos del proveedor (Coresa)"])
  })
  it("marca el peso derivado de la caja master como estimado", () => {
    const base = { altoCm: null, anchoCm: null, largoCm: null, unidadMinima: null, unidadesPorCaja: null, fuente: "coresa" as const }
    expect(textosDatosEnvio({ ...base, pesoKg: 0.5, pesoOrigen: "derivado_master" })[0].valor).toBe("0,5 kg (estimado)")
    expect(textosDatosEnvio({ ...base, pesoKg: 0.5, pesoOrigen: "declarado" })[0].valor).toBe("0,5 kg")
  })
})

describe("planearCargaCoresa", () => {
  const filas = [
    { SKU: "RMS-2M-NEG", "Medidas Venta (cm)": "3 x 4 x 5", "Peso Venta (kg)": 0.2, "Unidad Mínima": "1", "Caja Master": "50" },
    { SKU: "SIN-DATOS", "Medidas Venta (cm)": "", "Peso Venta (kg)": 0, "Unidad Mínima": "", "Caja Master": "" },
    { SKU: "DOBLE", "Peso Venta (kg)": 1 },
    { SKU: "doble", "Peso Venta (kg)": 2 },
    { SKU: "IGUAL", "Peso Venta (kg)": 1 },
    { SKU: "IGUAL", "Peso Venta (kg)": 1 },
  ]
  it("cruza por SKU sin sufijo y clasifica lo que no entra", () => {
    const plan = planearCargaCoresa(
      [
        { alegraId: "1", code: "RMS-2M-NEG-MCL" },
        { alegraId: "mdp:2", code: "rms-2m-neg-MCL" },
        { alegraId: "3", code: "SIN-DATOS-CHINT" },
        { alegraId: "4", code: "DOBLE-UNV" },
        { alegraId: "5", code: "NO-ESTA-DCK" },
        { alegraId: "6", code: "OTRA-MARCA" },
        { alegraId: "7", code: null },
        { alegraId: "8", code: "IGUAL-KNG" },
      ],
      filas,
    )
    expect(plan.cargar.map((c) => c.alegraId)).toEqual(["1", "mdp:2", "8"])
    expect(plan.cargar[0].datos).toMatchObject({ pesoKg: 0.2, altoCm: 3, unidadesPorCaja: 50 })
    expect(plan.sinDatos).toEqual(["SIN-DATOS-CHINT"])
    expect(plan.ambiguos).toEqual(["DOBLE-UNV"])
    expect(plan.sinMatch).toEqual(["NO-ESTA-DCK"])
  })
})

describe("pesoDeCoresa", () => {
  const cubo = { altoCm: 10, anchoCm: 10, largoCm: 10 }
  it("el declarado gana aunque el derivado sea otro", () => {
    expect(pesoDeCoresa({ "Peso Venta (kg)": 0.31, "Peso Caja Master (kg)": "330", "Caja Master": "1" }, null)).toEqual({
      pesoKg: 0.31,
      pesoOrigen: "declarado",
      derivado: 330,
      descarte: null,
    })
  })
  it("derivado aceptado = master ÷ unidades", () => {
    expect(pesoDeCoresa({ "Peso Caja Master (kg)": "12", "Caja Master": "24" }, cubo)).toEqual({
      pesoKg: 0.5,
      pesoOrigen: "derivado_master",
      derivado: 0.5,
      descarte: null,
    })
  })
  it("redondea el derivado a 3 decimales", () => {
    expect(pesoDeCoresa({ "Peso Caja Master (kg)": "1", "Caja Master": "3" }, null).pesoKg).toBe(0.333)
  })
  it("descarta el derivado de más de 30 kg", () => {
    expect(pesoDeCoresa({ "Peso Caja Master (kg)": "8038", "Caja Master": "1" }, null)).toEqual({
      pesoKg: null,
      pesoOrigen: null,
      derivado: 8038,
      descarte: "mayor_30kg",
    })
  })
  it("un derivado menor a 1 g se lleva al mínimo guardable (0,001), no se descarta", () => {
    expect(pesoDeCoresa({ "Peso Caja Master (kg)": "0.5", "Caja Master": "1000" }, null)).toEqual({
      pesoKg: 0.001,
      pesoOrigen: "derivado_master",
      derivado: 0.0005,
      descarte: null,
    })
    expect(pesoDeCoresa({ "Peso Caja Master (kg)": "0.0009996", "Caja Master": "1" }, null).pesoKg).toBe(0.001)
  })
  it("un declarado menor a 1 g también se lleva a 0,001", () => {
    expect(pesoDeCoresa({ "Peso Venta (kg)": "0.0004" }, null)).toEqual({
      pesoKg: 0.001,
      pesoOrigen: "declarado",
      derivado: null,
      descarte: null,
    })
  })
  it("el mínimo de 0,001 igual pasa por el control de densidad", () => {
    expect(pesoDeCoresa({ "Peso Caja Master (kg)": "0.0005", "Caja Master": "1" }, { altoCm: 0.1, anchoCm: 0.1, largoCm: 0.1 })).toMatchObject({
      pesoKg: null,
      descarte: "densidad",
    })
  })
  it("descarta por densidad mayor a 8 kg/dm³ si hay medidas", () => {
    expect(pesoDeCoresa({ "Peso Caja Master (kg)": "20", "Caja Master": "1" }, cubo)).toEqual({
      pesoKg: null,
      pesoOrigen: null,
      derivado: 20,
      descarte: "densidad",
    })
  })
  it("con declarado, un derivado menor a 1 g se informa sin redondear a 0", () => {
    expect(pesoDeCoresa({ "Peso Venta (kg)": 0.002, "Peso Caja Master (kg)": "0.05", "Caja Master": "60" }, null)).toEqual({
      pesoKg: 0.002,
      pesoOrigen: "declarado",
      derivado: 0.000833,
      descarte: null,
    })
  })
  it("sin medidas no aplica el control de densidad", () => {
    expect(pesoDeCoresa({ "Peso Caja Master (kg)": "20", "Caja Master": "1" }, null)).toMatchObject({
      pesoKg: 20,
      pesoOrigen: "derivado_master",
    })
  })
  it("unidades 0, vacías o no enteras → no deriva", () => {
    for (const u of ["0", "", "1.5", undefined]) {
      expect(pesoDeCoresa({ "Peso Caja Master (kg)": "12", "Caja Master": u }, null)).toEqual({
        pesoKg: null,
        pesoOrigen: null,
        derivado: null,
        descarte: null,
      })
    }
  })
  it("sin ningún peso → null sin descarte", () => {
    expect(pesoDeCoresa({}, null)).toEqual({ pesoKg: null, pesoOrigen: null, derivado: null, descarte: null })
  })
})

describe("planearCargaCoresa: pesos", () => {
  it("cruza Jadever por -JDV", () => {
    const plan = planearCargaCoresa([{ alegraId: "1", code: "ABC123-JDV" }], [{ SKU: "ABC123", "Peso Venta (kg)": 1 }])
    expect(plan.cargar.map((c) => c.code)).toEqual(["ABC123-JDV"])
  })
  it("anota descartes y diferencias de más de 3x; carga el declarado", () => {
    const plan = planearCargaCoresa(
      [
        { alegraId: "1", code: "DIF-MCL" },
        { alegraId: "2", code: "PESADO-UNV" },
        { alegraId: "3", code: "PARECIDO-MCL" },
        { alegraId: "4", code: "LIVIANO-MCL" },
      ],
      [
        { SKU: "DIF", "Peso Venta (kg)": 0.31, "Peso Caja Master (kg)": "330", "Caja Master": "1" },
        { SKU: "PESADO", "Medidas Venta (cm)": "40 x 40 x 40", "Peso Caja Master (kg)": "8038", "Caja Master": "1" },
        { SKU: "PARECIDO", "Peso Venta (kg)": 1, "Peso Caja Master (kg)": "2.5", "Caja Master": "1" },
        { SKU: "LIVIANO", "Peso Venta (kg)": 3, "Peso Caja Master (kg)": "0.9", "Caja Master": "1" },
      ],
    )
    expect(plan.cargar.find((c) => c.code === "DIF-MCL")?.datos).toMatchObject({ pesoKg: 0.31, pesoOrigen: "declarado" })
    expect(plan.cargar.find((c) => c.code === "PESADO-UNV")?.datos).toMatchObject({ pesoKg: null, pesoOrigen: null, altoCm: 40 })
    expect(plan.diferencias).toEqual([
      { code: "DIF-MCL", declarado: 0.31, derivado: 330 },
      { code: "LIVIANO-MCL", declarado: 3, derivado: 0.9 },
    ])
    expect(plan.pesosDescartados).toEqual([{ code: "PESADO-UNV", sku: "PESADO", derivado: 8038, motivo: "mayor_30kg" }])
  })
})

describe("diagnosticoSinSufijo", () => {
  it("cuenta códigos iguales al SKU y el histograma de sufijos", () => {
    const r = diagnosticoSinSufijo(
      [
        { code: "RA-VEN-T2-46F-0000250" },
        { code: "ra-ven-t2-46f-0000225-RON" },
        { code: "RA-VEN-X-RON" },
        { code: "RA-VEN-Y-RNN" },
        { code: "OTRA-COSA-RON" },
        { code: null },
      ],
      ["RA-VEN-T2-46F-0000250", "RA-VEN-T2-46F-0000225", "RA-VEN-X", "RA-VEN-Y"],
    )
    expect(r).toEqual({ exactos: 1, porSufijo: { "-RON": 2, "-RNN": 1 } })
  })
})
