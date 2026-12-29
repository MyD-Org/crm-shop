import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Estado del pago de un pedido para su comprador: si hay un intento abierto con referencia, se le
 * pregunta al procesador (sólo consulta, nunca cancela) y se registra por `registrarCobro`, que es
 * quien dispara los avisos. Nada sensible sale en la respuesta.
 */

const getPedidoParaPago = vi.fn();
const intentoAbiertoDelPedido = vi.fn();
const conciliarIntento = vi.fn();
const proveedor = { id: "payway", configurado: () => true, cancelarPago: vi.fn() };
const proveedorPago = vi.fn();
const registrarCobro = vi.fn(async () => true);
const descartarReserva = vi.fn(async () => {});

vi.mock("@/lib/pedidos", () => ({
  cuentasRechazadasDelPedido: async () => [],
  descartarReserva: (...a: unknown[]) => descartarReserva(...(a as [])),
  getPedidoParaPago: (...a: unknown[]) => getPedidoParaPago(...a),
  intentoAbiertoDelPedido: (...a: unknown[]) => intentoAbiertoDelPedido(...a),
  motivoNoCobrable: (p: { estado: string }) => (p.estado === "cancelado" ? "cancelado" : null),
  registrarCobro: (...a: unknown[]) => registrarCobro(...(a as [])),
}));
vi.mock("@/lib/pagos", async () => {
  const tipos = await import("./tipos");
  return { ...tipos, proveedorPago: (...a: unknown[]) => proveedorPago(...a) };
});
// Sucursales del CRM: igz (predeterminada) y mdp.
vi.mock("@/lib/tenant", () => ({ shopTenantId: () => "tenant-ejemplo" }));
vi.mock("@/db", () => ({
  getDb: () => ({
    select: () => ({
      from: () => ({
        where: async () => [
          { slug: "igz", activa: true, predeterminada: true },
          { slug: "mdp", activa: true, predeterminada: false },
        ],
      }),
    }),
  }),
}));
vi.mock("./conciliar-intento", () => ({
  conciliarIntento: (...a: unknown[]) => conciliarIntento(...a),
}));

import { estadoPagoDelPedido } from "./estado-pago-pedido";
import { limpiarMemoCuentas } from "./cuentas-sucursales";
import { ErrorProveedor } from "./tipos";
import { MENSAJE_RECHAZO } from "./tipos";

const dueno = { clerkUserId: "user_1" };
const pedido = (pagoEstado: string, extra: Record<string, unknown> = {}) => ({
  id: "p1",
  pagoEstado,
  pagoMetodo: "payway",
  estado: "pendiente",
  creadoEn: new Date(),
  // Cuenta de cobro del pedido: mdp.
  sucursal: "mdp",
  facturaSucursal: null,
  ...extra,
});
const abierto = { id: "i1", proveedor: "payway", referencia: "ref1", creadoEn: new Date() };

beforeEach(() => {
  vi.clearAllMocks();
  limpiarMemoCuentas();
  vi.unstubAllEnvs();
  // Las dos cuentas de Mercado Pago configuradas (valores de prueba).
  vi.stubEnv("MP_ACCESS_TOKEN_MDP", "TEST-token-mdp");
  vi.stubEnv("MP_PUBLIC_KEY_MDP", "TEST-publica-mdp");
  vi.stubEnv("MP_ACCESS_TOKEN_IGZ", "TEST-token-igz");
  vi.stubEnv("MP_PUBLIC_KEY_IGZ", "TEST-publica-igz");
  proveedorPago.mockReturnValue(proveedor);
  intentoAbiertoDelPedido.mockResolvedValue(abierto);
  conciliarIntento.mockResolvedValue({ estado: { estado: "pendiente" }, cambio: false });
});

