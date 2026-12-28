import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  formaDeOpcionMercadoPago,
  modalidadesPaywayHabilitadas,
  opcionDeFormaMercadoPago,
  opcionesMercadoPagoHabilitadas,
  tipoTarjetaDeOpcion,
} from "./pago-opciones";

describe("opcionesMercadoPagoHabilitadas (formas de pago del admin, migración 0073 del CRM)", () => {
  it("sin dato: las tres, en el orden de la pantalla", () => {
    expect(opcionesMercadoPagoHabilitadas(undefined)).toEqual(["credito", "debito", "cuenta"]);
  });

  it("sólo débito: el formulario ofrece únicamente débito", () => {
    expect(opcionesMercadoPagoHabilitadas(["debito"])).toEqual(["debito"]);
  });

  it("sin cuenta de Mercado Pago: no aparece y las tarjetas sí", () => {
    expect(opcionesMercadoPagoHabilitadas(["credito", "debito"])).toEqual(["credito", "debito"]);
  });
});

describe("crédito en 1 pago (change credito-un-pago)", () => {
  it("sólo con split y crédito habilitado aparece la opción de 1 pago", () => {
    expect(opcionesMercadoPagoHabilitadas(undefined, true)).toEqual(["credito", "credito_1pago", "debito", "cuenta"]);
    expect(opcionesMercadoPagoHabilitadas(["debito", "cuenta_mp"], true)).toEqual(["debito", "cuenta"]);
    expect(opcionesMercadoPagoHabilitadas(undefined, false)).toEqual(["credito", "debito", "cuenta"]);
  });

  it("su forma es credito_1pago y un pedido con esa forma abre en ella", () => {
    expect(formaDeOpcionMercadoPago("credito_1pago")).toBe("credito_1pago");
    expect(opcionDeFormaMercadoPago("credito_1pago", ["credito", "credito_1pago", "debito"])).toBe("credito_1pago");
  });

  it("el tipo de tarjeta del formulario: crédito en 1 pago es crédito", () => {
    expect(tipoTarjetaDeOpcion("credito_1pago")).toBe("credito");
    expect(tipoTarjetaDeOpcion("credito")).toBe("credito");
    expect(tipoTarjetaDeOpcion("debito")).toBe("debito");
  });
});

describe("modalidadesPaywayHabilitadas", () => {
  it("sin dato: crédito y débito; sin crédito: sólo débito; la cuenta de Mercado Pago no cuenta", () => {
    expect(modalidadesPaywayHabilitadas(undefined)).toEqual(["credito", "debito"]);
    expect(modalidadesPaywayHabilitadas(["debito", "cuenta_mp"])).toEqual(["debito"]);
  });
});

describe("forma de pago de cada opción (listas por forma)", () => {
  it("la opción de Mercado Pago y su forma de pago se corresponden", () => {
    expect(formaDeOpcionMercadoPago("credito")).toBe("credito");
    expect(formaDeOpcionMercadoPago("debito")).toBe("debito");
    expect(formaDeOpcionMercadoPago("cuenta")).toBe("cuenta_mp");
    expect(opcionDeFormaMercadoPago("cuenta_mp", ["credito", "debito", "cuenta"])).toBe("cuenta");
  });

  it("la pestaña inicial es la forma del pedido si sigue habilitada; si no, null", () => {
    expect(opcionDeFormaMercadoPago("debito", ["credito", "debito"])).toBe("debito");
    expect(opcionDeFormaMercadoPago("cuenta_mp", ["credito", "debito"])).toBeNull();
    expect(opcionDeFormaMercadoPago(null, ["credito", "debito"])).toBeNull();
  });
});

/** Guardas de código fuente (el proyecto de unit tests corre en `node`, sin montar React). */
describe("los formularios y el checkout usan las formas habilitadas", () => {
  const leer = (ruta: string) => readFileSync(fileURLToPath(new URL(ruta, import.meta.url)), "utf8");

  it("Mercado Pago y Payway filtran sus opciones por lo habilitado", () => {
    expect(leer("./PagoMercadoPago.tsx")).toMatch(/const opciones = todas\.filter\(\(o\) => habilitadas\.includes/);
    expect(leer("./PagoPayway.tsx")).toMatch(/const opciones = todas\.filter\(\(o\) => habilitadas\.includes/);
  });

  it("el checkout pasa las formas del medio a los dos formularios", () => {
    const checkout = leer("./CheckoutClient.tsx");
    expect(checkout.match(/opcionesCobro=\{opcionesCobroDe\(confirmado\.procesador\)\}/g)).toHaveLength(2);
  });

  it("abren directo en la forma elegida (sin «¿Cómo quiere pagar?» ni cambio de pestaña)", () => {
    const mp = leer("./PagoMercadoPago.tsx");
    const pw = leer("./PagoPayway.tsx");
    for (const f of [mp, pw]) {
      expect(f).not.toContain("<RadioGroup");
      expect(f).not.toContain("cambiarFormaDelPedido");
      expect(f).toContain("<OpcionElegida opcion={elegida} />");
    }
    expect(mp).toContain("formaFija ?? formaCobroPedido");
    expect(pw).toContain("formaFija ?? formaCobroPedido");
    // El cobro siempre declara la forma que se paga: sin ella el servidor volvería a la de por defecto.
    expect(mp).toMatch(/forma: formaDeOpcionMercadoPago\(opcion\)/);
    expect(pw).toMatch(/forma: modalidad,/);
  });

  it("el checkout le dice a Mercado Pago si el crédito en 1 pago va aparte (split)", () => {
    const checkout = leer("./CheckoutClient.tsx");
    expect(checkout).toContain("creditoEnCuotas={creditoEnCuotasDe(confirmado)}");
    expect(checkout).toContain('p.formaCobro === "credito_1pago"');
  });

  it("el checkout pasa la forma congelada del pedido a los tres formularios (Payway, Nave, Mercado Pago)", () => {
    const checkout = leer("./CheckoutClient.tsx");
    expect(checkout.match(/formaCobroPedido=\{confirmado\.formaCobro \?\? null\}/g)).toHaveLength(3);
  });

  it("el checkout cotiza y crea el pedido con la forma inicial del medio (el total visto = el del pedido)", () => {
    const checkout = leer("./CheckoutClient.tsx");
    expect(checkout).toContain("formaInicialDelMedio(medioSel)");
    // El pedido congela la forma de la card elegida (con o sin precios por forma).
    expect(checkout).toContain("const formaDelPedido = esCuentaCorriente ? null : (formaDelMedio ?? opcionSel?.forma ?? null);");
    expect(checkout.match(/\.\.\.\(formaDelPedido \? \{ forma: formaDelPedido \} : \{\}\)/g)).toHaveLength(2);
  });
});
