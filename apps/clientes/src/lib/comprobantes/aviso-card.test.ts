import { describe, expect, it } from "vitest";
import { SLUG_TRANSFERENCIA } from "../cuentas-bancarias";
import { textosDe } from "../registro";
import { avisoComprobante, textosAvisoComprobante } from "./aviso-card";

const base = { pagoMetodoSlug: SLUG_TRANSFERENCIA, pagoEstado: "pendiente", estado: "pendiente" };

describe("avisoComprobante", () => {
  it("falta: transferencia pendiente sin comprobantes informados", () => {
    expect(avisoComprobante({ ...base, comprobanteInformado: false })).toBe("falta");
    expect(avisoComprobante({ ...base })).toBe("falta");
  });
  it("en_revision: transferencia pendiente con un comprobante informado", () => {
    expect(avisoComprobante({ ...base, comprobanteInformado: true })).toBe("en_revision");
  });
  it("null si el pago ya está registrado", () => {
    expect(avisoComprobante({ ...base, pagoEstado: "pagado", comprobanteInformado: true })).toBeNull();
    expect(avisoComprobante({ ...base, pagoEstado: "pagado" })).toBeNull();
  });
  it("null si está cancelado", () => {
    expect(avisoComprobante({ ...base, estado: "cancelado" })).toBeNull();
    expect(avisoComprobante({ ...base, estado: "cancelado", comprobanteInformado: true })).toBeNull();
  });
  it("null si no es transferencia", () => {
    expect(avisoComprobante({ ...base, pagoMetodoSlug: "mercadopago" })).toBeNull();
    expect(avisoComprobante({ pagoEstado: "pendiente", estado: "pendiente" })).toBeNull();
  });
  it("null si el pago falló", () => {
    expect(avisoComprobante({ ...base, pagoEstado: "fallido" })).toBeNull();
  });
  it("los textos van con el trato de la marca: usted (genérica) y vos (Luz Atlántica)", () => {
    const usted = textosAvisoComprobante(textosDe("usted"));
    expect(usted.falta).toContain("Súbalo");
    expect(usted.en_revision).toBe("Recibimos su comprobante. Le avisaremos cuando registremos el pago.");
    const vos = textosAvisoComprobante(textosDe("vos"));
    expect(vos.falta).toBe(
      "Falta el comprobante de la transferencia. Subilo dentro de las 24 h hábiles para que no se cancele tu pedido.",
    );
    expect(vos.en_revision).toBe("Recibimos tu comprobante. Te avisamos cuando registremos el pago.");
  });
});
