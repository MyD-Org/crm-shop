import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Guardas de texto (sin montar React: acá no hay jsdom) de "Cambiar medio de pago" en la pantalla
 * de cobro en línea. La lógica de cuándo se ofrece está en `lib/cambiar-medio-pago.ts` (con tests).
 */
const fuente = readFileSync(join(__dirname, "CheckoutClient.tsx"), "utf8");

describe("CheckoutClient: cambiar medio de pago", () => {
  it("el botón sólo se renderiza detrás de puedeCambiarMedioPago (ni pagado ni cobro en vuelo) y sin cuenta corriente", () => {
    // En vuelo cuenta también el envío y la validación del banco (`cobroEnCurso`).
    expect(fuente).toContain(
      "puedeCambiarMedioPago({ pagado, pagoEnConfirmacion: pagoEnConfirmacion || cobroEnCurso }) && !esCuentaCorriente",
    );
    // Dos lugares: el cobro en línea y la pantalla de transferencia (ésta, sólo sin comprobante informado).
    expect(fuente.split(': "Cambiar medio de pago"}')).toHaveLength(3);
    expect(fuente).toContain("{!comprobanteInformado && (");
    // Cambiar el medio no es irse de la pantalla: no dispara los avisos del pedido.
    expect(fuente).toContain("omitirAvisoAlSalir();\n                  void cambiarMedio();");
  });

  it("un pendiente rescatado sin pedirlo vuelve al paso Pago (cambiarMedio) en vez de caer en el cobro del medio anterior", () => {
    // La decisión es pura (`retomaEnPasoPago`): reintento explícito, vuelta de MP y cobro en vuelo van al cobro.
    expect(fuente).toContain("setCambiarAlRetomar(aPasoPago);");
    expect(fuente).toContain("setBuscandoPendiente(!aPasoPago);");
    // Sin un frame de la pantalla de cobro: sigue el spinner hasta que `cambiarMedio` precargue el pedido.
    expect(fuente).toContain("confirmado && confirmado.pagoEnLinea && !pagado && !cambiarAlRetomar");
    expect(fuente).toContain("void cambiarMedioRef.current().finally(");
  });

  it("no cancela: confirma sobre el mismo pedido con POST /api/pedidos/:id/medio y vuelve siempre al paso Pago", () => {
    expect(fuente).not.toContain("/cancelar?para=cambiar-medio");
    expect(fuente).toContain("`/api/pedidos/${previo.id}/medio`");
    expect(fuente).toContain("if (pedidoACambiar) {");
    expect(fuente).toContain('irAPaso("pago");');
    // Un pedido retomado se precarga con su entrega y su contacto.
    expect(fuente).toContain("if (!estadoCargado && json?.entrega) precargarDelPedido(json.entrega, json.contacto);");
    expect(fuente).toContain("(pedidoACambiar !== null || (datosCompletos && facturacionCompleta && (!aDomicilio || envioDisponible)))");
  });

  it("no crea otro pedido al cambiar: la rama del cambio sale antes de POST /api/pedidos", () => {
    const cuerpo = fuente.slice(fuente.indexOf("async function confirmar()"));
    expect(cuerpo.indexOf("confirmarCambioDeMedio(pedidoACambiar, cotizacion.total)")).toBeGreaterThan(0);
    expect(cuerpo.indexOf("confirmarCambioDeMedio(pedidoACambiar, cotizacion.total)")).toBeLessThan(cuerpo.indexOf('fetchConToken("/api/pedidos"'));
  });

  it('"Volver al carrito" queda como acción secundaria chica', () => {
    expect(fuente).toContain('"Cancelando…" : "Volver al carrito"');
  });
});
