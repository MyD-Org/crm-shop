import { describe, it, expect } from "vitest"
import { validarReglaGratis, nombreDeEtiqueta, type ReglaGratisDto } from "@/lib/envio-gratis-validacion"

// Validación de una regla de envío gratis (change `envio-gratis-por-zona`, R1). Datos inventados.

const MDP = { tipo: "localidad", georefId: "0642008001", etiqueta: "Mar del Plata — Buenos Aires", abreviaturas: ["MDP"] }
const BATAN = { tipo: "localidad", georefId: "0642008002", etiqueta: "Batán — Buenos Aires", abreviaturas: [] }

const regla = (extra: Record<string, unknown> = {}) => ({ nombre: "Mar del Plata", activo: true, minimo: "82644,63", destinos: [MDP], ...extra })

const otra = (nombre: string, destinos: ReglaGratisDto["destinos"]): ReglaGratisDto => ({ id: `id-${nombre}`, nombre, activo: true, orden: 0, minimo: null, destinos })

describe("validarReglaGratis: campos", () => {
  it("una regla de localidad válida se normaliza (mínimo, provincia, nombre y abreviaturas)", () => {
    const r = validarReglaGratis(regla(), [])
    expect(r).toEqual({
      ok: true,
      regla: {
        nombre: "Mar del Plata",
        activo: true,
        orden: 0,
        minimo: 82644.63,
        destinos: [
          {
            tipo: "localidad",
            provinciaClave: "buenosaires",
            georefId: "0642008001",
            etiqueta: "Mar del Plata — Buenos Aires",
            nombreNorm: "mardelplata",
            abreviaturas: ["mdp"],
          },
        ],
      },
    })
  })

  it("nombre vacío o de más de 60 caracteres", () => {
    expect(validarReglaGratis(regla({ nombre: "  " }), [])).toEqual({ ok: false, campo: "nombre", error: "Ingrese un nombre para la regla." })
    const largo = validarReglaGratis(regla({ nombre: "x".repeat(61) }), [])
    expect(largo).toMatchObject({ ok: false, campo: "nombre" })
  })

  it("sin destinos o con más de 200", () => {
    expect(validarReglaGratis(regla({ destinos: [] }), [])).toEqual({ ok: false, campo: "destinos", error: "Indique al menos un destino." })
    const muchas = Array.from({ length: 201 }, (_, i) => ({ tipo: "localidad", georefId: String(1000 + i), etiqueta: `L${i} — Buenos Aires` }))
    expect(validarReglaGratis(regla({ destinos: muchas }), [])).toMatchObject({ ok: false, campo: "destinos" })
  })

  it("mínimo: null o vacío = sin mínimo; cero o negativo rechazado; hasta 2 decimales", () => {
    expect(validarReglaGratis(regla({ minimo: null }), [])).toMatchObject({ ok: true, regla: { minimo: null } })
    expect(validarReglaGratis(regla({ minimo: "" }), [])).toMatchObject({ ok: true, regla: { minimo: null } })
    expect(validarReglaGratis(regla({ minimo: 50000 }), [])).toMatchObject({ ok: true, regla: { minimo: 50000 } })
    expect(validarReglaGratis(regla({ minimo: 0 }), [])).toEqual({ ok: false, campo: "minimo", error: "El mínimo debe ser mayor a cero." })
    expect(validarReglaGratis(regla({ minimo: -5 }), [])).toEqual({ ok: false, campo: "minimo", error: "El mínimo debe ser mayor a cero." })
    expect(validarReglaGratis(regla({ minimo: "10,123" }), [])).toMatchObject({ ok: false, campo: "minimo" })
    expect(validarReglaGratis(regla({ minimo: "abc" }), [])).toMatchObject({ ok: false, campo: "minimo" })
  })

  it("activo no booleano o cuerpo roto", () => {
    expect(validarReglaGratis(regla({ activo: "si" }), [])).toMatchObject({ ok: false, campo: "activo" })
    expect(validarReglaGratis(null, [])).toMatchObject({ ok: false, campo: "body" })
  })

  it("destinos de tipos distintos en la misma regla se rechazan", () => {
    const r = validarReglaGratis(regla({ destinos: [{ tipo: "pais" }, MDP] }), [])
    expect(r).toMatchObject({ ok: false, campo: "destinos" })
  })

  it("provincias por nombre o clave; una desconocida es error", () => {
    const r = validarReglaGratis(regla({ destinos: [{ tipo: "provincia", provincia: "Córdoba" }, { tipo: "provincia", provinciaClave: "buenosaires" }] }), [])
    expect(r).toMatchObject({ ok: true, regla: { destinos: [{ tipo: "provincia", provinciaClave: "cordoba" }, { tipo: "provincia", provinciaClave: "buenosaires" }] } })
    expect(validarReglaGratis(regla({ destinos: [{ tipo: "provincia", provincia: "Narnia" }] }), [])).toMatchObject({ ok: false, campo: "destinos" })
  })

  it("localidad mal formada (georefId) o sin provincia reconocible", () => {
    expect(validarReglaGratis(regla({ destinos: [{ ...MDP, georefId: "abc" }] }), [])).toMatchObject({ ok: false, campo: "destinos" })
    expect(validarReglaGratis(regla({ destinos: [{ ...MDP, etiqueta: "Mar del Plata" }] }), [])).toMatchObject({ ok: false, campo: "destinos" })
  })

  it("abreviaturas: más de 10 o de más de 20 caracteres", () => {
    const muchas = Array.from({ length: 11 }, (_, i) => `a${i}`)
    expect(validarReglaGratis(regla({ destinos: [{ ...MDP, abreviaturas: muchas }] }), [])).toMatchObject({ ok: false, campo: "destinos" })
    expect(validarReglaGratis(regla({ destinos: [{ ...MDP, abreviaturas: ["x".repeat(21)] }] }), [])).toMatchObject({ ok: false, campo: "destinos" })
  })
})

