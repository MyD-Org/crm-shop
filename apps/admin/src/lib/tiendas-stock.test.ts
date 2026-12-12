import { describe, expect, it } from "vitest"
import type { CuentaDto, CuentasYAsignaciones } from "./alegra-cuentas-repo"
import { claveTienda, sucursalesDeTienda, tiendaDeSucursal } from "./tiendas-stock"

// Sucursales propias de cada tienda en la pantalla de Sucursales (tiendas-separadas, S1).

const cuenta = (slug: string, principal = false): CuentaDto => ({
  slug,
  nombre: slug,
  cuit: "",
  principal,
  activa: true,
  mock: false,
  email: "",
  tokenConfigurado: false,
  tokenUltimos4: null,
})

const cuentas: CuentasYAsignaciones = {
  cuentas: [cuenta("igz", true), cuenta("mdp")],
  asignaciones: { igz: "igz", mdp: "mdp", "mdp-centro": "mdp", suelta: null },
}
const sucursales = [{ slug: "igz" }, { slug: "mdp" }, { slug: "suelta" }, { slug: "mdp-centro" }]

describe("tiendas-stock", () => {
  it("la principal se identifica como 'principal'; las secundarias por su slug", () => {
    expect(claveTienda({ principal: true, slug: "igz" })).toBe("principal")
    expect(claveTienda({ principal: false, slug: "mdp" })).toBe("mdp")
  })

  it("tienda de cada sucursal según su cuenta de Alegra (null sin cuenta)", () => {
    expect(tiendaDeSucursal("igz", cuentas)).toBe("principal")
    expect(tiendaDeSucursal("mdp-centro", cuentas)).toBe("mdp")
    expect(tiendaDeSucursal("suelta", cuentas)).toBeNull()
    expect(tiendaDeSucursal("no-existe", cuentas)).toBeNull()
  })

  it("sucursales propias de cada tienda, en el orden recibido", () => {
    expect(sucursalesDeTienda("principal", sucursales, cuentas).map((s) => s.slug)).toEqual(["igz"])
    expect(sucursalesDeTienda("mdp", sucursales, cuentas).map((s) => s.slug)).toEqual(["mdp", "mdp-centro"])
    expect(sucursalesDeTienda("otra", sucursales, cuentas)).toEqual([])
  })
})
