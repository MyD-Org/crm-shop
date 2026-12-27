import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** La reconciliación mira cada proveedor registrado y omite uno desconocido sin romper el lote. */

const consultarPago = vi.fn();
const intentosPendientesDeReconciliar = vi.fn();
const registrarCobro = vi.fn();

vi.mock("./mercadopago", async (orig) => ({
  ...(await orig<typeof import("./mercadopago")>()),
  // Proveedor ligado a la cuenta del pedido: un doble que recuerda su cuenta.
  crearMercadoPago: (cuenta: string) => ({
    id: "mercadopago",
    cuenta,
    configurado: () => cuenta !== "sin-credenciales",
    consultarPago: (...a: unknown[]) => consultarPago(cuenta, ...a),
  }),
}));
// Nave: un doble ligado a la cuenta, como el de Mercado Pago.
const consultarNave = vi.fn();
vi.mock("./nave", async (orig) => ({
  ...(await orig<typeof import("./nave")>()),
  crearNave: (cuenta: string) => ({
    id: "nave",
    cuenta,
    configurado: () => true,
    consultarPago: (...a: unknown[]) => consultarNave(cuenta, ...a),
  }),
}));
vi.mock("@/lib/pedidos", () => ({
  intentosPendientesDeReconciliar: (...a: unknown[]) => intentosPendientesDeReconciliar(...a),
  registrarCobro: (...a: unknown[]) => registrarCobro(...a),
}));

import { reconciliarPagosPendientes } from "./reconciliar";

beforeEach(() => {
  for (const f of [consultarPago, consultarNave, intentosPendientesDeReconciliar, registrarCobro]) f.mockReset();
  intentosPendientesDeReconciliar.mockResolvedValue([]);
  vi.stubEnv("MP_ACCESS_TOKEN_IGZ", "TEST-token");
  vi.stubEnv("MP_PUBLIC_KEY_IGZ", "TEST-key");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("reconciliarPagosPendientes — por proveedor", () => {
  it("un proveedor desconocido se omite: no consulta la base ni falla", async () => {
    const r = await reconciliarPagosPendientes({ proveedor: "desconocido" });
    expect(r).toEqual({ revisados: 0, actualizados: 0, errores: 0 });
    expect(intentosPendientesDeReconciliar).not.toHaveBeenCalled();
  });

  it("sin indicar proveedor recorre todos los registrados", async () => {
    await reconciliarPagosPendientes();
    expect(intentosPendientesDeReconciliar.mock.calls.map((c) => c[0].proveedor)).toEqual(["mercadopago"]);
  });

  it("consulta a cada intento con el proveedor que lo creó", async () => {
    intentosPendientesDeReconciliar.mockResolvedValue([{ orderId: "p1", referencia: "r1", sucursal: "igz", facturaSucursal: null }]);
    consultarPago.mockResolvedValue({ estado: "pagado", referencia: "r1", detalle: "ok" });
    registrarCobro.mockResolvedValue(true);
    await reconciliarPagosPendientes({ proveedor: "mercadopago" });
    expect(registrarCobro).toHaveBeenCalledWith("p1", expect.objectContaining({ proveedor: "mercadopago" }));
  });

  it("cada intento se consulta con la cuenta de SU pedido (la que factura si la zona la fuerza)", async () => {
    intentosPendientesDeReconciliar.mockResolvedValue([
      { orderId: "p1", referencia: "r1", sucursal: "mdp", facturaSucursal: null },
      { orderId: "p2", referencia: "r2", sucursal: "mdp", facturaSucursal: "igz" },
    ]);
    consultarPago.mockResolvedValue({ estado: "pendiente", referencia: "r", detalle: "x" });
    await reconciliarPagosPendientes({ proveedor: "mercadopago" });
    expect(consultarPago.mock.calls).toEqual([
      ["mdp", "r1"],
      ["igz", "r2"],
    ]);
  });

  it("la cuenta congelada en el intento manda aunque la prevista del pedido hoy resuelva a otra", async () => {
    intentosPendientesDeReconciliar.mockResolvedValue([
      { orderId: "p1", referencia: "r1", cuenta: "mdp", sucursal: "igz", facturaSucursal: null },
      // Anterior a la 0035: sin cuenta, se deriva del pedido.
      { orderId: "p2", referencia: "r2", cuenta: null, sucursal: "igz", facturaSucursal: null },
    ]);
    consultarPago.mockResolvedValue({ estado: "pendiente", referencia: "r", detalle: "x" });
    await reconciliarPagosPendientes({ proveedor: "mercadopago" });
    expect(consultarPago.mock.calls).toEqual([
      ["mdp", "r1"],
      ["igz", "r2"],
    ]);
  });

  it("credenciales rechazadas de la cuenta congelada: el intento queda pendiente (error contado) y no se consulta con otra", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    intentosPendientesDeReconciliar.mockResolvedValue([
      { orderId: "p1", referencia: "r1", cuenta: "mdp", sucursal: "mdp", facturaSucursal: null },
    ]);
    const { ErrorProveedor } = await import("./tipos");
    consultarPago.mockRejectedValue(new ErrorProveedor("Mercado Pago respondió 401", 401));
    const r = await reconciliarPagosPendientes({ proveedor: "mercadopago" });
    expect(r).toMatchObject({ revisados: 1, actualizados: 0, errores: 1 });
    expect(consultarPago.mock.calls).toEqual([["mdp", "r1"]]);
  });

  it("una cuenta sin credenciales: sus intentos cuentan como error, un solo log, y el lote sigue", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    intentosPendientesDeReconciliar.mockResolvedValue([
      { orderId: "p1", referencia: "r1", sucursal: "sin-credenciales", facturaSucursal: null },
      { orderId: "p2", referencia: "r2", sucursal: "sin-credenciales", facturaSucursal: null },
      { orderId: "p3", referencia: "r3", sucursal: "igz", facturaSucursal: null },
    ]);
    consultarPago.mockResolvedValue({ estado: "pagado", referencia: "r3", detalle: "ok" });
    registrarCobro.mockResolvedValue(true);
    const r = await reconciliarPagosPendientes({ proveedor: "mercadopago" });
    expect(r).toEqual({ revisados: 3, actualizados: 1, errores: 2 });
    expect(consultarPago.mock.calls).toEqual([["igz", "r3"]]);
    expect(error).toHaveBeenCalledTimes(1);
    expect(String(error.mock.calls[0][0])).toContain("sin-credenciales");
  });

  it("sin ninguna cuenta configurada del procesador no consulta la base", async () => {
    vi.stubEnv("MP_ACCESS_TOKEN_IGZ", "");
    await reconciliarPagosPendientes({ proveedor: "mercadopago" });
    expect(intentosPendientesDeReconciliar).not.toHaveBeenCalled();
  });
});