describe("validarReglaGratis: duplicados", () => {
  it("localidad repetida dentro de la regla", () => {
    expect(validarReglaGratis(regla({ destinos: [MDP, MDP] }), [])).toMatchObject({ ok: false, campo: "destinos" })
  })

  it("localidad que ya está en otra regla del tenant", () => {
    const otras = [otra("Costa", [{ tipo: "localidad", provinciaClave: "buenosaires", georefId: "0642008001", etiqueta: "Mar del Plata — Buenos Aires", abreviaturas: [] }])]
    expect(validarReglaGratis(regla(), otras)).toEqual({
      ok: false,
      campo: "destinos",
      error: "La localidad «Mar del Plata» ya está en la regla «Costa». Quítela de una de las dos.",
    })
  })

  it("«Todo el país» en otra regla", () => {
    const otras = [otra("Nacional", [{ tipo: "pais", provinciaClave: null, georefId: null, etiqueta: null, abreviaturas: [] }])]
    expect(validarReglaGratis(regla({ destinos: [{ tipo: "pais" }] }), otras)).toEqual({
      ok: false,
      campo: "destinos",
      error: "«Todo el país» ya está en la regla «Nacional».",
    })
  })

  it("provincia que ya está en otra regla", () => {
    const otras = [otra("Interior", [{ tipo: "provincia", provinciaClave: "cordoba", georefId: null, etiqueta: null, abreviaturas: [] }])]
    expect(validarReglaGratis(regla({ destinos: [{ tipo: "provincia", provinciaClave: "cordoba" }] }), otras)).toMatchObject({
      ok: false,
      campo: "destinos",
      error: "La provincia «Córdoba» ya está en la regla «Interior». Quítela de una de las dos.",
    })
  })

  it("abreviatura ya usada en la misma provincia por otra regla", () => {
    const otras = [otra("Costa", [{ tipo: "localidad", provinciaClave: "buenosaires", georefId: "999", etiqueta: "Miramar — Buenos Aires", abreviaturas: ["mdp"] }])]
    expect(validarReglaGratis(regla(), otras)).toEqual({
      ok: false,
      campo: "destinos",
      error: "La abreviatura «mdp» ya se usa en «Costa» (Buenos Aires).",
    })
  })

  it("la misma abreviatura en otra provincia no choca", () => {
    const otras = [otra("Cuyo", [{ tipo: "localidad", provinciaClave: "mendoza", georefId: "999", etiqueta: "Maipú — Mendoza", abreviaturas: ["mdp"] }])]
    expect(validarReglaGratis(regla(), otras)).toMatchObject({ ok: true })
  })

  it("abreviatura repetida entre dos localidades de la misma regla", () => {
    const r = validarReglaGratis(regla({ destinos: [MDP, { ...BATAN, abreviaturas: ["mdp"] }] }), [])
    expect(r).toMatchObject({ ok: false, campo: "destinos" })
  })
})

describe("nombreDeEtiqueta", () => {
  it("saca la provincia y el partido", () => {
    expect(nombreDeEtiqueta("Mar del Plata (General Pueyrredón) — Buenos Aires")).toBe("Mar del Plata")
    expect(nombreDeEtiqueta("Batán — Buenos Aires")).toBe("Batán")
  })
})
