import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PedidoParaPago } from "@/lib/pedidos";

// Los textos de siempre son los de usted: la marca de estos tests trata de usted (el trato de vos se
// prueba en los módulos de textos). Pisa la marca por defecto de `test/setup-flags.ts` (Central, vos).
vi.mock("@/lib/marca", async () => {
  const base = await import("@/lib/marca-base");
  return { ...base, getMarca: vi.fn(async () => ({ ...base.MARCA_POR_DEFECTO, registro: "usted" as const })) };
});


/**
 * La ruta de cobro sólo chequeaba dueño y "ya pagado": nunca miraba el método
 * del pedido. Con "a_coordinar" eso dejaba cobrar por Mercado Pago un pedido
 * que el comprador confirmó SIN medio de pago, con sólo conocer su id. Acá se
 * fija que un pedido que no es de Mercado Pago no se cobra nunca, y que con los
 * credenciales no se cobra ninguno. Con el medio desactivado en el CRM un pedido ya creado de
 * Mercado Pago sí se cobra: la ruta no mira la tabla de medios.
 */

const crearPago = vi.fn();
const registrarCobro = vi.fn();
const registrarIntentoFallido = vi.fn();
const getPedidoParaPago = vi.fn();
let pedido: PedidoParaPago | null;
let configurado = true;

// Formas de pago del medio (migración 0073 del CRM): sin dato = todas las de su procesador.
vi.mock("@/lib/medios-pago-repo", () => ({
  leerMediosPagoTolerante: async () => [{ slug: "mercadopago" }, { slug: "payway" }],
}));
vi.mock("@/lib/auth", () => ({
  identidadActual: async () => ({ clerkUserId: "user_1", cliente: null, email: "ana@cliente.example" }),
}));
vi.mock("@/lib/rate-limit", () => ({ permitirAsync: async () => true }));
vi.mock("@/lib/pedidos", async (original) => ({
  motivoNoCobrable: (await original<typeof import("@/lib/pedidos")>()).motivoNoCobrable,
  reservarIntento: async () => ({ intentoId: "i1" }),
  getPedidoParaPago: (...a: unknown[]) => getPedidoParaPago(...a),
  registrarCobro: (...a: unknown[]) => registrarCobro(...a),
  registrarIntentoFallido: (...a: unknown[]) => registrarIntentoFallido(...a),
  registrarErrorIntento: async () => undefined,
}));
vi.mock("@/lib/pagos/intento-abierto", () => ({
  resolverIntentoAbierto: async () => "en_curso",
}));
// Proveedor de Mercado Pago ligado a la cuenta del pedido: un doble. La elección de la cuenta se prueba
// en lib/pagos/cobrar.cuenta.test.ts; acá la cuenta es "igz" y está configurada según el test.
vi.mock("@/lib/pagos/mercadopago", async (orig) => ({
  ...(await orig<typeof import("@/lib/pagos/mercadopago")>()),
  crearMercadoPago: (cuenta: string) => ({
    id: "mercadopago",
    cuenta,
    configurado: () => configurado,
    urlNotificacion: () => undefined,
    crearPago: (...a: unknown[]) => crearPago(...a),
    consultarPago: async () => {
      throw new Error("no se usa");
    },
    cancelarPago: async () => {
      throw new Error("no se usa");
    },
  }),
}));
vi.mock("@/lib/pagos/credenciales", async (orig) => ({
  ...(await orig<typeof import("@/lib/pagos/credenciales")>()),
  hayCuentaConfigurada: () => configurado,
}));
vi.mock("@/lib/pagos/cuentas-sucursales", () => ({
  cuentaParaCobrar: async () =>
    (() => configurado)() ? { ok: true, cuenta: "igz", prevista: "igz", fallback: false } : { ok: false, motivo: "sin_cuenta" },
  proveedorDeIntento: async () => null,
}));
vi.mock("@/lib/cuotas-flag", () => ({ cuotasHabilitadas: () => true }));

