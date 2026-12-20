import { beforeEach, describe, expect, it, vi } from "vitest";
import { reglaLegada } from "@/lib/envio-gratis";
import { CONFIG_ENVIO_DEFAULT, type ConfigEnvio } from "@/lib/envio";

// Los textos de siempre son los de usted: la marca de estos tests trata de usted (el trato de vos se
// prueba en los módulos de textos). Pisa la marca por defecto de `test/setup-flags.ts` (Central, vos).
vi.mock("@/lib/marca", async () => {
  const base = await import("@/lib/marca-base");
  return { ...base, getMarca: vi.fn(async () => ({ ...base.MARCA_POR_DEFECTO, registro: "usted" as const })) };
});


/**
 * Envío a domicilio configurable (change `envio-gratis-configurable`): el servidor relee la
 * configuración SIN caché y decide con ella. Un envío a domicilio nunca se rechaza por no ser
 * gratis (se crea con costo 0, a coordinar); sólo si el admin lo desactivó. La provincia sale del
 * cuerpo del pedido y es obligatoria para el domicilio.
 */

const crearPedido = vi.fn();
let config: ConfigEnvio = CONFIG_ENVIO_DEFAULT;
let subtotal = 120_000;

vi.mock("@/lib/rate-limit", () => ({ permitirAsync: async () => true }));
vi.mock("@/lib/pedido-avisos", () => ({ avisoOperadorAlCrear: () => true, avisarPedidoRecibido: vi.fn() }));
vi.mock("next/server", async (orig) => ({
  ...(await orig<typeof import("next/server")>()),
  after: () => {},
}));
vi.mock("@/lib/auth", () => ({
  identidadActual: async () => ({ clerkUserId: "user_1", cliente: null, email: "ana@cliente.example" }),
}));
vi.mock("@/lib/cotizacion", async (orig) => ({
  ...(await orig<typeof import("@/lib/cotizacion")>()),
  cotizar: async () => ({
    lineas: [{ id: "1", qty: 1 }],
    hayProblemas: false,
    subtotal,
    iva: 0,
    costoEnvio: 0,
    total: subtotal,
  }),
}));
vi.mock("@/lib/pedidos", () => ({
  crearPedido: (...a: unknown[]) => crearPedido(...a),
  getPedidoPorClave: async () => null,
  listarPedidos: async () => [],
}));
vi.mock("@/lib/facturacion-db", () => ({
  getPerfilFacturacion: async () => ({ pais: "AR", tipoDoc: "DNI", nroDoc: "1", razonSocial: "X", condicionIva: "CF" }),
  perfilCompleto: () => true,
}));
vi.mock("@/lib/cuotas-flag", () => ({ cuotasHabilitadas: () => true }));
// Medios del CRM (`medios_pago_shop`): los tres de siempre; mercadopago es la fila fija con cobro online.
const mediosCrm = ["transferencia", "efectivo", "mercadopago"].map((slug, orden) => ({
  slug,
  nombre: slug,
  instrucciones: "",
  activo: true,
  aplicaRetiro: true,
  aplicaEnvio: slug !== "efectivo",
  cobroOnline: slug === "mercadopago",
  orden,
}));
vi.mock("@/lib/medios-pago-repo", () => ({ leerMediosPagoTolerante: async () => mediosCrm }));
vi.mock("@/lib/sucursales-repo", async (orig) => ({
  ...(await orig<typeof import("@/lib/sucursales-repo")>()),
  leerConfigEnvio: async () => config,
}));

import { POST } from "./route";

const conEnvio = {
  entregaTipo: "envio",
  entregaCiudad: "Posadas",
  entregaDireccion: "Calle 1",
  entregaProvincia: "Misiones",
  pagoMetodo: "transferencia",
};

const post = (extra: Record<string, unknown> = {}) =>
  POST(
    new Request("http://localhost/api/pedidos", {
      method: "POST",
      body: JSON.stringify({
        items: [{ id: "1", qty: 1 }],
        contactoNombre: "Ana",
        contactoTelefono: "123",
        entregaTipo: "retiro",
        pagoMetodo: "transferencia",
        ...extra,
      }),
    }),
  );

const datosGuardados = () => crearPedido.mock.calls[0][1];

const GRATIS_MISIONES: ConfigEnvio = {
  domicilioActivo: true,
  gratisReglas: reglaLegada({ alcance: "provincias", provincias: ["misiones"], minimo: 100_000 }),
};

beforeEach(() => {
  config = CONFIG_ENVIO_DEFAULT;
  subtotal = 120_000;
  crearPedido.mockReset();
  crearPedido.mockImplementation(async () => ({ id: "p1", numero: "PED-1", repetido: false, cuotas: null }));
});

