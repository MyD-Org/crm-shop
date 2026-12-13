import { describe, expect, it } from "vitest";
import {
  FORMAS_PRECIO,
  leerFormaCobro,
  leerFormaPrecio,
  tipoDeForma,
  leerOpcionesCobro,
  opcionDelCobro,
  opcionHabilitada,
  opcionesAplicables,
} from "./opciones-cobro";

describe("leerOpcionesCobro", () => {
  it("filtra a las conocidas en orden canónico; lo que no es array es sin dato", () => {
    expect(leerOpcionesCobro(["cuenta_mp", "efectivo", "credito"])).toEqual(["credito", "cuenta_mp"]);
    expect(leerOpcionesCobro([])).toEqual([]);
    expect(leerOpcionesCobro(null)).toBeNull();
    expect(leerOpcionesCobro("credito")).toBeNull();
  });
});

describe("opcionesAplicables", () => {
  it("sin dato rigen las del procesador; vacío es ninguna, nunca todas", () => {
    expect(opcionesAplicables("mercadopago", undefined)).toEqual(["credito", "debito", "cuenta_mp"]);
    expect(opcionesAplicables("payway", undefined)).toEqual(["credito", "debito"]);
    expect(opcionesAplicables("mercadopago", [])).toEqual([]);
  });

  it("Payway ignora la cuenta de Mercado Pago", () => {
    expect(opcionesAplicables("payway", ["cuenta_mp", "debito"])).toEqual(["debito"]);
  });
});

describe("opcionDelCobro", () => {
  const mp = (metodoPagoId?: string, medio: "tarjeta" | "cuenta_mp" = "tarjeta") =>
    opcionDelCobro({ procesadorId: "mercadopago", medio, metodoPagoId });

  it("Mercado Pago: cuenta, débito por prefijo deb o maestro, el resto crédito", () => {
    expect(mp(undefined, "cuenta_mp")).toBe("cuenta_mp");
    expect(mp("debvisa")).toBe("debito");
    expect(mp("debmaster")).toBe("debito");
    expect(mp("debcabal")).toBe("debito");
    expect(mp("maestro")).toBe("debito");
    expect(mp("visa")).toBe("credito");
    expect(mp("naranja")).toBe("credito");
  });

  it("Mercado Pago: el tipo de tarjeta del formulario manda sobre el id", () => {
    const conTipo = (metodoPagoId: string, tipoTarjeta: string) =>
      opcionDelCobro({ procesadorId: "mercadopago", medio: "tarjeta", metodoPagoId, tipoTarjeta });
    expect(conTipo("master", "prepaid_card")).toBe("debito");
    expect(conTipo("visa", "prepaid_card")).toBe("debito");
    expect(conTipo("debvisa", "debit_card")).toBe("debito");
    expect(conTipo("visa", "credit_card")).toBe("credito");
    expect(conTipo("master", "otro_tipo")).toBe("credito");
    expect(opcionDelCobro({ procesadorId: "mercadopago", medio: "cuenta_mp", tipoTarjeta: "prepaid_card" })).toBe("cuenta_mp");
  });

  it("un id desconocido o ausente cuenta como crédito", () => {
    expect(mp("una-marca-nueva")).toBe("credito");
    expect(mp(undefined)).toBe("credito");
  });

  it("Payway: débito por la tabla de ids; crédito y lo desconocido, crédito", () => {
    const pw = (id?: string) => opcionDelCobro({ procesadorId: "payway", medio: "tarjeta", metodoPagoId: id });
    expect(pw("31")).toBe("debito"); // Visa débito
    expect(pw("1")).toBe("credito"); // Visa crédito
    expect(pw("abc")).toBe("credito");
    expect(pw(undefined)).toBe("credito");
  });
});

describe("opcionHabilitada", () => {
  it("vacío no habilita nada; sin dato habilita las del procesador", () => {
    expect(opcionHabilitada("mercadopago", [], "credito")).toBe(false);
    expect(opcionHabilitada("mercadopago", undefined, "cuenta_mp")).toBe(true);
    expect(opcionHabilitada("mercadopago", ["debito"], "credito")).toBe(false);
    expect(opcionHabilitada("payway", ["cuenta_mp"], "cuenta_mp")).toBe(false);
  });
});

describe("leerFormaCobro", () => {
  it("devuelve la forma conocida; cualquier otra cosa, null", () => {
    expect(leerFormaCobro("debito")).toBe("debito");
    expect(leerFormaCobro("cuenta_mp")).toBe("cuenta_mp");
    // Crédito en 1 pago (change `credito-un-pago`): el pedido retomado abre en su card.
    expect(leerFormaCobro("credito_1pago")).toBe("credito_1pago");
    for (const v of ["efectivo", "", null, undefined, 3, {}]) expect(leerFormaCobro(v)).toBeNull();
  });
});

describe("formas de precio (change credito-un-pago)", () => {
  it("FORMAS_PRECIO suma credito_1pago a las opciones de cobro", () => {
    expect(FORMAS_PRECIO).toEqual(["credito", "credito_1pago", "debito", "cuenta_mp"]);
  });

  it("tipoDeForma: crédito en 1 pago es una tarjeta de crédito; el resto, la misma", () => {
    expect(tipoDeForma("credito_1pago")).toBe("credito");
    expect(tipoDeForma("credito")).toBe("credito");
    expect(tipoDeForma("debito")).toBe("debito");
    expect(tipoDeForma("cuenta_mp")).toBe("cuenta_mp");
  });

  it("leerFormaPrecio: la conocida o null", () => {
    expect(leerFormaPrecio("credito_1pago")).toBe("credito_1pago");
    expect(leerFormaPrecio("debito")).toBe("debito");
    expect(leerFormaPrecio("efectivo")).toBeNull();
    expect(leerFormaPrecio(null)).toBeNull();
    expect(leerFormaPrecio(3)).toBeNull();
  });
});
