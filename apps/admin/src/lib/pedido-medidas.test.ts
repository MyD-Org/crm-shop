import { describe, it, expect } from "vitest"
import {
  fmtPeso,
  fmtVolumen,
  cajaAprox,
  resumirMedidas,
  textoCaja,
  textoCobertura,
  textoPesoTotal,
  textoVolumenTotal,
  type EnvioLineaDto,
} from "./pedido-medidas"

// Caja de venta por línea y bulto del pedido (sin empaquetado: suma simple × cantidad).

const caja = (lados: [number, number, number] | null, pesoKg: number | null, pesoEstimado = false): EnvioLineaDto => ({
  ladosCm: lados,
  pesoKg,
  pesoEstimado,
})

describe("resumirMedidas", () => {
  it("todas las líneas con datos: suma volumen y peso por cantidad", () => {
    const r = resumirMedidas([
      { qty: 2, envio: caja([10, 10, 10], 1) },
      { qty: 1, envio: caja([20, 10, 10], 3) },
    ])
    expect(r).toEqual({ lineas: 2, sinMedidas: 0, sinPeso: 0, sinDatos: 0, volumenCm3: 4000, pesoKg: 5, pesoEstimado: false })
  })

  it("una línea sin fila de datos: suma sólo las otras y la cuenta como faltante", () => {
    const r = resumirMedidas([
      { qty: 2, envio: caja([10, 10, 10], 1) },
      { qty: 1, envio: null },
      { qty: 1, envio: caja([20, 10, 10], 3) },
    ])
    expect(r.volumenCm3).toBe(4000)
    expect(r.pesoKg).toBe(5)
    expect(r.sinDatos).toBe(1)
    expect(r.lineas).toBe(3)
  })

  it("peso sin lados: el peso suma ambas, el volumen sólo una", () => {
    const r = resumirMedidas([
      { qty: 1, envio: caja(null, 2) },
      { qty: 1, envio: caja([10, 10, 10], 1) },
    ])
    expect(r.pesoKg).toBe(3)
    expect(r.volumenCm3).toBe(1000)
    expect(r.sinMedidas).toBe(1)
    expect(r.sinPeso).toBe(0)
    expect(r.sinDatos).toBe(1)
  })

  it("marca pesos estimados sólo si alguno se sumó", () => {
    expect(resumirMedidas([{ qty: 1, envio: caja([1, 1, 1], 0.5, true) }]).pesoEstimado).toBe(true)
    expect(resumirMedidas([{ qty: 1, envio: caja([1, 1, 1], null, true) }]).pesoEstimado).toBe(false)
  })

  it("cantidad decimal (cables por metro) se multiplica tal cual", () => {
    const r = resumirMedidas([{ qty: 2.5, envio: caja([10, 10, 10], 0.2) }])
    expect(r.volumenCm3).toBe(2500)
    expect(r.pesoKg).toBeCloseTo(0.5)
  })

  it("ninguna línea con datos: todo faltante", () => {
    const r = resumirMedidas([
      { qty: 1, envio: null },
      { qty: 3, envio: null },
    ])
    expect(r).toMatchObject({ lineas: 2, sinMedidas: 2, sinPeso: 2, sinDatos: 2, volumenCm3: 0, pesoKg: 0 })
  })
})

describe("fmtVolumen", () => {
  it("en cm³ enteros con separador de miles", () => {
    expect(fmtVolumen(4000)).toBe("4.000 cm³")
    expect(fmtVolumen(2600)).toBe("2.600 cm³")
    expect(fmtVolumen(999)).toBe("999 cm³")
    expect(fmtVolumen(12_400.4)).toBe("12.400 cm³")
  })
  it("desde 1.000.000 cm³ agrega los m³ entre paréntesis", () => {
    expect(fmtVolumen(1_000_000)).toBe("1.000.000 cm³ (1 m³)")
    expect(fmtVolumen(1_500_000)).toBe("1.500.000 cm³ (1,5 m³)")
    expect(fmtVolumen(1_254_000)).toBe("1.254.000 cm³ (1,25 m³)")
  })
  it("un volumen chico no se muestra como 0", () => {
    expect(fmtVolumen(0.2)).toBe("menos de 1 cm³")
  })
})