describe("POST /api/pedidos — envío a domicilio configurable", () => {
  it("con el envío gratis apagado crea el pedido a coordinar (envioGratis=false), no lo rechaza", async () => {
    const r = await post(conEnvio);
    expect(r.status).toBeLessThan(300);
    expect(datosGuardados()).toMatchObject({ entregaTipo: "envio", envioGratis: false });
  });

  it("en alcance y sobre el mínimo: envioGratis=true", async () => {
    config = GRATIS_MISIONES;
    expect((await post(conEnvio)).status).toBeLessThan(300);
    expect(datosGuardados().envioGratis).toBe(true);
  });

  it("bajo el mínimo o fuera de alcance: se crea igual, a coordinar", async () => {
    config = GRATIS_MISIONES;
    subtotal = 50_000;
    expect((await post(conEnvio)).status).toBeLessThan(300);
    expect(datosGuardados().envioGratis).toBe(false);

    crearPedido.mockClear();
    subtotal = 500_000;
    expect((await post({ ...conEnvio, entregaProvincia: "Salta" })).status).toBeLessThan(300);
    expect(datosGuardados().envioGratis).toBe(false);
  });

  it("si el admin lo desactivó entre cotizar y pedir: 409 envio_inactivo y retiro sigue andando", async () => {
    config = { domicilioActivo: false, gratisReglas: [] };
    const r = await post(conEnvio);
    expect(r.status).toBe(409);
    const json = await r.json();
    expect(json.motivo).toBe("envio_inactivo");
    expect(json.error).toBe("El envío a domicilio no está disponible. Elija retiro en el local.");
    expect(crearPedido).not.toHaveBeenCalled();

    expect((await post()).status).toBeLessThan(300);
    expect(datosGuardados().envioGratis).toBeNull();
  });

  it("la provincia canónica es obligatoria para el domicilio (400)", async () => {
    const sin = await post({ ...conEnvio, entregaProvincia: undefined });
    expect(sin.status).toBe(400);
    const rara = await post({ ...conEnvio, entregaProvincia: "Narnia" });
    expect(rara.status).toBe(400);
    expect(crearPedido).not.toHaveBeenCalled();
  });

  it("acepta la provincia como clave de zona", async () => {
    config = GRATIS_MISIONES;
    expect((await post({ ...conEnvio, entregaProvincia: "misiones" })).status).toBeLessThan(300);
    expect(datosGuardados().envioGratis).toBe(true);
  });

  it("un envío sin ciudad ni dirección ya no existe: 400", async () => {
    const r = await post({ entregaTipo: "envio", entregaProvincia: "Misiones" });
    expect(r.status).toBe(400);
  });
});

describe("POST /api/pedidos — precio cambiado desde que el comprador lo vio", () => {
  it("total visto igual al recotizado: crea el pedido", async () => {
    expect((await post({ totalVisto: 120_000 })).status).toBeLessThan(300);
    expect(crearPedido).toHaveBeenCalledTimes(1);
  });

  it("total visto distinto: 409 precio_cambio con el total nuevo y no crea el pedido", async () => {
    const r = await post({ totalVisto: 100_000 });
    expect(r.status).toBe(409);
    const json = await r.json();
    expect(json.motivo).toBe("precio_cambio");
    expect(json.totalNuevo).toBe(120_000);
    expect(json.error).toBe("El precio de algunos productos cambió. Revise el nuevo total antes de confirmar.");
    expect(json.cotizacion.total).toBe(120_000);
    expect(crearPedido).not.toHaveBeenCalled();
  });

  it("sin total visto (compatibilidad): crea como hoy", async () => {
    expect((await post()).status).toBeLessThan(300);
    expect(crearPedido).toHaveBeenCalledTimes(1);
  });

  it("total visto inválido se ignora", async () => {
    expect((await post({ totalVisto: "abc" })).status).toBeLessThan(300);
  });
});


describe("POST /api/pedidos — envío gratis por localidad (change `envio-gratis-por-zona`)", () => {
  const MDP: ConfigEnvio = {
    domicilioActivo: true,
    gratisReglas: [
      {
        id: "r-mdp",
        nombre: "Mar del Plata",
        minimo: 82_644.63,
        orden: 0,
        destinos: [
          {
            tipo: "localidad",
            provinciaClave: "buenosaires",
            georefId: "0642",
            etiqueta: "Mar del Plata — Buenos Aires",
            nombreNorm: "mardelplata",
            abreviaturas: ["mdp"],
          },
        ],
      },
    ],
  };
  const aMdp = { ...conEnvio, entregaCiudad: "Mar del Plata", entregaProvincia: "Buenos Aires" };

  it("Mar del Plata sobre el mínimo: gratis y la regla congelada en el pedido", async () => {
    config = MDP;
    subtotal = 82_644.63;
    expect((await post(aMdp)).status).toBeLessThan(300);
    expect(datosGuardados()).toMatchObject({
      envioGratis: true,
      envioGratisRegla: { v: 1, id: "r-mdp", nombre: "Mar del Plata", alcance: "localidad", destino: "Mar del Plata", minimo: 82_644.63 },
    });
  });

  it("bajo el mínimo: a coordinar, sin regla congelada", async () => {
    config = MDP;
    subtotal = 74_380.17;
    expect((await post(aMdp)).status).toBeLessThan(300);
    expect(datosGuardados().envioGratis).toBe(false);
    expect(datosGuardados().envioGratisRegla).toBeUndefined();
  });

  it("Bahía Blanca con el georefId de Mar del Plata en el body: no aplica (decide la ciudad)", async () => {
    config = MDP;
    subtotal = 500_000;
    expect((await post({ ...aMdp, entregaCiudad: "Bahía Blanca", destino: { georefId: "0642" } })).status).toBeLessThan(300);
    expect(datosGuardados().envioGratis).toBe(false);
  });

  it("regla legada de provincia: congela la regla «legacy»", async () => {
    config = GRATIS_MISIONES;
    expect((await post(conEnvio)).status).toBeLessThan(300);
    expect(datosGuardados().envioGratisRegla).toMatchObject({ v: 1, id: "legacy", alcance: "provincia", destino: "Misiones" });
  });
});
