import { describe, expect, it } from "vitest"
import {
  aCsv,
  aprobacionVigente,
  armarHuella,
  campoCsv,
  diferenciaPct,
  esDiferencia,
  partesHuella,
  saltoDeEscala,
  SIN_CORRIDA,
} from "./precios-fuente-informe-calc"

// Piezas puras del informe de comparación (precios-desde-listas-alegra, E3).

const H1 = "a".repeat(64)
const H2 = "b".repeat(64)

describe("diferencias", () => {
  it("diferencia en % con 2 decimales; null si falta un precio", () => {
    expect(diferenciaPct(1000, 1100)).toBe(10)
    expect(diferenciaPct(1000, 1003.33)).toBe(0.33)
    expect(diferenciaPct(null, 1)).toBeNull()
    expect(diferenciaPct(0, 1)).toBeNull()
  })

  it("entra al informe con más de 0,5 % o si un precio aparece o desaparece", () => {
    expect(esDiferencia(1000, 1005)).toBe(false)
    expect(esDiferencia(1000, 1005.01)).toBe(true)
    expect(esDiferencia(1000, 994.9)).toBe(true)
    expect(esDiferencia(null, 10)).toBe(true)
    expect(esDiferencia(10, null)).toBe(true)
    expect(esDiferencia(null, null)).toBe(false)
  })

  it("saltos de escala ×/÷ 10, 50 y 100 (±15 %)", () => {
    expect(saltoDeEscala(100, 1000)).toBe("×10")
    expect(saltoDeEscala(100, 1100)).toBe("×10")
    expect(saltoDeEscala(1000, 100)).toBe("÷10")
    expect(saltoDeEscala(10, 500)).toBe("×50")
    expect(saltoDeEscala(5000, 100)).toBe("÷50")
    expect(saltoDeEscala(12, 1200)).toBe("×100")
    expect(saltoDeEscala(1200, 12)).toBe("÷100")
    expect(saltoDeEscala(100, 300)).toBeNull()
    expect(saltoDeEscala(100, 101)).toBeNull()
    expect(saltoDeEscala(null, 100)).toBeNull()
  })
})

describe("huella", () => {
  it("corrida + hash; sin corrida usa una marca fija", () => {
    expect(armarHuella("c1", H1)).toBe(`c1.${H1}`)
    expect(armarHuella(null, H1)).toBe(`${SIN_CORRIDA}.${H1}`)
    expect(partesHuella(`0b6c4d1e-1111-2222-3333-444455556666.${H1}`)).toEqual({ corrida: "0b6c4d1e-1111-2222-3333-444455556666", hash: H1 })
    expect(partesHuella("cualquiera")).toBeNull()
    expect(partesHuella(null)).toBeNull()
  })

  it("vence sólo si cambia el resultado (una corrida nueva con el mismo resultado no la vence)", () => {
    expect(aprobacionVigente(`c1.${H1}`, `c1.${H1}`)).toBe(true)
    expect(aprobacionVigente(`c1.${H1}`, `c2.${H1}`)).toBe(true)
    expect(aprobacionVigente(`c1.${H1}`, `c2.${H2}`)).toBe(false)
    expect(aprobacionVigente(`c1.${H1}`, `c1.${H2}`)).toBe(false)
    expect(aprobacionVigente(null, `c1.${H1}`)).toBe(false)
  })
})

describe("CSV", () => {
  it("escapa comillas, comas y saltos; neutraliza fórmulas", () => {
    expect(campoCsv('Foco "led", 10W')).toBe('"Foco ""led"", 10W"')
    expect(campoCsv("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)")
    expect(campoCsv(-5)).toBe("-5")
    expect(campoCsv(null)).toBe("")
  })

  it("encabezado fijo, BOM y una línea por fila", () => {
    const csv = aCsv([{ seccion: "diferencia", producto: "A", precio_mostrado: 10, precio_alegra: 11 }])
    const [cab, fila] = csv.replace("﻿", "").trim().split("\r\n")
    expect(cab.startsWith("seccion,lista,alegra_id,codigo,producto,precio_mostrado,precio_alegra")).toBe(true)
    expect(fila).toBe("diferencia,,,,A,10,11,,,,,,")
    expect(csv).not.toMatch(/costo/i)
  })
})
