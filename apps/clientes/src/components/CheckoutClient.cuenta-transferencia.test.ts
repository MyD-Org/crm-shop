import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Guardas de texto del checkout con los datos de la cuenta para transferir (change
 * `pago-transferencia-comprobante`): ya no promete "Le enviamos el CBU", pide la cuenta junto con
 * la cotización cuando el medio es Transferencia, la muestra solo en Pedido recibido con lo que devolvió el pedido.
 */
const fuente = readFileSync(join(__dirname, "CheckoutClient.tsx"), "utf8");

describe("CheckoutClient: cuenta para transferir", () => {
  it("elimina el copy viejo del CBU", () => {
    expect(fuente).not.toContain("Le enviamos el CBU");
  });

  it("pide la cuenta con la cotización sólo si el medio es transferencia, y recotiza al cambiar el local", () => {
    expect(fuente).toContain("const conCuenta = pagoParaEnviar === SLUG_TRANSFERENCIA;");
    expect(fuente).toContain("conCuenta,");
    expect(fuente).toContain("sucursalRetiro: localParaCuenta,");
  });

  it("NO muestra los datos de la cuenta antes de confirmar el pedido (solo en Pedido recibido)", () => {
    expect(fuente).not.toContain("BloqueCuentaPago");
    expect(fuente.match(/<CuentaTransferencia /g)?.length).toBe(1);
  });

  it("el pie del resumen con transferencia avisa que los datos aparecen al confirmar; otros medios mantienen su texto", () => {
    expect(fuente).toMatch(/\? pieTransferencia\(r\)\s*: opcionSel\?\.forma === "cuenta_mp"\s*\? pieCuentaMp\(r\)\s*: pieDelMedioCon\(medioSel, r\)/);
  });

  it("la pantalla de transferencia usa la cuenta congelada que devolvió el pedido", () => {
    expect(fuente).toContain("cuentaPago: json.cuentaPago ?? null,");
    expect(fuente).toContain("const cuenta = confirmado.cuentaPago ?? null;");
    expect(fuente).toContain("<CuentaTransferencia cuenta={cuenta} importe={confirmado.total} />");
  });

  it("Pedido recibido: una acción principal, secundarias chicas y sin textos redundantes", () => {
    expect(fuente).not.toContain("Medio de pago elegido:");
    expect(fuente).toContain('<Button variant="outline">Ver mis pedidos</Button>');
    expect(fuente).toContain('<Button variant="ghost">Seguir comprando</Button>');
    // El plazo de contacto se omite con transferencia (lo da el texto del comprobante) y WhatsApp es un enlace chico.
    expect(fuente).toContain("<PedidoContacto contacto={confirmado.contacto} centrado enlaceChico mostrarPlazo={false} />");
  });

  it("transferencia: pasos numerados, sin etiqueta de estado y con el comprobante en el paso 2", () => {
    expect(fuente).toContain('r("Transfiera para confirmar su pedido", "Transferí para confirmar tu pedido")');
    expect(fuente).toContain('titulo={r("Transfiera el importe exacto", "Transferí el importe exacto")}');
    expect(fuente).toContain('titulo={r("Envíenos el comprobante", "Mandanos el comprobante")} hecho={comprobanteInformado}');
    expect(fuente).not.toContain("Falta el pago");
  });
});
