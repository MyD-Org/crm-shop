import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DuenoPedidos, PedidoParaPago } from "@/lib/pedidos";
import type { DatosPago, EstadoPago, ProveedorPago } from "./tipos";

// Marca que trata de usted (los textos de vos se prueban en los módulos de textos).
vi.mock("@/lib/marca", async () => {
  const base = await import("@/lib/marca-base");
  return { ...base, getMarca: vi.fn(async () => ({ ...base.MARCA_POR_DEFECTO, nombre: "Tienda Ejemplo", registro: "usted" as const })) };
});

/**
 * Cobro por redirección (`iniciarCobroConRedireccion`, rebanada R3 de cobro-nave): reserva el intento con
 * la intención congelada, crea la intención en el procesador, fija la referencia y devuelve la URL a la
 * que se lleva al comprador. El procesador es un doble (el adaptador real de Nave se prueba en nave.test.ts).
 */

const h = vi.hoisted(() => ({
  identidad: { clerkUserId: "user_1", cliente: null, email: "ana@cliente.example" } as Record<string, unknown>,
  permitir: true,
  pedido: null as PedidoParaPago | null,
  duenos: [] as DuenoPedidos[],
  medios: [] as { slug: string; condicionesCuotas?: { cuotas: number }[] }[],
  evidencia: [] as string[],
  reservas: [] as unknown[],
  admite: null as ((forma: unknown, cuotas: number) => boolean) | null,
}));

let reservasHechas = 0;
const reservarIntento = vi.fn<(...a: unknown[]) => Promise<unknown>>(async () => {
  reservasHechas += 1;
  return h.reservas.shift() ?? { intentoId: `i${reservasHechas}` };
});
const fijarReferenciaIntento = vi.fn<(...a: unknown[]) => Promise<undefined>>(async () => undefined);
const cerrarIntentoSinPago = vi.fn(async (_id: string, detalle: string) => {
  if (detalle.startsWith("credenciales_rechazadas:")) h.evidencia.push(detalle.split(":")[1]);
});
const registrarCobro = vi.fn<(...a: unknown[]) => Promise<boolean>>(async () => true);
const registrarErrorIntento = vi.fn<(...a: unknown[]) => Promise<undefined>>(async () => undefined);

