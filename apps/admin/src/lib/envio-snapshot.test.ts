import { describe, it, expect } from "vitest"
import { envioDePedido, horarioDeDetalle, transporteDePedido } from "./envio-snapshot"
import { fechaEntrega } from "./entrega-fecha"

describe("horarioDeDetalle (lectura del snapshot que escribe el Shop)", () => {
  const h = { dias: [1, 2, 3, 4, 5], horaCorte: "09:00", margenMin: 0 }

  it("un pedido anterior, sin feriados, se lee como siempre", () => {
    expect(horarioDeDetalle({ horario: { ...h, tz: "America/Argentina/Buenos_Aires" } })).toEqual(h)
  })
  it("lee los feriados congelados: sólo fechas válidas, ordenadas y sin repetir", () => {
    expect(horarioDeDetalle({ horario: { ...h, feriados: ["2026-12-08", "2026-11-16", "2026-11-16", "2026-02-30", "x", 4] } })).toEqual({
      ...h,
      feriados: ["2026-11-16", "2026-12-08"],
    })
    expect(horarioDeDetalle({ horario: { ...h, feriados: "no es lista" } })).toEqual(h)
  })
  it("sigue rechazando un horario no confiable", () => {
    expect(horarioDeDetalle({ horario: { dias: [], horaCorte: "09:00", margenMin: 0 } })).toBeNull()
    expect(horarioDeDetalle(null)).toBeNull()
  })
  it("la fecha real que fija el CRM usa los feriados del pedido (lunes feriado: viernes tarde llega el martes); el viejo, el lunes", () => {
    const viernesTarde = new Date("2026-11-13T18:00:00Z")
    expect(fechaEntrega(viernesTarde, horarioDeDetalle({ horario: { ...h, feriados: ["2026-11-16"] } })!).fecha).toBe("2026-11-17")
    expect(fechaEntrega(viernesTarde, horarioDeDetalle({ horario: h })!).fecha).toBe("2026-11-16")
  })
  it("feriado seguido de domingo (sábado operativo): sábado y lunes feriados, llega el martes", () => {
    const horario = horarioDeDetalle({ horario: { ...h, dias: [1, 2, 3, 4, 5, 6], feriados: ["2026-11-14", "2026-11-16"] } })!
    expect(fechaEntrega(new Date("2026-11-13T18:00:00Z"), horario).fecha).toBe("2026-11-17")
  })
})

describe("transporteDePedido (envio_detalle v2)", () => {
  const v2 = {
    v: 2, tipo: "transportista", metodoId: "m1", slug: "correo-argentino-mdp", proveedor: "correo-argentino", cuenta: "mdp",
    servicio: "CP", entrega: "sucursal", nombre: "Correo Argentino Clásico", tarifa: 9800, precio: 9800, diasMin: 2, diasMax: 5,
    sucursal: { codigo: "E0000", nombre: "Sucursal Ejemplo", direccion: "Calle Falsa 123" },
    bulto: { pesoG: 1200, altoCm: 20, anchoCm: 20, largoCm: 30, estimado: true },
    alegra: { itemId: "env-2", ivaPct: 21 }, medioOnline: true,
  }
  const fila = (envioDetalle: unknown) => ({ envioMetodo: "correo-argentino-mdp", envioZona: null, envioDetalle })

  it("lee una v2 completa", () => {
    expect(transporteDePedido(fila(v2))).toEqual({
      proveedor: "correo-argentino", cuenta: "mdp", servicio: "CP", entrega: "sucursal", nombre: "Correo Argentino Clásico",
      precio: 9800, diasMin: 2, diasMax: 5, sucursal: v2.sucursal, bulto: v2.bulto, alegra: v2.alegra,
    })
  })
  it("no es un envío por zona, y una v1 no es un transportista", () => {
    expect(envioDePedido({ ...fila(v2), envioZona: "x" })).toBeNull()
    expect(transporteDePedido(fila({ v: 1, zona: "Zona 1" }))).toBeNull()
  })
  it("incompleta o de otra versión: null, nunca datos a medias", () => {
    expect(transporteDePedido(fila({ ...v2, bulto: undefined }))).toBeNull()
    expect(transporteDePedido(fila({ ...v2, bulto: { ...v2.bulto, pesoG: 0 } }))).toBeNull()
    expect(transporteDePedido(fila({ ...v2, sucursal: null }))).toBeNull()
    expect(transporteDePedido(fila({ ...v2, v: 3 }))).toBeNull()
    expect(transporteDePedido({ envioMetodo: null, envioDetalle: v2 })).toBeNull()
  })
  it("a domicilio no lleva sucursal", () => {
    expect(transporteDePedido(fila({ ...v2, entrega: "domicilio" }))?.sucursal).toBeNull()
  })
})
