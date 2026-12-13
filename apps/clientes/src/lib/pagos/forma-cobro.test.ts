import { describe, expect, it } from "vitest";
import { formaDelTipoInfo, motivoCuotasDeForma, motivoFormaDistinta } from "./forma-cobro";

describe("formaDelTipoInfo", () => {
  it("mapea los tipos conocidos", () => {
    expect(formaDelTipoInfo("credito")).toBe("credito");
    expect(formaDelTipoInfo("debito")).toBe("debito");
    expect(formaDelTipoInfo("prepaga")).toBe("debito");
    expect(formaDelTipoInfo("dinero_en_cuenta")).toBe("cuenta_mp");
  });
  it("tipo ausente o desconocido no mapea", () => {
    expect(formaDelTipoInfo(undefined)).toBeNull();
    expect(formaDelTipoInfo(null)).toBeNull();
    expect(formaDelTipoInfo("ticket")).toBeNull();
  });
});

describe("motivoFormaDistinta", () => {
  it("acusa cuando el tipo real difiere de la forma congelada", () => {
    expect(motivoFormaDistinta("debito", "credito")).toBe("forma_distinta");
    expect(motivoFormaDistinta("credito", "debito")).toBe("forma_distinta");
    expect(motivoFormaDistinta("cuenta_mp", "credito")).toBe("forma_distinta");
  });
  it("coincide: no acusa", () => {
    expect(motivoFormaDistinta("credito", "credito")).toBeNull();
    expect(motivoFormaDistinta("cuenta_mp", "dinero_en_cuenta")).toBeNull();
  });
  it("prepaga cuenta como débito", () => {
    expect(motivoFormaDistinta("debito", "prepaga")).toBeNull();
    expect(motivoFormaDistinta("credito", "prepaga")).toBe("forma_distinta");
  });
  it("tipo ausente no acusa", () => {
    expect(motivoFormaDistinta("debito", undefined)).toBeNull();
    expect(motivoFormaDistinta("debito", "ticket")).toBeNull();
  });
  it("forma_cobro NULL nunca acusa", () => {
    expect(motivoFormaDistinta(null, "credito")).toBeNull();
    expect(motivoFormaDistinta(undefined, "debito")).toBeNull();
  });
});

describe("crédito en 1 pago (change credito-un-pago)", () => {
  it("motivoFormaDistinta compara por tipo de tarjeta: credito_1pago es crédito", () => {
    expect(motivoFormaDistinta("credito_1pago", "credito")).toBeNull();
    expect(motivoFormaDistinta("credito_1pago", "debito")).toBe("forma_distinta");
    expect(motivoFormaDistinta("credito_1pago", "prepaga")).toBe("forma_distinta");
  });

  it("credito_1pago cobrado en 2 o más cuotas: forma_distinta", () => {
    expect(motivoFormaDistinta("credito_1pago", "credito", { cuotas: 6 })).toBe("forma_distinta");
    expect(motivoFormaDistinta("credito_1pago", "credito", { cuotas: 1 })).toBeNull();
    // Cuotas no informadas: no se acusa.
    expect(motivoFormaDistinta("credito_1pago", "credito", {})).toBeNull();
  });

  it("crédito en cuotas con split cobrado en 1 pago: forma_distinta; sin split, no", () => {
    expect(motivoFormaDistinta("credito", "credito", { cuotas: 1, creditoEnCuotas: true })).toBe("forma_distinta");
    expect(motivoFormaDistinta("credito", "credito", { cuotas: 6, creditoEnCuotas: true })).toBeNull();
    expect(motivoFormaDistinta("credito", "credito", { cuotas: 1, creditoEnCuotas: false })).toBeNull();
    expect(motivoFormaDistinta("credito", "credito", { cuotas: 1 })).toBeNull();
  });

  it("motivoCuotasDeForma (pre-cobro): credito_1pago exige 1 cuota; crédito con split, 2 o más", () => {
    expect(motivoCuotasDeForma("credito_1pago", false, 1)).toBeNull();
    expect(motivoCuotasDeForma("credito_1pago", true, 1)).toBeNull();
    expect(motivoCuotasDeForma("credito_1pago", true, 6)).toBe("cuotas_distintas");
    expect(motivoCuotasDeForma("credito", true, 1)).toBe("cuotas_distintas");
    expect(motivoCuotasDeForma("credito", true, 3)).toBeNull();
    // Sin split, crédito en 1 pago es lo de siempre.
    expect(motivoCuotasDeForma("credito", false, 1)).toBeNull();
    expect(motivoCuotasDeForma("debito", true, 1)).toBeNull();
    expect(motivoCuotasDeForma(null, true, 1)).toBeNull();
  });
});