vi.mock("@/lib/auth", () => ({ identidadActual: async () => h.identidad }));
vi.mock("@/lib/rate-limit", () => ({ permitirAsync: async () => h.permitir }));
vi.mock("@/lib/medios-pago-repo", () => ({ leerMediosPagoTolerante: async () => h.medios }));
vi.mock("@/lib/pedidos", async (original) => {
  const real = await original<typeof import("@/lib/pedidos")>();
  return {
    motivoNoCobrable: real.motivoNoCobrable,
    VENTANA_PAGO_MS: real.VENTANA_PAGO_MS,
    detalleCredencialesRechazadas: (c: string) => `credenciales_rechazadas:${c}`,
    cuentasRechazadasDelPedido: async () => [...h.evidencia],
    getPedidoParaPago: async (_id: string, dueno: DuenoPedidos) => {
      h.duenos.push(dueno);
      return h.pedido;
    },
    reservarIntento: (...a: unknown[]) => reservarIntento(...a),
    fijarReferenciaIntento: (...a: unknown[]) => fijarReferenciaIntento(...a),
    cerrarIntentoSinPago: (...a: [string, string]) => cerrarIntentoSinPago(...a),
    registrarCobro: (...a: unknown[]) => registrarCobro(...a),
    registrarErrorIntento: (...a: unknown[]) => registrarErrorIntento(...a),
    descartarReserva: async () => undefined,
  };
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

const crearPago = vi.fn<(cuenta: string, d: DatosPago) => Promise<EstadoPago>>();
const consultarPago = vi.fn<(cuenta: string, ref: string) => Promise<EstadoPago>>();
const cancelarPago = vi.fn<(cuenta: string, ref: string) => Promise<EstadoPago>>();
vi.mock("@/lib/pagos", async (orig) => ({
  ...(await orig<typeof import("@/lib/pagos")>()),
  proveedorPago: (id: string, cuenta: string): ProveedorPago | null =>
    id === "nave"
      ? {
          id: "nave",
          cuenta,
          configurado: () => true,
          urlNotificacion: (origen: string) => `${origen}/api/pagos/nave/webhook`,
          crearPago: (d: DatosPago) => crearPago(cuenta, d),
          consultarPago: (ref: string) => consultarPago(cuenta, ref),
          cancelarPago: (ref: string) => cancelarPago(cuenta, ref),
          ...(h.admite ? { admiteForma: h.admite } : {}),
        }
      : null,
}));

import { iniciarCobroConRedireccion } from "./cobro-redireccion";
import { limpiarMemoCuentas } from "./cuentas-sucursales";
import { ErrorProveedor } from "./tipos";
import { VENTANA_PAGO_MS } from "@/lib/pedidos";
import { ANONIMO, PA, SECRETO_PRUEBA, tokenDe } from "@/test/aislamiento-invitado";
import { setFlag } from "@/test/flags";

const CHECKOUT = "https://checkout-sandbox.ranty.io/pr-1";

const iniciar = (body: unknown = { pedidoId: "p1" }, headers: Record<string, string> = {}) =>
  iniciarCobroConRedireccion(
    "nave",
    new Request("https://tienda.example/api/pagos/nave", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.7", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );

function stubCuenta(s: string) {
  vi.stubEnv(`NAVE_CLIENT_ID_${s}`, `id-${s}`);
  vi.stubEnv(`NAVE_CLIENT_SECRET_${s}`, `secreto-${s}`);
  vi.stubEnv(`NAVE_POS_ID_${s}`, `pos-${s}`);
  vi.stubEnv(`NAVE_WEBHOOK_KEY_${s}`, `clave-webhook-${s}-0123456789abcdef0123456789`);
}

beforeEach(() => {
  limpiarMemoCuentas();
  vi.stubEnv("NAVE_ENTORNO", "sandbox");
  stubCuenta("MDP");
  stubCuenta("IGZ");
  h.identidad = { clerkUserId: "user_1", cliente: null, email: "ana@cliente.example" };
  h.permitir = true;
  h.duenos = [];
  h.evidencia = [];
  h.reservas = [];
  h.admite = null;
  h.medios = [{ slug: "nave", condicionesCuotas: [{ cuotas: 3 }, { cuotas: 6 }] }];
  h.pedido = {
    id: "p1", numero: "000123", total: 120000, pagoEstado: "pendiente", pagoMetodo: "nave",
    clienteEmail: "ana@cliente.example", facturacionTipoDoc: "DNI", facturacionNroDoc: "30111222",
    cuotas: null, estado: "pendiente", creadoEn: new Date(), sucursal: "mdp", facturaSucursal: null,
    contactoNombre: "Ana Gomez", contactoTelefono: "2235550100",
  };
  reservarIntento.mockClear();
  reservasHechas = 0;
  fijarReferenciaIntento.mockReset().mockResolvedValue(undefined);
  cerrarIntentoSinPago.mockClear();
  registrarCobro.mockClear();
  crearPago.mockReset().mockResolvedValue({ estado: "pendiente", referencia: "pr-1", detalle: "nave:CREADA", redireccion: CHECKOUT });
  consultarPago.mockReset().mockResolvedValue({ estado: "pendiente", referencia: "pr-viejo", detalle: "nave:PENDING", sinIntentoDelComprador: true });
  cancelarPago.mockReset().mockResolvedValue({ estado: "fallido", referencia: "pr-viejo", detalle: "nave:DISABLED" });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("iniciarCobroConRedireccion — camino feliz", () => {
  it("reserva el intento con la intención congelada, crea la intención, fija la referencia y devuelve la redirección", async () => {
    const r = await iniciar();
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ estado: "pendiente", redireccion: CHECKOUT });
    expect(r.headers.get("Cache-Control")).toBe("no-store");

    expect(reservarIntento).toHaveBeenCalledWith(
      "p1",
      "nave",
      "redireccion",
      { cuotas: 1, totalEsperado: 120000, conInteres: false },
      { cuenta: "mdp", cuentaPrevista: "mdp" },
    );
    expect(fijarReferenciaIntento).toHaveBeenCalledWith("i1", "pr-1");
    expect(fijarReferenciaIntento.mock.invocationCallOrder[0]).toBeGreaterThan(crearPago.mock.invocationCallOrder[0]);

    const [cuenta, datos] = crearPago.mock.calls[0];
    expect(cuenta).toBe("mdp");
    expect(datos).toMatchObject({
      pedidoId: "p1",
      monto: 120000,
      descripcion: "Pedido 000123 — Tienda Ejemplo",
      intentoId: "i1",
      urlNotificacion: "https://tienda.example/api/pagos/nave/webhook",
      urlRetorno: "https://tienda.example/checkout?pedido=p1&pago=nave",
      cuotas: 1,
      comprador: { id: "user_1", nombre: "Ana Gomez", email: "ana@cliente.example", telefono: "2235550100", tipoDoc: "DNI", nroDoc: "30111222" },
    });
    // Recién creado: la intención vive el tope (1 hora).
    expect(datos.venceEnSeg).toBe(3600);
  });

  it("cuotas sin interés congeladas: la intención las lleva sin interés", async () => {
    h.pedido!.cuotas = 3;
    expect((await iniciar()).status).toBe(200);
    expect(reservarIntento.mock.calls[0][3]).toEqual({ cuotas: 3, totalEsperado: 120000, conInteres: false });
    expect(crearPago.mock.calls[0][1].cuotas).toBe(3);
  });

  it("el monto y las cuotas no salen del body", async () => {
    await iniciar({ pedidoId: "p1", monto: 1, total: 1, cuotas: 12 });
    expect(crearPago.mock.calls[0][1].monto).toBe(120000);
    expect(crearPago.mock.calls[0][1].cuotas).toBe(1);
  });

  it("al pedido le quedan 10 minutos: la intención dura 600 s", async () => {
    h.pedido!.creadoEn = new Date(Date.now() - VENTANA_PAGO_MS + 600_000);
    expect((await iniciar()).status).toBe(200);
    const vence = crearPago.mock.calls[0][1].venceEnSeg!;
    expect(vence).toBeGreaterThanOrEqual(598);
    expect(vence).toBeLessThanOrEqual(600);
  });

  it("al pedido le quedan 20 horas: la intención dura 1 hora", async () => {
    h.pedido!.creadoEn = new Date(Date.now() - 4 * 3_600_000);
    expect((await iniciar()).status).toBe(200);
    expect(crearPago.mock.calls[0][1].venceEnSeg).toBe(3600);
  });

  it("pedido de igz: cobra con la cuenta de igz", async () => {
    h.pedido!.sucursal = "igz";
    await iniciar();
    expect(crearPago.mock.calls[0][0]).toBe("igz");
  });
});

describe("iniciarCobroConRedireccion — cortes antes de hablar con el procesador", () => {
  const sinLlamar = () => {
    expect(crearPago).not.toHaveBeenCalled();
    expect(reservarIntento).not.toHaveBeenCalled();
  };

  it("sin credenciales de ninguna cuenta: 409", async () => {
    vi.stubEnv("NAVE_ENTORNO", "");
    const r = await iniciar();
    expect(r.status).toBe(409);
    expect((await r.json()).motivo).toBe("procesador_no_configurado");
    sinLlamar();
  });

  it("rate limit: 429", async () => {
    h.permitir = false;
    expect((await iniciar()).status).toBe(429);
    sinLlamar();
  });

  it("body ilegible: 400", async () => {
    expect((await iniciar("no es json")).status).toBe(400);
    sinLlamar();
  });

  it("sin pedido: 400", async () => {
    expect((await iniciar({})).status).toBe(400);
    sinLlamar();
  });

  it("pedido ajeno o inexistente: 404", async () => {
    h.pedido = null;
    expect((await iniciar()).status).toBe(404);
    sinLlamar();
  });

  it("pedido de otro medio (Mercado Pago): 404", async () => {
    h.pedido!.pagoMetodo = "mercadopago";
    expect((await iniciar()).status).toBe(404);
    sinLlamar();
  });

  it("ya pagado: responde pagado sin volver a cobrar", async () => {
    h.pedido!.pagoEstado = "pagado";
    const r = await iniciar();
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ estado: "pagado", yaEstaba: true });
    sinLlamar();
  });

  it.each([
    ["cancelado", { estado: "cancelado" as const }],
    ["tomado por un operador", { estado: "confirmado" as const }],
    ["en revisión", { pagoRevision: "monto_distinto" }],
    ["vencido", { creadoEn: new Date(Date.now() - VENTANA_PAGO_MS - 1000) }],
  ])("pedido %s: 409 pedido_no_cobrable", async (_n, cambio) => {
    Object.assign(h.pedido!, cambio);
    const r = await iniciar();
    expect(r.status).toBe(409);
    expect((await r.json()).motivo).toBe("pedido_no_cobrable");
    sinLlamar();
  });

  it("le quedan menos de 5 minutos a la ventana del pedido: 409 sin crear la intención", async () => {
    h.pedido!.creadoEn = new Date(Date.now() - VENTANA_PAGO_MS + 200_000);
    const r = await iniciar();
    expect(r.status).toBe(409);
    expect((await r.json()).motivo).toBe("pedido_no_cobrable");
    sinLlamar();
  });

  it("cuotas congeladas que el medio no ofrece: 409 cuotas_distintas", async () => {
    h.pedido!.cuotas = 12;
    const r = await iniciar();
    expect(r.status).toBe(409);
    expect((await r.json()).motivo).toBe("cuotas_distintas");
    sinLlamar();
  });

  it("cuotas congeladas y el medio ya no tiene condiciones: 409", async () => {
    h.pedido!.cuotas = 3;
    h.medios = [{ slug: "nave" }];
    expect((await iniciar()).status).toBe(409);
    sinLlamar();
  });

  it("reserva sin stock (pago abandonado que se retoma): 409 sin_stock", async () => {
    h.reservas = [{ sinStock: ["42"] }];
    const r = await iniciar();
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ motivo: "sin_stock", ids: ["42"] });
    expect(crearPago).not.toHaveBeenCalled();
  });
});

