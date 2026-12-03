import { describe, expect, it } from "vitest"
import type { AlegraProduct } from "./alegra"
import { paresConIvaDistinto } from "./alegra-sync-cuenta"

// Pares con alícuota de IVA distinta entre la principal y la cuenta (para el informe de E3).

const item = (alegraId: string, iva: number | null) => ({ alegraId, code: `C-${alegraId}`, name: `Ítem ${alegraId}`, ivaPorcentaje: iva }) as AlegraProduct

describe("paresConIvaDistinto", () => {
  it("lista sólo los pares con alícuota distinta (null = sin alícuota), sin repetir, ordenados", () => {
    const items = new Map([
      ["m1", item("m1", 21)],
      ["m2", item("m2", 10.5)],
      ["m3", item("m3", null)],
    ])
    const iva = new Map<string, number | string | null>([
      ["A1", "21.00"],
      ["A2", "21.00"],
      ["A3", "21"],
    ])
    const r = paresConIvaDistinto(
      [
        { alegraId: "A3", itemIdCuenta: "m3" },
        { alegraId: "A1", itemIdCuenta: "m1" },
        { alegraId: "A2", itemIdCuenta: "m2" },
        { alegraId: "A2", itemIdCuenta: "m2" },
        { alegraId: "A9", itemIdCuenta: "m1" },
        { alegraId: "A1", itemIdCuenta: "zz" },
      ],
      iva,
      items,
    )
    expect(r).toEqual([
      { alegraId: "A2", itemIdCuenta: "m2", codigo: "C-m2", nombre: "Ítem m2", ivaPrincipal: 21, ivaCuenta: 10.5 },
      { alegraId: "A3", itemIdCuenta: "m3", codigo: "C-m3", nombre: "Ítem m3", ivaPrincipal: 21, ivaCuenta: null },
    ])
  })
})
