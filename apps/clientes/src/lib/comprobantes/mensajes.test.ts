import { describe, expect, it } from "vitest";
import { textosDe } from "../registro";
import { mensajesComprobantes } from "./mensajes";

/** Mensajes con trato de las API de comprobantes: usted (tienda genérica) y vos (Luz Atlántica). */
describe("mensajesComprobantes", () => {
  it("usted: los textos de siempre", () => {
    const m = mensajesComprobantes(textosDe("usted"));
    expect(m.COMPROBANTES_NO_DISPONIBLE).toBe("El servicio de comprobantes no está disponible. Inténtelo de nuevo más tarde.");
    expect(m.FORMULARIO_INVALIDO).toBe("Revise los datos del formulario.");
    expect(m.LIMITE_HORARIO).toBe("Informó demasiados comprobantes en la última hora. Inténtelo de nuevo más tarde.");
    expect(m.LIMITE_DIARIO).toBe("Llegó al límite de 20 comprobantes por día. Inténtelo de nuevo mañana.");
    expect(m.INIT_CAIDO).toBe("No pudimos preparar la subida del comprobante. Inténtelo de nuevo en unos minutos.");
    expect(m.CONFIRM_CAIDO).toBe("No pudimos procesar el comprobante. Inténtelo de nuevo en unos minutos.");
    expect(m.HISTORIAL_CAIDO).toBe("No pudimos obtener sus comprobantes. Inténtelo de nuevo en unos minutos.");
    expect(m.INFORME_CC_NO_DISPONIBLE).toBe(
      "El informe de pagos de cuenta corriente no está disponible en este sitio. Comuníquese con su vendedor.",
    );
    expect(m.LIMITE_PEDIDO).toBe("Superó el límite de comprobantes. Inténtelo más tarde.");
  });

  it("vos", () => {
    const m = mensajesComprobantes(textosDe("vos"));
    expect(m.LIMITE_DIARIO).toBe("Llegaste al límite de 20 comprobantes por día. Probá de nuevo mañana.");
    expect(m.INFORME_CC_NO_DISPONIBLE).toBe(
      "El informe de pagos de cuenta corriente no está disponible en este sitio. Consultá con tu vendedor.",
    );
    for (const t of Object.values(m)) expect(t).not.toMatch(/\b(sus?|usted)\b|Inténtelo|Comuníquese/);
  });
});