describe("iniciarCobroConRedireccion — intento abierto (doble clic, dos pestañas, volver sin pagar)", () => {
  const abierto = { id: "i-viejo", proveedor: "nave", referencia: "pr-viejo", creadoEn: new Date(Date.now() - 600_000), cuenta: "mdp" };

  it("cancela la intención anterior con SU cuenta y abre otra", async () => {
    h.reservas = [{ abierto }, { intentoId: "i2" }];
    const r = await iniciar();
    expect(r.status).toBe(200);
    expect(cancelarPago).toHaveBeenCalledWith("mdp", "pr-viejo");
    expect(reservarIntento).toHaveBeenCalledTimes(2);
    expect(crearPago.mock.calls[0][1].intentoId).toBe("i2");
    expect(fijarReferenciaIntento).toHaveBeenCalledWith("i2", "pr-1");
  });

  it("la intención anterior ya tenía un pago aprobado: acredita y no abre otra", async () => {
    h.reservas = [{ abierto }];
    cancelarPago.mockResolvedValue({ estado: "pagado", referencia: "pr-viejo", detalle: "nave:APPROVED" });
    const r = await iniciar();
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ estado: "pagado", yaEstaba: true });
    expect(registrarCobro).toHaveBeenCalled();
    expect(crearPago).not.toHaveBeenCalled();
  });

  describe("la anterior tuvo un rechazo y todavía se puede pagar", () => {
    const conTerminos = { ...abierto, totalEsperado: 120000, cuotasSolicitadas: 1 };
    const MISMA = "https://checkout-sandbox.ranty.io/pr-viejo";
    const rechazada: EstadoPago = {
      estado: "pendiente", referencia: "pr-viejo", detalle: "nave:FAILURE_PROCESSED", rechazoReintentable: true, redireccion: MISMA,
    };

    it("vuelve a ESA intención: no cancela ni abre otra (evita cobrar dos veces)", async () => {
      h.reservas = [{ abierto: conTerminos }];
      consultarPago.mockResolvedValue(rechazada);
      const r = await iniciar();
      expect(r.status).toBe(200);
      expect(await r.json()).toEqual({ estado: "pendiente", redireccion: MISMA });
      expect(consultarPago).toHaveBeenCalledWith("mdp", "pr-viejo");
      expect(cancelarPago).not.toHaveBeenCalled();
      expect(crearPago).not.toHaveBeenCalled();
    });

    it("se aprobó después del rechazo: acredita y no abre otra", async () => {
      h.reservas = [{ abierto: conTerminos }];
      consultarPago.mockResolvedValue({ estado: "pagado", referencia: "pr-viejo", detalle: "nave:APPROVED" });
      const r = await iniciar();
      expect(await r.json()).toEqual({ estado: "pagado", yaEstaba: true });
      expect(registrarCobro).toHaveBeenCalledWith("p1", expect.objectContaining({ referencia: "pr-viejo", estado: "pagado" }));
      expect(crearPago).not.toHaveBeenCalled();
    });

    it.each([
      ["el total", { totalEsperado: 119000 }],
      ["las cuotas", { cuotasSolicitadas: 3 }],
    ])("si cambió %s, cierra la anterior y abre otra", async (_n, cambio) => {
      h.reservas = [{ abierto: { ...conTerminos, ...cambio } }, { intentoId: "i2" }];
      consultarPago.mockResolvedValue(rechazada);
      expect(await (await iniciar()).json()).toEqual({ estado: "pendiente", redireccion: CHECKOUT });
      expect(cancelarPago).toHaveBeenCalledWith("mdp", "pr-viejo");
    });

    it("sin adónde volver (por vencer): cierra la anterior y abre otra", async () => {
      h.reservas = [{ abierto: conTerminos }, { intentoId: "i2" }];
      consultarPago.mockResolvedValue({ ...rechazada, redireccion: undefined });
      expect(await (await iniciar()).json()).toEqual({ estado: "pendiente", redireccion: CHECKOUT });
      expect(cancelarPago).toHaveBeenCalledWith("mdp", "pr-viejo");
    });

    it("Nave no responde la consulta: 409, sin abrir otra", async () => {
      h.reservas = [{ abierto: conTerminos }];
      consultarPago.mockRejectedValue(new Error("timeout"));
      cancelarPago.mockRejectedValue(new Error("timeout"));
      const r = await iniciar();
      expect(r.status).toBe(409);
      expect((await r.json()).motivo).toBe("pago_en_curso");
      expect(crearPago).not.toHaveBeenCalled();
    });
  });

  it("una reserva recién abierta sin referencia (otro clic en curso): 409 pago_en_curso", async () => {
    h.reservas = [{ abierto: { ...abierto, referencia: null, creadoEn: new Date() } }];
    const r = await iniciar();
    expect(r.status).toBe(409);
    expect((await r.json()).motivo).toBe("pago_en_curso");
    expect(crearPago).not.toHaveBeenCalled();
  });
});

