import { describe, expect, it } from "vitest"
import { FALTA, MSG_ACTIVACION_RECHAZADA, MSG_CONFIRMAR, MSG_RESULTADO_CAMBIO } from "./precios-fuente-modo"
import { MSG_CUENTA_INFORME, MSG_HUELLA_DISTINTA, MSG_SOMBRA_PENDIENTE } from "./precios-fuente-informe"
import { MSG_LECTURA_EN_CURSO, MSG_LECTURA_FALLO } from "./precios-fuente-traer"
import { MSG_ELIJA_CUENTA, MSG_GENERE_INFORME } from "./precios-fuente-http"

// Los `{error}` de las rutas de E3 (informe, aprobación, modo, traer) se muestran tal cual en el
// admin: español formal de usted, sin voseo ni tuteo.

const PROHIBIDAS = [
  /(?<![\p{L}])(vos|tú|tu|tus|te|ti|contigo)(?![\p{L}])/iu,
  /(?<![\p{L}])(ingresá|elegí|tenés|querés|podés|probá|fijate|mirá|intentá|seleccioná|revisá|aprobá|usá)(?![\p{L}])/iu,
  /(?<![\p{L}])(ojo|che|dale)(?![\p{L}])/iu,
]

const mensajes = [
  MSG_CONFIRMAR,
  MSG_ACTIVACION_RECHAZADA("Luz"),
  MSG_SOMBRA_PENDIENTE,
  MSG_RESULTADO_CAMBIO,
  MSG_CUENTA_INFORME,
  MSG_HUELLA_DISTINTA,
  MSG_LECTURA_EN_CURSO,
  MSG_LECTURA_FALLO,
  MSG_ELIJA_CUENTA,
  MSG_GENERE_INFORME,
  FALTA.sinVinculo("Mar del Plata", ["L5"]),
  FALTA.vinculoInvalido("Mar del Plata", ["L5"]),
  FALTA.listasNoLeidas("Mar del Plata"),
  FALTA.sinReferencia,
  FALTA.referenciaSinVinculo("Mar del Plata", "Tarjeta"),
  FALTA.sinCorrida("Mar del Plata"),
  FALTA.sinInforme("Luz"),
  FALTA.informeVencido("Luz"),
  FALTA.sombraPendiente("Mar del Plata", 3000, 28300),
]

describe("mensajes de la API de la fuente de precios", () => {
  it.each(mensajes.map((m) => [m]))("en usted: %s", (m) => {
    for (const re of PROHIBIDAS) expect(m.match(re), m).toBeNull()
  })

  it("los textos pedidos, tal cual", () => {
    expect(MSG_LECTURA_EN_CURSO).toBe("Ya hay una lectura de Alegra en curso. Inténtelo en unos minutos.")
    expect(FALTA.sinVinculo("mdp", ["L5"])).toBe("Falta indicar la lista de Alegra de mdp para: L5.")
    expect(FALTA.sinInforme("Luz Atlántica")).toBe("Apruebe el informe de comparación de Luz Atlántica antes de activar.")
  })
})
