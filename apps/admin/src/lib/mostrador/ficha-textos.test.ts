import { describe, expect, it } from "vitest"
import { bloquesDescripcion, datoTecnico } from "./ficha-textos"

const dato = (clave: string, etiqueta: string, valor: string) => {
  const d = datoTecnico({ clave, etiqueta, valor })
  return `${d.etiqueta}: ${d.valor}`
}

describe("datoTecnico", () => {
  it("la unidad pasa de la etiqueta al valor", () => {
    expect(dato("corriente_a", "Corriente (A)", "20")).toBe("Corriente: 20 A")
    expect(dato("tension_v", "Tensión (V)", "240/415")).toBe("Tensión: 240/415 V")
    expect(dato("angulo_grados", "Ángulo (°)", "60")).toBe("Ángulo: 60°")
    expect(dato("vida_util_h", "Vida útil (h)", "25000")).toBe("Vida útil: 25.000 h")
    expect(dato("temperatura_k", "Temperatura de color (K)", "6500")).toBe("Temperatura de color: 6500 K")
    expect(dato("seccion_mm2", "Sección (mm²)", "2,5")).toBe("Sección: 2,5 mm²")
    expect(dato("irc", "IRC (Ra)", "80")).toBe("IRC: 80")
  })
  it("los valores internos se escriben para leer", () => {
    expect(dato("ip", "Protección IP", "65")).toBe("Protección: IP65")
    expect(dato("medidas_mm", "Medidas (mm)", "100x100x58")).toBe("Medidas: 100 × 100 × 58 mm")
    expect(dato("curva", "Curva de disparo", "c")).toBe("Curva de disparo: C")
    expect(dato("zocalo", "Zócalo", "gu10")).toBe("Zócalo: GU10")
    expect(dato("montaje", "Montaje", "din")).toBe("Montaje: Riel DIN")
    expect(dato("tono", "Tipo de luz", "calido")).toBe("Tipo de luz: Cálido")
    expect(dato("tono", "Tipo de luz", "rgbw")).toBe("Tipo de luz: RGBW")
    expect(dato("dimerizable", "Dimerizable", "si")).toBe("Dimerizable: Sí")
    expect(dato("color", "Color del producto", "blanco")).toBe("Color del producto: Blanco")
  })
})

describe("bloquesDescripcion", () => {
  it("párrafo, y los renglones «dato: valor» como tabla", () => {
    expect(bloquesDescripcion("Lijadora orbital de acabado.\n- Voltaje: 220-240 V\n- Base: aluminio, 180 x 90 mm")).toEqual([
      { tipo: "parrafo", texto: "Lijadora orbital de acabado." },
      { tipo: "datos", filas: [{ etiqueta: "Voltaje", valor: "220-240 V" }, { etiqueta: "Base", valor: "Aluminio, 180 x 90 mm" }] },
    ])
  })
  it("sin guiones también, sin el punto final", () => {
    expect(bloquesDescripcion("Luminaria cuadrada.\n\nLámpara: 1 x AR111 (GU10).\nLámpara no incluida.\nColor: acero.")).toEqual([
      { tipo: "parrafo", texto: "Luminaria cuadrada." },
      { tipo: "datos", filas: [{ etiqueta: "Lámpara", valor: "1 x AR111 (GU10)" }] },
      { tipo: "parrafo", texto: "Lámpara no incluida." },
      { tipo: "datos", filas: [{ etiqueta: "Color", valor: "Acero" }] },
    ])
  })
  it("un renglón separado por guiones es una lista", () => {
    expect(bloquesDescripcion("20V - MOTOR SIN CARBONES - INCLUYE CARGADOR -")).toEqual([
      { tipo: "puntos", items: ["20V", "Motor sin carbones", "Incluye cargador"] },
    ])
  })
  it("un rango o un solo guion no se parten", () => {
    expect(bloquesDescripcion("Regula 220 - 240 V")).toEqual([{ tipo: "parrafo", texto: "Regula 220 - 240 V" }])
  })
  it("mayúsculas sostenidas en formato oración; una frase larga con dos puntos sigue siendo párrafo", () => {
    expect(bloquesDescripcion("AC 250V, 10A MAX. BASTIDOR METALICO, SIN FRENTE")).toEqual([
      { tipo: "parrafo", texto: "AC 250V, 10A max. Bastidor metálico, sin frente" },
    ])
    const larga = "Importante: conviene revisar la instalación con un profesional matriculado antes de conectar el equipo a la red."
    expect(bloquesDescripcion(larga)).toEqual([{ tipo: "parrafo", texto: larga }])
  })
  it("la letra de la curva queda en mayúscula", () => {
    expect(bloquesDescripcion("TERMICA CURVA C, 6KA")).toEqual([{ tipo: "parrafo", texto: "Térmica curva C, 6kA" }])
    expect(bloquesDescripcion("Curva característica")).toEqual([{ tipo: "parrafo", texto: "Curva característica" }])
  })
  it("vacía, nada", () => {
    expect(bloquesDescripcion(" \n ")).toEqual([])
  })
})
