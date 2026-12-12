import { describe, expect, it, vi } from "vitest";
import { cuerpoCobro, enviarCobro } from "./payway-cobro-cliente";
import { textosDe } from "../registro";

const usted = textosDe("usted");

const PARAMS = { pedidoId: "ped-1", token: "token-de-prueba", bin: "450799", metodoPagoId: 1, cuotas: 3 };

const respuesta = (status: number, cuerpo: unknown) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { "Content-Type": "application/json" } });

describe("cuerpoCobro", () => {
  it("sólo token, bin, ids y cuotas: nunca el monto ni datos de la tarjeta", () => {
    const c = cuerpoCobro(PARAMS);
    expect(c).toEqual({
      pedidoId: "ped-1",
      medio: "tarjeta",
      token: PARAMS.token,
      bin: "450799",
      metodoPagoId: "1",
      cuotas: 3,
    });
    expect(Object.keys(c).sort()).toEqual(["bin", "cuotas", "medio", "metodoPagoId", "pedidoId", "token"]);
  });

  it("con la cuenta con la que se tokenizó, la manda para que el servidor la valide", () => {
    expect(cuerpoCobro({ ...PARAMS, cuenta: "mdp" })).toMatchObject({ cuenta: "mdp" });
  });
});

describe("enviarCobro", () => {
  it("POST /api/pagos/payway con ese cuerpo", async () => {
    const f = vi.fn().mockResolvedValue(respuesta(200, { estado: "pagado" }));
    const r = await enviarCobro(PARAMS, usted, f);
    expect(r).toEqual({ fase: "pagado" });
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("/api/pagos/payway");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual(cuerpoCobro(PARAMS));
  });

  it("pendiente", async () => {
    const f = vi.fn().mockResolvedValue(respuesta(200, { estado: "pendiente" }));
    expect(await enviarCobro(PARAMS, usted, f)).toEqual({ fase: "pendiente" });
  });

  it("rechazo: usa el mensaje traducido del servidor y si conviene reintentar", async () => {
    const f = vi.fn().mockResolvedValue(
      respuesta(200, { estado: "fallido", mensaje: "La tarjeta no tiene fondos suficientes.", reintentable: false }),
    );
    expect(await enviarCobro(PARAMS, usted, f)).toEqual({
      fase: "rechazado",
      mensaje: "La tarjeta no tiene fondos suficientes.",
      reintentable: false,
    });
  });

  it("error HTTP del servidor: muestra su mensaje y permite reintentar", async () => {
    const f = vi.fn().mockResolvedValue(respuesta(502, { error: "No pudimos procesar el pago. Inténtelo de nuevo en un momento." }));
    expect(await enviarCobro(PARAMS, usted, f)).toEqual({
      fase: "rechazado",
      mensaje: "No pudimos procesar el pago. Inténtelo de nuevo en un momento.",
      reintentable: true,
    });
  });

  it("409 pago en curso: no invita a reintentar", async () => {
    const f = vi.fn().mockResolvedValue(respuesta(409, { error: "Ya hay un pago en proceso.", motivo: "pago_en_curso" }));
    expect(await enviarCobro(PARAMS, usted, f)).toMatchObject({ fase: "rechazado", reintentable: false });
  });

  it("409 cuenta_rechazada: el mensaje de reingreso y la config de la otra cuenta para volver a tokenizar", async () => {
    const config = { cuenta: "igz", publicKey: "publica-igz", baseUrl: "https://payway.example" };
    const f = vi.fn().mockResolvedValue(
      respuesta(409, { error: "Hubo un inconveniente con el procesador de pagos.", motivo: "cuenta_rechazada", reintentable: true, config }),
    );
    expect(await enviarCobro(PARAMS, usted, f)).toEqual({
      fase: "rechazado",
      mensaje: "Hubo un inconveniente técnico con el medio de pago. Vuelva a ingresar los datos de su tarjeta e inténtelo nuevamente.",
      reintentable: true,
      config,
    });
  });

  it("un rechazo del pago no trae config: la key no cambia", async () => {
    const f = vi.fn().mockResolvedValue(respuesta(200, { estado: "fallido", mensaje: "Fondos insuficientes.", config: { cuenta: "igz", publicKey: "x" } }));
    expect(await enviarCobro(PARAMS, usted, f)).not.toHaveProperty("config");
  });

  it("falla de red al enviar el token: NO se sabe si se cobró -> pendiente, no reintentar", async () => {
    const f = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    expect(await enviarCobro(PARAMS, usted, f)).toEqual({ fase: "pendiente" });
  });
});
