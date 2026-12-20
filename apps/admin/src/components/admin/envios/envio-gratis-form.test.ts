import { describe, it, expect } from "vitest"
import {
  formDesdeRegla,
  formVacio,
  payloadDeForm,
  resumenDestinos,
  textoMinimo,
  textoMinimoDeForm,
} from "@/components/admin/envios/envio-gratis-form"
import { validarReglaGratis, type ReglaGratisDto } from "@/lib/envio-gratis-validacion"

// Form puro del editor de reglas de envío gratis (change `envio-gratis-por-zona`, R1).

const MDP = { tipo: "localidad" as const, provinciaClave: "buenosaires", georefId: "0642008001", etiqueta: "Mar del Plata — Buenos Aires", abreviaturas: ["mdp"] }
const BATAN = { tipo: "localidad" as const, provinciaClave: "buenosaires", georefId: "0642008002", etiqueta: "Batán — Buenos Aires", abreviaturas: [] }
const regla: ReglaGratisDto = { id: "r1", nombre: "Mar del Plata", activo: true, orden: 0, minimo: 82644.63, destinos: [MDP] }

describe("estado del form ↔ payload", () => {
  it("una regla de localidad va y vuelve, y el payload pasa la validación", () => {
    const f = formDesdeRegla(regla)
    expect(f).toEqual({
      nombre: "Mar del Plata",
      activo: true,
      tipo: "localidad",
      provincias: [],
      localidades: [{ georefId: "0642008001", etiqueta: "Mar del Plata — Buenos Aires", provinciaClave: "buenosaires", abreviaturas: "mdp" }],
      minimoModo: "desde",
      minimo: "82644,63",
    })
    const p = payloadDeForm(f)
    expect(p).toEqual({
      nombre: "Mar del Plata",
      activo: true,
      minimo: "82644,63",
      destinos: [{ tipo: "localidad", georefId: "0642008001", etiqueta: "Mar del Plata — Buenos Aires", provinciaClave: "buenosaires", abreviaturas: ["mdp"] }],
    })
    expect(validarReglaGratis(p, [])).toMatchObject({ ok: true, regla: { minimo: 82644.63 } })
  })

  it("sin mínimo → minimo null; provincias y país mandan sólo su tipo", () => {
    const prov = { ...formVacio(), nombre: "Interior", tipo: "provincia" as const, provincias: ["cordoba", "salta"], minimoModo: "sin_minimo" as const, minimo: "1000" }
    expect(payloadDeForm(prov)).toEqual({
      nombre: "Interior",
      activo: true,
      minimo: null,
      destinos: [
        { tipo: "provincia", provinciaClave: "cordoba" },
        { tipo: "provincia", provinciaClave: "salta" },
      ],
    })
    const pais = { ...prov, tipo: "pais" as const }
    expect(payloadDeForm(pais).destinos).toEqual([{ tipo: "pais" }])
  })

  it("una regla de país se lee como tipo país; el form vacío arranca activo y sin mínimo", () => {
    expect(formDesdeRegla({ ...regla, minimo: null, destinos: [{ tipo: "pais", provinciaClave: null, georefId: null, etiqueta: null, abreviaturas: [] }] })).toMatchObject({
      tipo: "pais",
      minimoModo: "sin_minimo",
      minimo: "",
    })
    expect(formVacio()).toMatchObject({ nombre: "", activo: true, minimoModo: "sin_minimo" })
  })
})

describe("resúmenes", () => {
  it("destinos", () => {
    expect(resumenDestinos([{ tipo: "pais", provinciaClave: null, georefId: null, etiqueta: null, abreviaturas: [] }])).toBe("Todo el país")
    expect(
      resumenDestinos([
        { tipo: "provincia", provinciaClave: "buenosaires", georefId: null, etiqueta: null, abreviaturas: [] },
        { tipo: "provincia", provinciaClave: "cordoba", georefId: null, etiqueta: null, abreviaturas: [] },
      ]),
    ).toBe("Buenos Aires y Córdoba")
    expect(resumenDestinos([MDP, BATAN])).toBe("Mar del Plata y Batán")
    const muchas = Array.from({ length: 7 }, (_, i) => ({ ...BATAN, georefId: String(i), etiqueta: `Pueblo ${i} — Buenos Aires` }))
    expect(resumenDestinos(muchas)).toBe("Pueblo 0, Pueblo 1, Pueblo 2, Pueblo 3, Pueblo 4 y 2 más")
    expect(resumenDestinos([])).toBe("Sin destinos")
  })

  it("mínimo: sin impuestos y ≈ con IVA (× 1,21)", () => {
    expect(textoMinimo(null)).toBe("Sin mínimo")
    expect(textoMinimo(82644.63)).toBe("Desde $82.644,63 sin impuestos · ≈ $100.000 con IVA")
  })

  it("mínimo del form: vacío o inválido no muestra el equivalente", () => {
    expect(textoMinimoDeForm({ ...formVacio(), minimoModo: "desde", minimo: "82644,63" })).toBe("Desde $82.644,63 sin impuestos · ≈ $100.000 con IVA")
    expect(textoMinimoDeForm({ ...formVacio(), minimoModo: "desde", minimo: "abc" })).toBeNull()
    expect(textoMinimoDeForm({ ...formVacio(), minimoModo: "sin_minimo" })).toBe("Sin mínimo")
  })
})