describe("estadoPagoDelPedido", () => {
  it("pedido ajeno o inexistente: null", async () => {
    getPedidoParaPago.mockResolvedValue(null);
    expect(await estadoPagoDelPedido("x", dueno, MENSAJE_RECHAZO)).toBeNull();
    expect(conciliarIntento).not.toHaveBeenCalled();
  });

  it("medio que no es de cobro en línea: devuelve el estado sin consultar a nadie", async () => {
    getPedidoParaPago.mockResolvedValue(pedido("pendiente", { pagoMetodo: "transferencia" }));
    expect(await estadoPagoDelPedido("p1", dueno, MENSAJE_RECHAZO)).toMatchObject({ estado: "pendiente", enLinea: false });
    expect(intentoAbiertoDelPedido).not.toHaveBeenCalled();
  });

  it("ya pagado: no consulta al procesador", async () => {
    getPedidoParaPago.mockResolvedValue(pedido("pagado"));
    expect(await estadoPagoDelPedido("p1", dueno, MENSAJE_RECHAZO)).toMatchObject({ estado: "pagado", enLinea: true });
    expect(conciliarIntento).not.toHaveBeenCalled();
  });

  it("pendiente con intento abierto: consulta (sin cancelar) y devuelve el estado resuelto", async () => {
    getPedidoParaPago
      .mockResolvedValueOnce(pedido("pendiente"))
      .mockResolvedValueOnce(pedido("pagado"));
    conciliarIntento.mockResolvedValue({ estado: { estado: "pagado" }, cambio: true });
    const r = await estadoPagoDelPedido("p1", dueno, MENSAJE_RECHAZO);
    expect(conciliarIntento).toHaveBeenCalledWith(proveedor, {
      orderId: "p1",
      referencia: "ref1",
      creadoEn: abierto.creadoEn,
    });
    expect(proveedor.cancelarPago).not.toHaveBeenCalled();
    expect(r).toMatchObject({ estado: "pagado" });
    // Con el proveedor ligado a la cuenta del pedido.
    expect(proveedorPago).toHaveBeenCalledWith("payway", "mdp");
  });

  it("rechazo: devuelve el mensaje traducido, nunca el detalle crudo", async () => {
    getPedidoParaPago
      .mockResolvedValueOnce(pedido("pendiente"))
      .mockResolvedValueOnce(pedido("fallido"));
    conciliarIntento.mockResolvedValue({
      estado: { estado: "fallido", motivo: "fondos", detalle: "insufficient_amount_SECRETO" },
      cambio: true,
    });
    const r = await estadoPagoDelPedido("p1", dueno, MENSAJE_RECHAZO);
    expect(r).toMatchObject({ estado: "fallido", cobrable: true });
    expect(r?.mensaje).toMatch(/fondos/);
    expect(JSON.stringify(r)).not.toContain("SECRETO");
  });

  it("rechazo todavía reintentable (Nave): pendiente, con el mensaje de rechazo y se puede volver a pagar", async () => {
    getPedidoParaPago.mockResolvedValue(pedido("pendiente"));
    conciliarIntento.mockResolvedValue({
      estado: { estado: "pendiente", rechazoReintentable: true, detalle: "nave:FAILURE_PROCESSED" },
      cambio: false,
    });
    const r = await estadoPagoDelPedido("p1", dueno, MENSAJE_RECHAZO);
    expect(r).toMatchObject({ estado: "pendiente", rechazado: true, cobrable: true, mensaje: MENSAJE_RECHAZO.no_aprobado });
    expect(r?.sinCobro).toBeUndefined();
  });

  it("sigue pendiente en el procesador: pendiente", async () => {
    getPedidoParaPago.mockResolvedValue(pedido("pendiente"));
    expect(await estadoPagoDelPedido("p1", dueno, MENSAJE_RECHAZO)).toMatchObject({ estado: "pendiente" });
  });

  it("reserva sin referencia: no hay nada que consultar, sigue pendiente", async () => {
    getPedidoParaPago.mockResolvedValue(pedido("pendiente"));
    intentoAbiertoDelPedido.mockResolvedValue({ ...abierto, referencia: null });
    expect(await estadoPagoDelPedido("p1", dueno, MENSAJE_RECHAZO)).toMatchObject({ estado: "pendiente" });
    expect(conciliarIntento).not.toHaveBeenCalled();
  });

  it("procesador sin credenciales: no consulta", async () => {
    getPedidoParaPago.mockResolvedValue(pedido("pendiente"));
    proveedorPago.mockReturnValue({ ...proveedor, configurado: () => false });
    expect(await estadoPagoDelPedido("p1", dueno, MENSAJE_RECHAZO)).toMatchObject({ estado: "pendiente" });
    expect(conciliarIntento).not.toHaveBeenCalled();
  });

  it("si la consulta al procesador falla, no rompe: sigue pendiente", async () => {
    getPedidoParaPago.mockResolvedValue(pedido("pendiente"));
    conciliarIntento.mockRejectedValue(new Error("timeout"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await estadoPagoDelPedido("p1", dueno, MENSAJE_RECHAZO)).toMatchObject({ estado: "pendiente" });
  });

  it("fallido y pedido cancelado: no es cobrable (no se ofrece reintentar)", async () => {
    getPedidoParaPago.mockResolvedValue(pedido("fallido", { estado: "cancelado" }));
    intentoAbiertoDelPedido.mockResolvedValue(null);
    expect(await estadoPagoDelPedido("p1", dueno, MENSAJE_RECHAZO)).toMatchObject({ estado: "fallido", cobrable: false });
  });
});

describe("estadoPagoDelPedido: sin cobro en curso y vuelta de Mercado Pago", () => {
  it("pendiente sin ningún intento abierto: sinCobro (el envío nunca llegó al procesador)", async () => {
    getPedidoParaPago.mockResolvedValue(pedido("pendiente"));
    intentoAbiertoDelPedido.mockResolvedValue(null);
    expect(await estadoPagoDelPedido("p1", dueno, MENSAJE_RECHAZO)).toMatchObject({ estado: "pendiente", sinCobro: true });
  });

  it("con un intento abierto no es sinCobro", async () => {
    getPedidoParaPago.mockResolvedValue(pedido("pendiente"));
    expect((await estadoPagoDelPedido("p1", dueno, MENSAJE_RECHAZO))?.sinCobro).toBeUndefined();
  });

  it("intento con redirección que el comprador todavía no usó (Nave sin intentos de pago): sinCobro", async () => {
    getPedidoParaPago.mockResolvedValue(pedido("pendiente"));
    conciliarIntento.mockResolvedValue({
      estado: { estado: "pendiente", referencia: "ref1", detalle: "nave:PENDING", sinIntentoDelComprador: true },
      cambio: false,
    });
    expect(await estadoPagoDelPedido("p1", dueno, MENSAJE_RECHAZO)).toMatchObject({ estado: "pendiente", sinCobro: true });
    expect(conciliarIntento).toHaveBeenCalledTimes(1);
  });

  it("reserva sin referencia reciente: se sigue esperando, sin consultar ni descartar", async () => {
    getPedidoParaPago.mockResolvedValue(pedido("pendiente", { pagoMetodo: "mercadopago" }));
    intentoAbiertoDelPedido.mockResolvedValue({ id: "i2", proveedor: "mercadopago", referencia: null, creadoEn: new Date() });
    const r = await estadoPagoDelPedido("p1", dueno, MENSAJE_RECHAZO);
    expect(r).toMatchObject({ estado: "pendiente" });
    expect(r?.sinCobro).toBeUndefined();
    expect(descartarReserva).not.toHaveBeenCalled();
    expect(conciliarIntento).not.toHaveBeenCalled();
  });

  it("reserva sin referencia abandonada (más de 2 min): se cierra y pasa a sinCobro", async () => {
    getPedidoParaPago.mockResolvedValue(pedido("pendiente", { pagoMetodo: "mercadopago" }));
    intentoAbiertoDelPedido
      .mockResolvedValueOnce({ id: "i2", proveedor: "mercadopago", referencia: null, creadoEn: new Date(Date.now() - 3 * 60_000) })
      .mockResolvedValue(null);
    expect(await estadoPagoDelPedido("p1", dueno, MENSAJE_RECHAZO)).toMatchObject({ estado: "pendiente", sinCobro: true });
    expect(descartarReserva).toHaveBeenCalledWith("i2", "reserva_abandonada");
  });

  it("reserva vieja que un webhook reclamó mientras tanto: no es sinCobro y se consulta su pago", async () => {
    getPedidoParaPago.mockResolvedValue(pedido("pendiente", { pagoMetodo: "mercadopago" }));
    intentoAbiertoDelPedido
      .mockResolvedValueOnce({ id: "i2", proveedor: "mercadopago", referencia: null, creadoEn: new Date(Date.now() - 3 * 60_000) })
      .mockResolvedValue({ id: "i2", proveedor: "mercadopago", referencia: "999", creadoEn: new Date(Date.now() - 3 * 60_000) });
    const r = await estadoPagoDelPedido("p1", dueno, MENSAJE_RECHAZO);
    expect(r?.sinCobro).toBeUndefined();
    expect(conciliarIntento).toHaveBeenCalled();
  });

  it("con el payment_id de la vuelta: consulta ese pago y, si es de este pedido, lo registra", async () => {
    const mp = {
      id: "mercadopago",
      configurado: () => true,
      consultarPago: vi.fn(async () => ({ estado: "pagado", detalle: "accredited", pedidoId: "p1" })),
    };
    proveedorPago.mockImplementation((id: string) => (id === "mercadopago" ? mp : proveedor));
    getPedidoParaPago
      .mockResolvedValueOnce(pedido("pendiente", { pagoMetodo: "mercadopago" }))
      .mockResolvedValue(pedido("pagado", { pagoMetodo: "mercadopago" }));
    const r = await estadoPagoDelPedido("p1", dueno, MENSAJE_RECHAZO, { pagoMercadoPagoId: "123" });
    expect(mp.consultarPago).toHaveBeenCalledWith("123");
    expect(proveedorPago).toHaveBeenCalledWith("mercadopago", "mdp");
    expect(registrarCobro).toHaveBeenCalledWith(
      "p1",
      expect.objectContaining({ proveedor: "mercadopago", referencia: "123", estado: "pagado", cuenta: "mdp", cuentaPrevista: "mdp" }),
    );
    expect(r).toMatchObject({ estado: "pagado" });
  });

  it("la cuenta prevista no conoce el pago (404): se consulta con la otra y se registra con ESA cuenta", async () => {
    const consultas: string[] = [];
    proveedorPago.mockImplementation((id: string, cuenta: string) =>
      id === "mercadopago"
        ? {
            id,
            cuenta,
            configurado: () => true,
            consultarPago: vi.fn(async () => {
              consultas.push(cuenta);
              if (cuenta === "mdp") throw new ErrorProveedor("Mercado Pago respondió 404", 404);
              return { estado: "pagado", detalle: "accredited", pedidoId: "p1" };
            }),
          }
        : proveedor,
    );
    getPedidoParaPago
      .mockResolvedValueOnce(pedido("pendiente", { pagoMetodo: "mercadopago" }))
      .mockResolvedValue(pedido("pagado", { pagoMetodo: "mercadopago" }));
    await estadoPagoDelPedido("p1", dueno, MENSAJE_RECHAZO, { pagoMercadoPagoId: "123" });
    expect(consultas).toEqual(["mdp", "igz"]);
    expect(registrarCobro).toHaveBeenCalledWith(
      "p1",
      expect.objectContaining({ referencia: "123", cuenta: "igz", cuentaPrevista: "mdp" }),
    );
  });

  it("un error que no es 404 corta: no prueba con otra cuenta ni registra", async () => {
    const consultas: string[] = [];
    proveedorPago.mockImplementation((id: string, cuenta: string) =>
      id === "mercadopago"
        ? {
            id,
            cuenta,
            configurado: () => true,
            consultarPago: vi.fn(async () => {
              consultas.push(cuenta);
              throw new ErrorProveedor("Mercado Pago respondió 500", 500);
            }),
          }
        : proveedor,
    );
    vi.spyOn(console, "error").mockImplementation(() => {});
    getPedidoParaPago.mockResolvedValue(pedido("pendiente", { pagoMetodo: "mercadopago" }));
    await estadoPagoDelPedido("p1", dueno, MENSAJE_RECHAZO, { pagoMercadoPagoId: "123" });
    expect(consultas).toEqual(["mdp"]);
    expect(registrarCobro).not.toHaveBeenCalled();
  });

  it("intento abierto con cuenta congelada: se consulta con ESA cuenta aunque el pedido hoy resuelva a otra", async () => {
    getPedidoParaPago.mockResolvedValue(pedido("pendiente"));
    intentoAbiertoDelPedido.mockResolvedValue({ ...abierto, cuenta: "igz" });
    await estadoPagoDelPedido("p1", dueno, MENSAJE_RECHAZO);
    expect(proveedorPago).toHaveBeenCalledWith("payway", "igz");
    expect(proveedorPago).not.toHaveBeenCalledWith("payway", "mdp");
  });

  it("un payment_id de OTRO pedido no se registra", async () => {
    const mp = {
      id: "mercadopago",
      configurado: () => true,
      consultarPago: vi.fn(async () => ({ estado: "pagado", detalle: "accredited", pedidoId: "otro" })),
    };
    proveedorPago.mockImplementation((id: string) => (id === "mercadopago" ? mp : proveedor));
    getPedidoParaPago.mockResolvedValue(pedido("pendiente", { pagoMetodo: "mercadopago" }));
    await estadoPagoDelPedido("p1", dueno, MENSAJE_RECHAZO, { pagoMercadoPagoId: "999" });
    expect(registrarCobro).not.toHaveBeenCalled();
  });
});