describe("iniciarCobroConRedireccion — errores del procesador", () => {
  it.each([401, 403])("credenciales rechazadas (%i): cierra el intento con la evidencia y prueba la otra cuenta", async (status) => {
    crearPago.mockImplementation(async (cuenta) => {
      if (cuenta === "mdp") throw new ErrorProveedor(`Nave respondió ${status}`, status);
      return { estado: "pendiente", referencia: "pr-igz", detalle: "nave:CREADA", redireccion: CHECKOUT };
    });
    const r = await iniciar();
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ estado: "pendiente", redireccion: CHECKOUT });
    expect(crearPago.mock.calls.map((c) => c[0])).toEqual(["mdp", "igz"]);
    expect(cerrarIntentoSinPago).toHaveBeenCalledWith("i1", "credenciales_rechazadas:mdp");
    expect(reservarIntento.mock.calls[1][4]).toEqual({ cuenta: "igz", cuentaPrevista: "mdp" });
    expect(fijarReferenciaIntento).toHaveBeenCalledWith("i2", "pr-igz");
  });

  it("todas las cuentas rechazan sus credenciales: 502 cuentas_rechazadas", async () => {
    crearPago.mockRejectedValue(new ErrorProveedor("Nave respondió 401", 401));
    const r = await iniciar();
    expect(r.status).toBe(502);
    expect((await r.json()).motivo).toBe("cuentas_rechazadas");
    expect(crearPago.mock.calls.map((c) => c[0])).toEqual(["mdp", "igz"]);
  });

  it.each([
    ["5xx", new ErrorProveedor("Nave respondió 503", 502)],
    ["4xx", new ErrorProveedor("Nave respondió 400", 400)],
    ["timeout", new Error("The operation was aborted due to timeout")],
  ])("%s: cierra el intento sin pago y responde 502 para reintentar, sin probar otra cuenta", async (_n, err) => {
    crearPago.mockRejectedValue(err);
    const r = await iniciar();
    expect(r.status).toBe(502);
    const body = await r.json();
    expect(body.error).toBe("No se pudo iniciar el pago. Inténtelo de nuevo en unos minutos.");
    expect(body.redireccion).toBeUndefined();
    expect(crearPago).toHaveBeenCalledTimes(1);
    expect(cerrarIntentoSinPago).toHaveBeenCalledWith("i1", expect.stringMatching(/^error_proveedor: /));
    expect(registrarErrorIntento).toHaveBeenCalled();
  });

  it("no se pudo fijar la referencia: cancela la intención (best-effort), cierra el intento y 502", async () => {
    fijarReferenciaIntento.mockRejectedValue(new Error("base caída"));
    const r = await iniciar();
    expect(r.status).toBe(502);
    expect(cancelarPago).toHaveBeenCalledWith("mdp", "pr-1");
    expect(cerrarIntentoSinPago).toHaveBeenCalledWith("i1", expect.any(String));
  });

  it("la cancelación best-effort también falla: igual 502, sin redirección", async () => {
    fijarReferenciaIntento.mockRejectedValue(new Error("base caída"));
    cancelarPago.mockRejectedValue(new Error("red"));
    const r = await iniciar();
    expect(r.status).toBe(502);
    expect((await r.json()).redireccion).toBeUndefined();
  });

  it.each([
    ["sin URL", undefined],
    ["http", "http://checkout.ranty.io/pr-1"],
    ["no es URL", "javascript:alert(1)"],
  ])("redirección inválida (%s): cancela la intención, cierra el intento y 502", async (_n, url) => {
    crearPago.mockResolvedValue({ estado: "pendiente", referencia: "pr-1", detalle: "nave:CREADA", redireccion: url });
    const r = await iniciar();
    expect(r.status).toBe(502);
    expect(cancelarPago).toHaveBeenCalledWith("mdp", "pr-1");
    expect(cerrarIntentoSinPago).toHaveBeenCalledWith("i1", expect.any(String));
  });
});

