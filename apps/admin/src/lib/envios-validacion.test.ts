import { describe, expect, it } from "vitest"
import { ENVIO_DEFAULT, formatearMonto, validarEnvio } from "@/lib/envios-validacion"

// Desde `envio-gratis-por-zona` (R1) la configuración de envío sólo lleva el interruptor de domicilio;
// el envío gratis va por reglas (`envio-gratis-validacion`).

describe("validarEnvio", () => {
  it("valida el interruptor de domicilio", () => {
    expect(validarEnvio({ domicilioActivo: true })).toEqual({ ok: true, envio: { domicilioActivo: true } })
    expect(validarEnvio({ domicilioActivo: false })).toEqual({ ok: true, envio: { domicilioActivo: false } })
  })

  it("rechaza un cuerpo que no es objeto o con el booleano ausente o inválido", () => {
    expect(validarEnvio(null)).toMatchObject({ ok: false, campo: "body" })
    expect(validarEnvio({})).toMatchObject({ ok: false, campo: "domicilioActivo" })
    expect(validarEnvio({ domicilioActivo: "si" })).toMatchObject({ ok: false, campo: "domicilioActivo" })
  })

  it("ignora los campos del envío gratis viejo (aunque sean inválidos)", () => {
    const v = validarEnvio({ domicilioActivo: true, gratisActivo: true, alcance: "raro", provincias: ["Narnia"], minimoModo: "desde", minimo: 0 })
    expect(v).toEqual({ ok: true, envio: { domicilioActivo: true } })
  })

  it("el default coincide con la migración: domicilio Sí", () => {
    expect(ENVIO_DEFAULT).toEqual({ domicilioActivo: true })
  })
})

describe("formatearMonto", () => {
  it("miles con punto y decimales sólo si los hay", () => {
    expect(formatearMonto(100000)).toBe("$100.000")
    expect(formatearMonto(82644.63)).toBe("$82.644,63")
  })
})
