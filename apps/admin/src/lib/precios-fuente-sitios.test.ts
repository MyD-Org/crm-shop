import { describe, expect, it } from "vitest"
import { resolverSitiosDeCuentas, type CuentaParaSitio } from "./precios-fuente-sitios"

// Sitio de la tienda de cada cuenta, deducido de las tiendas del tenant (sin preguntarlo).

const ENV = {}
const P: CuentaParaSitio = { id: "p", slug: "igz", principal: true, sitioGuardado: null }
const M: CuentaParaSitio = { id: "m", slug: "mdp", principal: false, sitioGuardado: null }
const N: CuentaParaSitio = { id: "n", slug: "nqn", principal: false, sitioGuardado: null }

const tenant = (extras: Record<string, unknown>[], shopUrl = "https://central.cliente.example") => ({
  id: "tenant-a",
  shopUrl,
  shopInternalUrl: "",
  shopDestinosExtra: extras,
})
const luz = { etiqueta: "luz", url: "https://Luz.cliente.example/", marca: { nombre: "Luz Atlántica" } }
const otra = { etiqueta: "otra", url: "https://otra.cliente.example" }

const sitios = (t: ReturnType<typeof tenant> | null, cuentas: CuentaParaSitio[]) => {
  const r = resolverSitiosDeCuentas(t, cuentas, ENV)
  return Object.fromEntries(cuentas.map((c) => [c.id, [r.get(c.id)?.sitio ?? null, r.get(c.id)?.origen ?? null]]))
}

describe("resolverSitiosDeCuentas", () => {
  it("principal → sitio principal del tenant; un solo extra y una sola secundaria se emparejan (b)", () => {
    expect(sitios(tenant([luz]), [P, M])).toEqual({
      p: ["https://central.cliente.example", "principal"],
      m: ["https://luz.cliente.example", "unico"],
    })
    const r = resolverSitiosDeCuentas(tenant([luz]), [P, M], ENV)
    expect(r.get("m")?.destino?.marca).toEqual({ nombre: "Luz Atlántica" })
  })

  it("(a) el extra que declara la cuenta gana, aunque haya varios", () => {
    expect(sitios(tenant([otra, { ...luz, cuenta: "mdp" }]), [P, M, N])).toEqual({
      p: ["https://central.cliente.example", "principal"],
      m: ["https://luz.cliente.example", "declarado"],
      n: ["https://otra.cliente.example", "unico"],
    })
  })

  it("(a) una cuenta declarada que no existe no empareja ese extra con otra cuenta", () => {
    expect(sitios(tenant([{ ...luz, cuenta: "xyz" }]), [P, M])).toEqual({
      p: ["https://central.cliente.example", "principal"],
      m: [null, null],
    })
  })

  it("(b) no aplica con dos extras sin declarar o dos secundarias sin sitio", () => {
    expect(sitios(tenant([luz, otra]), [P, M]).m).toEqual([null, null])
    expect(sitios(tenant([luz]), [P, M, N])).toEqual({
      p: ["https://central.cliente.example", "principal"],
      m: [null, null],
      n: [null, null],
    })
  })

  it("(c) el sitio guardado es el respaldo, normalizado; (d) si no, sin sitio", () => {
    const m = { ...M, sitioGuardado: "https://Luz.cliente.example" }
    expect(sitios(tenant([luz, otra]), [P, m, N])).toEqual({
      p: ["https://central.cliente.example", "principal"],
      m: ["https://luz.cliente.example", "guardado"],
      n: [null, null],
    })
    expect(resolverSitiosDeCuentas(tenant([luz, otra]), [P, m], ENV).get("m")?.destino?.etiqueta).toBe("luz")
  })

  it("(c) un guardado que ya tomó otra cuenta no se repite", () => {
    const n = { ...N, sitioGuardado: "https://luz.cliente.example" }
    expect(sitios(tenant([{ ...luz, cuenta: "mdp" }]), [P, M, n])).toEqual({
      p: ["https://central.cliente.example", "principal"],
      m: ["https://luz.cliente.example", "declarado"],
      n: [null, null],
    })
  })

  it("el sitio declarado le gana al guardado de la misma cuenta", () => {
    const m = { ...M, sitioGuardado: "https://vieja.cliente.example" }
    expect(sitios(tenant([{ ...luz, cuenta: "mdp" }]), [P, m]).m).toEqual(["https://luz.cliente.example", "declarado"])
  })

  it("principal sin URL del tenant: su guardado; sin nada, sin sitio. Sin tenant, nada se deduce", () => {
    expect(sitios(tenant([], ""), [{ ...P, sitioGuardado: "https://central.cliente.example" }]).p).toEqual(["https://central.cliente.example", "guardado"])
    expect(sitios(tenant([], ""), [P]).p).toEqual([null, null])
    expect(sitios(null, [P, M])).toEqual({ p: [null, null], m: [null, null] })
  })

  it("los extras sin URL principal propia no rigen (igual que el ping)", () => {
    expect(sitios(tenant([luz], ""), [P, M]).m).toEqual([null, null])
  })
})