import { POST } from "./route";

const pagar = () =>
  POST(
    new Request("http://localhost/api/pagos/mercadopago", {
      method: "POST",
      body: JSON.stringify({ pedidoId: "p1", medio: "tarjeta", token: "tok", cuotas: 1 }),
    }),
  );

const nadaSeCobro = () => {
  expect(crearPago).not.toHaveBeenCalled();
  expect(registrarCobro).not.toHaveBeenCalled();
  // Tampoco se deja rastro de "intento fallido": eso escribe pago_detalle, y un
  // pedido a coordinar tiene que quedar con sus columnas de pago intactas.
  expect(registrarIntentoFallido).not.toHaveBeenCalled();
};

beforeEach(() => {
  configurado = true;
  pedido = {
    id: "p1", numero: "PED-1", total: 120000, pagoEstado: "pendiente", pagoMetodo: "mercadopago",
    clienteEmail: "ana@cliente.example", facturacionTipoDoc: null, facturacionNroDoc: null,
    cuotas: null, estado: "pendiente", creadoEn: new Date(),
  };
  getPedidoParaPago.mockReset();
  getPedidoParaPago.mockImplementation(async () => pedido);
  crearPago.mockReset();
  crearPago.mockResolvedValue({ estado: "pagado", referencia: "r1", detalle: "accredited" });
  registrarCobro.mockReset();
  registrarIntentoFallido.mockReset();
});

describe("POST /api/pagos/mercadopago — método del pedido", () => {
  it("con credenciales + pedido de Mercado Pago → se cobra como siempre", async () => {
    const r = await pagar();
    expect(r.status).toBe(200);
    expect(crearPago).toHaveBeenCalledTimes(1);
    expect(registrarCobro).toHaveBeenCalledTimes(1);
  });

  it.each(["a_coordinar", "transferencia", "efectivo", "cuenta_corriente"])(
    "pedido con método %s → el mismo 404 que un pedido ajeno, sin tocar Mercado Pago",
    async (pagoMetodo) => {
      pedido = { ...pedido!, pagoMetodo };
      const r = await pagar();
      expect(r.status).toBe(404);
      expect(await r.json()).toEqual({ error: "No encontramos ese pedido." });
      nadaSeCobro();
    },
  );

  it("un a_coordinar ya marcado como pagado tampoco contesta 'pagado'", async () => {
    // El chequeo del método va ANTES del atajo de "ya estaba pago": la ruta no
    // confirma nada sobre un pedido que no es suyo para cobrar.
    pedido = { ...pedido!, pagoMetodo: "a_coordinar", pagoEstado: "pagado" };
    const r = await pagar();
    expect(r.status).toBe(404);
    nadaSeCobro();
  });
});

describe("POST /api/pagos/mercadopago — sin ninguna cuenta con credenciales", () => {
  beforeEach(() => {
    configurado = false;
  });

  it("no cobra ni un pedido de Mercado Pago", async () => {
    const r = await pagar();
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({
      error:
        "El medio de pago no está disponible por el momento. Seleccione otro medio de pago o inténtelo nuevamente más tarde.",
      motivo: "mp_no_configurado",
    });
    nadaSeCobro();
    // Se corta antes de leer el pedido.
    expect(getPedidoParaPago).not.toHaveBeenCalled();
  });

  it("tampoco un a_coordinar", async () => {
    pedido = { ...pedido!, pagoMetodo: "a_coordinar" };
    const r = await pagar();
    expect(r.status).toBe(409);
    nadaSeCobro();
  });
});

describe("POST /api/pagos/mercadopago — medio desactivado en el CRM", () => {
  it("un pedido ya creado de Mercado Pago se cobra igual (la ruta no mira la tabla de medios)", async () => {
    const r = await pagar();
    expect(r.status).toBe(200);
    expect(crearPago).toHaveBeenCalledTimes(1);
  });
});
