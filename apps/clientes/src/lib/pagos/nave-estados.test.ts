/**
 * Mapeo puro de estados de Nave (design-2 de `cobro-nave`, tablas «Pago Nave» e «Intención»).
 *
 * Los fixtures de `__fixtures__/nave/` están armados con la documentación pública de Nave y el plugin
 * oficial de WooCommerce: son PROVISORIOS hasta la rebanada R6, que los reemplaza por capturas saneadas
 * del sandbox.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import aprobadoGalicia3 from "./__fixtures__/nave/pago-aprobado-credito-galicia-3-sin-interes.json";
import aprobadoOtro6 from "./__fixtures__/nave/pago-aprobado-credito-otro-banco-6-sin-interes.json";
import aprobado1Pago from "./__fixtures__/nave/pago-aprobado-credito-1-pago.json";
import aprobadoConInteres from "./__fixtures__/nave/pago-aprobado-credito-6-con-interes.json";
import aprobadoDebito from "./__fixtures__/nave/pago-aprobado-debito.json";
import aprobadoQr from "./__fixtures__/nave/pago-aprobado-qr-sin-tarjeta.json";
import rechazado from "./__fixtures__/nave/pago-rechazado.json";
import devuelto from "./__fixtures__/nave/pago-refunded.json";
import disputa from "./__fixtures__/nave/pago-chargeback-review.json";
import liquidado from "./__fixtures__/nave/pago-clearing-con-comision.json";
import prPendiente from "./__fixtures__/nave/pr-pending-sin-attempts.json";
import prRechazoYAprobado from "./__fixtures__/nave/pr-processed-rechazo-y-aprobado.json";
import prVencida from "./__fixtures__/nave/pr-expired-sin-attempts.json";
import prDeshabilitada from "./__fixtures__/nave/pr-disabled.json";
import {
  REGLA_SIN_INTERES_NAVE,
  estadoDeIntencionNave,
  estadoDePagoNave,
  firmaIntento,
  firmaIntentoValida,
  idNaveValido,
  idsDePagosDeIntencion,
  infoDePagoNave,
  montoNave,
  pagoDecisivo,
  type IntencionNave,
  type PagoNave,
} from "./nave-estados";

const REF = "0b6f3a52-1c7e-4d2a-9f10-aaaaaaaa0001";
const conStatus = (p: PagoNave, name: string): PagoNave => ({ ...p, status: { name } });

afterEach(() => vi.restoreAllMocks());

describe("estadoDePagoNave: tabla «Pago Nave»", () => {
  it.each([
    ["APPROVED", "pagado", undefined, undefined],
    ["PENDING", "pendiente", undefined, undefined],
    ["REJECTED", "fallido", "no_aprobado", undefined],
    ["CANCELLED", "fallido", undefined, true],
    ["REFUNDED", "fallido", undefined, true],
    ["PURCHASE_REVERSED", "fallido", undefined, true],
    ["CHARGED_BACK", "fallido", undefined, true],
    ["PARTIALLY_REFUNDED", "pagado", undefined, undefined],
    ["CHARGEBACK_REVIEW", "pagado", undefined, undefined],
  ])("%s ⇒ %s", (status, estado, motivo, reversion) => {
    const e = estadoDePagoNave(conStatus(aprobado1Pago, status), REF);
    expect(e.estado).toBe(estado);
    expect(e.motivo).toBe(motivo);
    expect(e.reversion).toBe(reversion);
    expect(e.detalle).toBe(`nave:${status}`);
    expect(e.referencia).toBe(REF);
  });

  it("estado desconocido ⇒ pendiente (no acredita) y warn", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const e = estadoDePagoNave(conStatus(aprobado1Pago, "ESTADO_NUEVO"), REF);
    expect(e.estado).toBe("pendiente");
    expect(e.detalle).toBe("nave:ESTADO_NUEVO");
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("total pagado, moneda y cuotas del pago", () => {
    const e = estadoDePagoNave(aprobadoConInteres as PagoNave, REF);
    expect(e.totalPagado).toBe(112000);
    expect(e.moneda).toBe("ARS");
    expect(e.cuotasPagadas).toBe(6);
  });

  it("moneda 032 ⇒ ARS; otra pasa cruda (la frena motivoNoAcreditable)", () => {
    const pago = aprobado1Pago as PagoNave;
    expect(estadoDePagoNave({ ...pago, amount: { currency: "032", value: "10.00" } }, REF).moneda).toBe("ARS");
    expect(estadoDePagoNave({ ...pago, amount: { currency: "USD", value: "10.00" } }, REF).moneda).toBe("USD");
  });
});

describe("infoDePagoNave", () => {
  it("crédito Galicia en 3 sin interés: tipo, marca canónica, emisor, cuotas, promo y conInteres", () => {
    expect(infoDePagoNave(aprobadoGalicia3 as PagoNave)).toEqual({
      tipo: "credito",
      marca: "Visa",
      emisor: "Banco de Galicia y Buenos Aires",
      promo: "promo-galicia-3",
      conInteres: false,
      aprobadoEn: "2026-12-20T15:04:05.000Z",
    });
    expect(estadoDePagoNave(aprobadoGalicia3 as PagoNave, REF).cuotasPagadas).toBe(3);
  });

  it("otro banco en 6, con interés, débito y 1 pago", () => {
    expect(infoDePagoNave(aprobadoOtro6 as PagoNave)).toMatchObject({ tipo: "credito", marca: "Mastercard", emisor: "Banco Ejemplo", conInteres: false });
    expect(infoDePagoNave(aprobadoConInteres as PagoNave)).toMatchObject({ marca: "American Express", conInteres: true });
    expect(infoDePagoNave(aprobadoDebito as PagoNave)).toMatchObject({ tipo: "debito", marca: "Visa" });
    expect(estadoDePagoNave(aprobadoDebito as PagoNave, REF).cuotasPagadas).toBe(1);
    expect(estadoDePagoNave(aprobado1Pago as PagoNave, REF).cuotasPagadas).toBe(1);
  });

  it("QR/MODO sin datos de tarjeta: sin tipo ni cuotas, sin error", () => {
    const info = infoDePagoNave(aprobadoQr as PagoNave);
    expect(info?.tipo).toBeUndefined();
    expect(info?.marca).toBeUndefined();
    const e = estadoDePagoNave(aprobadoQr as PagoNave, REF);
    expect(e.estado).toBe("pagado");
    expect(e.cuotasPagadas).toBeUndefined();
  });

  it("card_type desconocido ⇒ sin tipo; marca no canónica pasa legible", () => {
    const pago = aprobado1Pago as PagoNave;
    const info = infoDePagoNave({ ...pago, payment_method: { card_type: "PREPAID_X", card_brand: "MARCA RARA" } });
    expect(info?.tipo).toBeUndefined();
    expect(info?.marca).toBe("MARCA RARA");
  });

  it("costo y neto sólo con el ciclo CLEARING", () => {
    expect(infoDePagoNave(liquidado as PagoNave)).toMatchObject({ costoProcesador: 1800, netoRecibido: 98200 });
    const sinClearing = infoDePagoNave(aprobado1Pago as PagoNave);
    expect(sinClearing?.costoProcesador).toBeUndefined();
    expect(sinClearing?.netoRecibido).toBeUndefined();
  });

  it("el emisor se corta en 40 caracteres", () => {
    const pago = aprobado1Pago as PagoNave;
    const info = infoDePagoNave({ ...pago, payment_method: { ...pago.payment_method, issuer: "x".repeat(60) } });
    expect(info?.emisor).toHaveLength(40);
  });
});

describe("pagoDecisivo: selección entre los intentos de una intención", () => {
  const rech = rechazado as PagoNave;
  const apr = aprobadoGalicia3 as PagoNave;

  it("APPROVED gana sobre REJECTED previos", () => {
    expect(pagoDecisivo([rech, apr])).toBe(apr);
  });

  it("reversión > PENDING > el último REJECTED", () => {
    const pend = conStatus(apr, "PENDING");
    const rev = devuelto as PagoNave;
    expect(pagoDecisivo([rech, pend, rev])).toBe(rev);
    expect(pagoDecisivo([rech, pend])).toBe(pend);
    const rech2 = { ...rech, id: "pago-rechazado-0099" };
    expect(pagoDecisivo([rech, rech2])).toBe(rech2);
    expect(pagoDecisivo([])).toBeNull();
  });

  it("CHARGEBACK_REVIEW y PARTIALLY_REFUNDED cuentan como aprobados", () => {
    expect(pagoDecisivo([devuelto as PagoNave, disputa as PagoNave])).toBe(disputa);
  });

  it("dos APPROVED: el primero y console.error", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const otro = { ...apr, id: "pago-aprobado-0099" };
    expect(pagoDecisivo([apr, otro])).toBe(apr);
    expect(err).toHaveBeenCalledTimes(1);
  });
});

describe("estadoDeIntencionNave: tabla «Intención»", () => {
  it("PENDING sin attempts ⇒ pendiente + sinIntentoDelComprador", () => {
    const e = estadoDeIntencionNave(prPendiente as IntencionNave, [], REF);
    expect(e).toMatchObject({ estado: "pendiente", sinIntentoDelComprador: true, detalle: "nave:PENDING", referencia: REF });
  });

  it("intención abierta con un REJECTED ⇒ pendiente (el comprador puede reintentar en Nave)", () => {
    const pr = { ...(prPendiente as IntencionNave), status: { name: "PENDING" } };
    const e = estadoDeIntencionNave(pr, [rechazado as PagoNave], REF);
    expect(e.estado).toBe("pendiente");
    expect(e.sinIntentoDelComprador).toBeUndefined();
    expect(e.rechazoReintentable).toBe(true);
  });

  it("PROCESSED con REJECTED y APPROVED ⇒ pagado con los datos del aprobado", () => {
    const e = estadoDeIntencionNave(prRechazoYAprobado as IntencionNave, [rechazado as PagoNave, aprobadoGalicia3 as PagoNave], REF);
    expect(e).toMatchObject({ estado: "pagado", cuotasPagadas: 3, totalPagado: 100000, referencia: REF });
    expect(e.info?.emisor).toBe("Banco de Galicia y Buenos Aires");
  });

  it("SUCCESS_PROCESSED sin pago legible ⇒ pendiente (no se inventa un pagado)", () => {
    const pr = { ...(prPendiente as IntencionNave), status: { name: "SUCCESS_PROCESSED" } };
    expect(estadoDeIntencionNave(pr, [], REF).estado).toBe("pendiente");
  });

  describe("FAILURE_PROCESSED: el comprador todavía puede pagar la MISMA intención («Probar otro medio de pago»)", () => {
    const AHORA = Date.parse("2026-12-27T17:15:00.000Z");
    const rechazada = (vence?: string): IntencionNave => ({
      ...(prPendiente as IntencionNave),
      status: { name: "FAILURE_PROCESSED" },
      ...(vence ? { expiration_date: vence } : {}),
    });

    it.each([
      ["con el pago rechazado", [rechazado as PagoNave]],
      ["sin pagos legibles", []],
    ])("vigente, %s ⇒ pendiente + rechazoReintentable", (_n, pagos) => {
      const e = estadoDeIntencionNave(rechazada("2026-12-27T18:00:00.000Z"), pagos, REF, AHORA);
      expect(e).toMatchObject({ estado: "pendiente", rechazoReintentable: true, referencia: REF });
      expect(e.sinIntentoDelComprador).toBeUndefined();
      expect(e.motivo).toBeUndefined();
    });

    it("sin fecha de vencimiento ⇒ tampoco se cierra (la antigüedad la mira quien concilia)", () => {
      expect(estadoDeIntencionNave(rechazada(), [rechazado as PagoNave], REF, AHORA)).toMatchObject({ estado: "pendiente", rechazoReintentable: true });
    });

    it("ya vencida ⇒ fallido no_aprobado", () => {
      const e = estadoDeIntencionNave(rechazada("2026-12-27T17:14:59.000Z"), [rechazado as PagoNave], REF, AHORA);
      expect(e).toMatchObject({ estado: "fallido", motivo: "no_aprobado" });
      expect(e.rechazoReintentable).toBeUndefined();
    });

    it("con un APPROVED después del rechazo ⇒ pagado", () => {
      const e = estadoDeIntencionNave(rechazada("2026-12-27T18:00:00.000Z"), [rechazado as PagoNave, aprobado1Pago as PagoNave], REF, AHORA);
      expect(e.estado).toBe("pagado");
    });

    it("con otro pago en curso ⇒ pendiente, sin ofrecer reintentar", () => {
      const enCurso = { ...(rechazado as PagoNave), id: "pago-2", status: { name: "PENDING" } };
      const e = estadoDeIntencionNave(rechazada("2026-12-27T18:00:00.000Z"), [rechazado as PagoNave, enCurso], REF, AHORA);
      expect(e.estado).toBe("pendiente");
      expect(e.rechazoReintentable).toBeUndefined();
    });
  });

  it("EXPIRED sin attempts ⇒ fallido `desconocido` + sinIntentoDelComprador", () => {
    // La spec pedía `intencion_vencida`; gana el design (sin MotivoRechazo nuevo): el texto de
    // `desconocido` ya dice que no se cobró nada y que se puede reintentar.
    const e = estadoDeIntencionNave(prVencida as IntencionNave, [], REF);
    expect(e).toMatchObject({ estado: "fallido", motivo: "desconocido", sinIntentoDelComprador: true, detalle: "nave:EXPIRED" });
  });

  it("DISABLED sin attempts ⇒ fallido `desconocido` + sinIntentoDelComprador", () => {
    const e = estadoDeIntencionNave(prDeshabilitada as IntencionNave, [], REF);
    expect(e).toMatchObject({ estado: "fallido", motivo: "desconocido", sinIntentoDelComprador: true });
  });

  it("EXPIRED con un APPROVED ⇒ pagado (el aprobado gana)", () => {
    const e = estadoDeIntencionNave(prVencida as IntencionNave, [aprobado1Pago as PagoNave], REF);
    expect(e.estado).toBe("pagado");
  });

  it("EXPIRED con un REJECTED ⇒ fallido según el pago", () => {
    const e = estadoDeIntencionNave(prVencida as IntencionNave, [rechazado as PagoNave], REF);
    expect(e).toMatchObject({ estado: "fallido", motivo: "no_aprobado" });
    expect(e.sinIntentoDelComprador).toBeUndefined();
  });

  it("BLOCKED ⇒ fallido riesgo", () => {
    const pr = { ...(prPendiente as IntencionNave), status: { name: "BLOCKED" } };
    expect(estadoDeIntencionNave(pr, [], REF)).toMatchObject({ estado: "fallido", motivo: "riesgo" });
  });

  it("reversión de un pago aprobado ⇒ fallido con reversión", () => {
    const pr = { ...(prPendiente as IntencionNave), status: { name: "SUCCESS_PROCESSED" } };
    expect(estadoDeIntencionNave(pr, [devuelto as PagoNave], REF)).toMatchObject({ estado: "fallido", reversion: true });
  });

  it("estado de intención desconocido sin pagos ⇒ pendiente y warn", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const pr = { ...(prPendiente as IntencionNave), status: { name: "OTRO" } };
    expect(estadoDeIntencionNave(pr, [], REF).estado).toBe("pendiente");
    expect(warn).toHaveBeenCalled();
  });
});

describe("idsDePagosDeIntencion e idNaveValido", () => {
  it("sólo ids válidos, en orden", () => {
    expect(idsDePagosDeIntencion(prRechazoYAprobado as IntencionNave)).toEqual(["pago-rechazado-0001", "pago-aprobado-0002"]);
    expect(idsDePagosDeIntencion(prDeshabilitada as IntencionNave)).toEqual([]);
    expect(
      idsDePagosDeIntencion({ status: { name: "PENDING" }, payment_attempts: { payments: [{ payment_id: "../x" }, { payment_id: "ok_1" }, {}] } }),
    ).toEqual(["ok_1"]);
  });

  it("idNaveValido: [A-Za-z0-9_-]{1,64}", () => {
    expect(idNaveValido(REF)).toBe(true);
    expect(idNaveValido("a/b")).toBe(false);
    expect(idNaveValido("a?b")).toBe(false);
    expect(idNaveValido("")).toBe(false);
    expect(idNaveValido("x".repeat(65))).toBe(false);
    expect(idNaveValido(42)).toBe(false);
  });
});

describe("firmaIntento", () => {
  it("vector fijo: base64url(HMAC-SHA256(clave, 'nave:' + intentoId))", () => {
    // echo -n "nave:3f9d2c41-8e7b-4a65-b0c2-bbbbbbbb0001" | openssl dgst -sha256 -hmac "clave-de-prueba" -binary | base64 | tr '+/' '-_' | tr -d '='
    expect(firmaIntento("clave-de-prueba", "3f9d2c41-8e7b-4a65-b0c2-bbbbbbbb0001")).toBe(FIRMA_ESPERADA);
  });

  it("valida en tiempo constante; otra clave, otro id o basura ⇒ false", () => {
    const f = firmaIntento("k1", "intento-1");
    expect(firmaIntentoValida("k1", "intento-1", f)).toBe(true);
    expect(firmaIntentoValida("k2", "intento-1", f)).toBe(false);
    expect(firmaIntentoValida("k1", "intento-2", f)).toBe(false);
    expect(firmaIntentoValida("k1", "intento-1", "corta")).toBe(false);
    expect(firmaIntentoValida("k1", "intento-1", null)).toBe(false);
  });
});

describe("montoNave y regla", () => {
  it("dos decimales con punto", () => {
    expect(montoNave(100000)).toBe("100000.00");
    expect(montoNave(1234.5)).toBe("1234.50");
    expect(montoNave(0.1 + 0.2)).toBe("0.30");
    expect(() => montoNave(-1)).toThrow();
    expect(() => montoNave(Number.NaN)).toThrow();
  });

  it("REGLA_SIN_INTERES_NAVE: sólo Galicia", () => {
    expect(REGLA_SIN_INTERES_NAVE.emisoresSinInteres).toEqual(["galicia"]);
  });
});

const FIRMA_ESPERADA = "dERIgUO0iAsja4-JyAFtrvpSmtHEmt6_5LlOynM-qEI";