describe("reconciliarPagosPendientes — Nave", () => {
  const nave = () => {
    vi.stubEnv("NAVE_ENTORNO", "sandbox");
    vi.stubEnv("NAVE_CLIENT_ID_MDP", "id-mdp");
    vi.stubEnv("NAVE_CLIENT_SECRET_MDP", "secreto-mdp");
    vi.stubEnv("NAVE_POS_ID_MDP", "pos-mdp");
    vi.stubEnv("NAVE_WEBHOOK_KEY_MDP", "clave-mdp");
  };

  it("sin credenciales de Nave no se consulta la base para nave", async () => {
    await reconciliarPagosPendientes();
    expect(intentosPendientesDeReconciliar.mock.calls.map((c) => c[0].proveedor)).not.toContain("nave");
  });

  it("con Nave configurado entra en el barrido y acredita un intento pagado cuyo aviso nunca llegó", async () => {
    nave();
    intentosPendientesDeReconciliar.mockImplementation(async ({ proveedor }: { proveedor: string }) =>
      proveedor === "nave" ? [{ orderId: "p9", referencia: "intencion-1", cuenta: "mdp", sucursal: "mdp", facturaSucursal: null }] : [],
    );
    consultarNave.mockResolvedValue({ estado: "pagado", referencia: "intencion-1", detalle: "nave:APPROVED", cuotasPagadas: 3 });
    registrarCobro.mockResolvedValue(true);
    const r = await reconciliarPagosPendientes();
    expect(intentosPendientesDeReconciliar.mock.calls.map((c) => c[0].proveedor)).toEqual(["mercadopago", "nave"]);
    expect(consultarNave.mock.calls).toEqual([["mdp", "intencion-1"]]);
    expect(registrarCobro).toHaveBeenCalledWith("p9", expect.objectContaining({ proveedor: "nave", estado: "pagado", cuotas: 3 }));
    expect(r).toMatchObject({ actualizados: 1, errores: 0 });
  });

  it("sólo a Nave le pide también los intentos rechazados cuya intención puede seguir pagable (2 horas)", async () => {
    nave();
    await reconciliarPagosPendientes();
    const [mp, nv] = intentosPendientesDeReconciliar.mock.calls.map((c) => c[0]);
    expect(mp.rechazadosDesde).toBeUndefined();
    const antiguedad = Date.now() - nv.rechazadosDesde.getTime();
    expect(antiguedad).toBeGreaterThanOrEqual(2 * 60 * 60_000);
    expect(antiguedad).toBeLessThan(2 * 60 * 60_000 + 10_000);
  });

  it("Mercado Pago oculto en la tienda pero con credenciales sigue conciliando sus intentos", async () => {
    nave();
    vi.stubEnv("SHOP_MEDIOS_OCULTOS", "mercadopago");
    intentosPendientesDeReconciliar.mockImplementation(async ({ proveedor }: { proveedor: string }) =>
      proveedor === "mercadopago" ? [{ orderId: "p1", referencia: "r1", sucursal: "igz", facturaSucursal: null }] : [],
    );
    consultarPago.mockResolvedValue({ estado: "pagado", referencia: "r1", detalle: "ok" });
    registrarCobro.mockResolvedValue(true);
    await reconciliarPagosPendientes();
    expect(registrarCobro).toHaveBeenCalledWith("p1", expect.objectContaining({ proveedor: "mercadopago", estado: "pagado" }));
  });
});