describe("cajaAprox", () => {
  const linea = (qty: number, lados: [number, number, number] | null) => ({ qty, envio: caja(lados, 1) })

  it("una sola línea, 1 unidad: sólo la caja por unidad", () => {
    expect(cajaAprox([linea(1, [30.5, 11, 24.5])])).toEqual([{ label: "Caja por unidad", valor: "30,5 × 11 × 24,5 cm" }])
  })
  it("una sola línea con varias unidades: apila sobre el lado más chico", () => {
    expect(cajaAprox([linea(2, [30.5, 11, 24.5])])).toEqual([
      { label: "Caja por unidad", valor: "30,5 × 11 × 24,5 cm" },
      { label: "Total aprox.", valor: "30,5 × 22 × 24,5 cm" },
    ])
    expect(cajaAprox([linea(3, [5, 5, 10])])[1]).toEqual({ label: "Total aprox.", valor: "15 × 5 × 10 cm" })
  })
  it("cantidad decimal: apila las unidades enteras necesarias", () => {
    expect(cajaAprox([linea(1.5, [10, 2, 10])])[1]).toEqual({ label: "Total aprox.", valor: "10 × 4 × 10 cm" })
  })
  it("una sola línea sin medidas: nada", () => {
    expect(cajaAprox([linea(2, null)])).toEqual([])
    expect(cajaAprox([{ qty: 1, envio: null }])).toEqual([])
  })
  it("varias líneas: cubo equivalente al volumen, lado redondeado hacia arriba", () => {
    // 2 × 1000 + 6000 = 8000 cm³ → 20 cm de lado.
    expect(cajaAprox([linea(2, [10, 10, 10]), linea(1, [20, 30, 10])])).toEqual([
      { label: "Total aprox.", valor: "≈ 20 × 20 × 20 cm" },
    ])
    // 2600 cm³ → cbrt ≈ 13,75 → 14.
    expect(cajaAprox([linea(1, [26, 10, 10]), linea(1, null)])).toEqual([
      { label: "Total aprox.", valor: "≈ 14 × 14 × 14 cm" },
    ])
  })
  it("varias líneas sin ninguna medida: nada", () => {
    expect(cajaAprox([linea(1, null), { qty: 2, envio: null }])).toEqual([])
  })
})

describe("fmtPeso", () => {
  it("kilos con hasta 2 decimales y separadores es-AR", () => {
    expect(fmtPeso(5)).toBe("5 kg")
    expect(fmtPeso(3.25)).toBe("3,25 kg")
    expect(fmtPeso(1234.5)).toBe("1.234,5 kg")
  })
  it("menos de 1 kg muestra hasta 3 decimales (gramos)", () => {
    expect(fmtPeso(0.045)).toBe("0,045 kg")
    expect(fmtPeso(0.001)).toBe("0,001 kg")
  })
})

describe("textoCaja", () => {
  it("lados y peso", () => {
    expect(textoCaja(caja([10, 20, 30], 1.2))).toBe("10 × 20 × 30 cm · 1,2 kg")
  })
  it("peso estimado", () => {
    expect(textoCaja(caja([10, 20, 30], 1.2, true))).toBe("10 × 20 × 30 cm · 1,2 kg (estimado)")
  })
  it("lados con decimales", () => {
    expect(textoCaja(caja([10.5, 2.25, 30], 1))).toBe("10,5 × 2,25 × 30 cm · 1 kg")
  })
  it("sólo lados", () => {
    expect(textoCaja(caja([10, 20, 30], null))).toBe("10 × 20 × 30 cm · peso sin dato")
  })
  it("sólo peso", () => {
    expect(textoCaja(caja(null, 2))).toBe("Medidas sin dato · 2 kg")
  })
  it("sin nada", () => {
    expect(textoCaja(null)).toBe("Sin dato")
    expect(textoCaja(caja(null, null))).toBe("Sin dato")
  })
})

describe("textoCobertura", () => {
  it("null si todas las líneas tienen datos", () => {
    expect(textoCobertura(resumirMedidas([{ qty: 1, envio: caja([1, 1, 1], 1) }]))).toBeNull()
  })
  it("N de M líneas", () => {
    const r = resumirMedidas([
      { qty: 1, envio: caja([1, 1, 1], 1) },
      { qty: 1, envio: null },
      { qty: 1, envio: caja(null, 1) },
    ])
    expect(textoCobertura(r)).toBe("Faltan datos en 2 de 3 líneas: los totales son parciales.")
  })
  it("singular", () => {
    const r = resumirMedidas([{ qty: 1, envio: null }])
    expect(textoCobertura(r)).toBe("Faltan datos en 1 de 1 línea: los totales son parciales.")
  })
})

describe("totales", () => {
  it("sin ninguna línea con el dato: 'Sin dato', no 0", () => {
    const r = resumirMedidas([{ qty: 1, envio: null }])
    expect(textoVolumenTotal(r)).toBe("Sin dato")
    expect(textoPesoTotal(r)).toBe("Sin dato")
  })
  it("completo", () => {
    const r = resumirMedidas([{ qty: 2, envio: caja([10, 10, 10], 1) }])
    expect(textoVolumenTotal(r)).toBe("2.000 cm³")
    expect(textoPesoTotal(r)).toBe("2 kg")
  })
  it("volumen parcial y peso completo se marcan por separado", () => {
    const r = resumirMedidas([
      { qty: 1, envio: caja(null, 2) },
      { qty: 1, envio: caja([10, 10, 10], 1) },
    ])
    expect(textoVolumenTotal(r)).toBe("1.000 cm³ (parcial)")
    expect(textoPesoTotal(r)).toBe("3 kg")
  })
  it("pesos estimados", () => {
    const r = resumirMedidas([
      { qty: 1, envio: caja([10, 10, 10], 1, true) },
      { qty: 1, envio: caja([10, 10, 10], null) },
    ])
    expect(textoPesoTotal(r)).toBe("1 kg (parcial, incluye pesos estimados)")
  })
})
