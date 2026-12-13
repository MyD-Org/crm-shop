import { describe, expect, it } from "vitest";
import { opcionCupon } from "./aplicar";

describe("opcionCupon", () => {
  it("crédito en 1 pago cuenta como crédito para el cupón (change credito-un-pago)", () => {
    expect(opcionCupon("mercadopago", "credito_1pago", 1)).toEqual({
      slug: "mercadopago",
      forma: "credito",
      cuotasSinInteres: false,
      conFormas: true,
    });
  });

  it("las demás formas viajan igual; sin forma, null", () => {
    expect(opcionCupon("mercadopago", "debito", 1).forma).toBe("debito");
    expect(opcionCupon("mercadopago", "credito", 3)).toMatchObject({ forma: "credito", cuotasSinInteres: true });
    expect(opcionCupon("transferencia", null, null)).toMatchObject({ forma: null, conFormas: false });
  });
});