describe("iniciarCobroConRedireccion — invitado", () => {
  beforeEach(() => {
    vi.stubEnv("PEDIDO_LINK_SECRET", SECRETO_PRUEBA);
    vi.stubEnv("SHOP_TENANT_ID", "tenant-a.example");
    setFlag("compra-invitado", true);
    h.identidad = ANONIMO;
    h.pedido!.id = PA;
  });

  it("con el token de SU pedido: abre la intención y la vuelta lleva el token", async () => {
    const token = tokenDe(PA);
    const r = await iniciar({ pedidoId: PA }, { "x-pedido-token": token });
    expect(r.status).toBe(200);
    expect(h.duenos[0]).toMatchObject({ invitadoOrderId: PA });
    const datos = crearPago.mock.calls[0][1];
    expect(datos.urlRetorno).toBe(`https://tienda.example/checkout?pedido=${PA}&pago=nave&t=${encodeURIComponent(token)}`);
    expect(datos.comprador?.id).toBe(`inv-${PA}`);
  });

  it("sin token: 401 sin leer el pedido", async () => {
    expect((await iniciar({ pedidoId: PA })).status).toBe(401);
    expect(h.duenos).toEqual([]);
    expect(crearPago).not.toHaveBeenCalled();
  });
});

describe("iniciarCobroConRedireccion — forma congelada (Nave por forma)", () => {
  it("la forma viaja al adaptador, que elige el punto de venta con ella", async () => {
    h.pedido!.formaCobro = "credito";
    h.pedido!.cuotas = 3;
    h.admite = () => true;
    expect((await iniciar()).status).toBe(200);
    expect(crearPago.mock.calls[0][1]).toMatchObject({ forma: "credito", cuotas: 3 });
  });

  it("débito y crédito en 1 pago en 1 cuota: pasan, con su forma", async () => {
    for (const forma of ["debito", "credito_1pago"] as const) {
      crearPago.mockClear();
      h.pedido!.formaCobro = forma;
      h.pedido!.cuotas = 1;
      expect((await iniciar()).status).toBe(200);
      expect(crearPago.mock.calls[0][1]).toMatchObject({ forma, cuotas: 1 });
    }
  });

  it("cuotas que no corresponden a la forma: 409 cuotas_distintas, sin reservar ni llamar a Nave", async () => {
    const casos: [NonNullable<PedidoParaPago["formaCobro"]>, number | null][] = [
      ["credito_1pago", 3],
      ["debito", 6],
      ["credito", 1],
      ["credito", null],
    ];
    for (const [forma, cuotas] of casos) {
      h.pedido!.formaCobro = forma;
      h.pedido!.cuotas = cuotas;
      const r = await iniciar();
      expect(r.status, `${forma} en ${cuotas}`).toBe(409);
      expect((await r.json()).motivo).toBe("cuotas_distintas");
    }
    expect(reservarIntento).not.toHaveBeenCalled();
    expect(crearPago).not.toHaveBeenCalled();
  });

  it("la cuenta del pedido no cobra esa forma (sin POS de cuotas): 409 forma_no_disponible, falla cerrado", async () => {
    h.pedido!.formaCobro = "credito";
    h.pedido!.cuotas = 3;
    h.admite = (forma) => forma !== "credito";
    const r = await iniciar();
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({
      motivo: "forma_no_disponible",
      error: "El medio de pago no está disponible por el momento. Seleccione otro medio de pago o inténtelo nuevamente más tarde.",
    });
    expect(reservarIntento).not.toHaveBeenCalled();
    expect(crearPago).not.toHaveBeenCalled();
  });
});
