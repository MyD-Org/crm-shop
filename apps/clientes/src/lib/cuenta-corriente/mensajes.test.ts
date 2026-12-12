import { describe, expect, it } from "vitest";
import { textosDe } from "../registro";
import { mensajesCuentaCorriente } from "./mensajes";

/** Mensajes con trato de las API de cuenta corriente: usted (tienda genérica) y vos (Luz Atlántica). */
describe("mensajesCuentaCorriente", () => {
  it("usted: los textos de siempre", () => {
    const m = mensajesCuentaCorriente(textosDe("usted"));
    expect(m.ALEGRA_OCUPADO).toBe("El sistema de facturación está ocupado. Inténtelo de nuevo en unos minutos.");
    expect(m.FACTURAS_CAIDAS).toBe("No pudimos obtener sus facturas. Inténtelo de nuevo en unos minutos.");
    expect(m.PAGOS_CAIDOS).toBe("No pudimos obtener sus pagos. Inténtelo de nuevo en unos minutos.");
    expect(m.PRESUPUESTOS_CAIDOS).toBe("No pudimos obtener sus presupuestos. Inténtelo de nuevo en unos minutos.");
    expect(m.DOCUMENTO_CAIDO).toBe("No pudimos obtener el documento. Inténtelo de nuevo en unos minutos.");
    expect(m.AVISOS_CAIDOS).toBe("No pudimos obtener sus avisos. Inténtelo de nuevo en unos minutos.");
    expect(m.AVISOS_NO_MARCADOS).toBe("No pudimos marcar sus avisos como leídos. Inténtelo de nuevo en unos minutos.");
  });

  it("vos", () => {
    const m = mensajesCuentaCorriente(textosDe("vos"));
    expect(m.FACTURAS_CAIDAS).toBe("No pudimos obtener tus facturas. Probá de nuevo en unos minutos.");
    expect(m.AVISOS_NO_MARCADOS).toBe("No pudimos marcar tus avisos como leídos. Probá de nuevo en unos minutos.");
    for (const t of Object.values(m)) expect(t).not.toMatch(/\b(sus?|usted)\b|Inténtelo/);
  });
});
