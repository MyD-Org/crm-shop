import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONFIG_ENVIO_DEFAULT } from "@/lib/envio";
import { setFlag } from "@/test/flags";
import { tarifasDePrueba, transportistaDePrueba } from "@/test/envio-transportista";
import { EnvioCambioError } from "@/lib/envio-snapshot";

// Los textos de siempre son los de usted: la marca de estos tests trata de usted (el trato de vos se
// prueba en los módulos de textos). Pisa la marca por defecto de `test/setup-flags.ts` (Central, vos).
vi.mock("@/lib/marca", async () => {
  const base = await import("@/lib/marca-base");
  return { ...base, getMarca: vi.fn(async () => ({ ...base.MARCA_POR_DEFECTO, registro: "usted" as const })) };
});


/**
 * `POST /api/pedidos` con un transportista (change `envios-multiproveedor`): el servidor vuelve a cotizar, el
 * pedido congela la opción elegida y, si esa opción ya no está o cambió de precio, 409 sin crear nada.
 */

const crearPedido = vi.fn();
const leerConfigEnvio = vi.fn();
const cotizar = vi.fn();
const direccionParaEnvio = vi.fn();
const pedirTarifas = vi.fn();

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
  cotizar: (...a: unknown[]) => cotizar(...a),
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
vi.mock("@/lib/cuotas-flag", () => ({ cuotasHabilitadas: () => false }));
vi.mock("@/lib/direcciones-envio-db", () => ({ direccionParaEnvio: (...a: unknown[]) => direccionParaEnvio(...a) }));
const mediosCrm = ["transferencia", "mercadopago"].map((slug, orden) => ({
  slug,
  nombre: slug,
  instrucciones: "",
  activo: true,
  aplicaRetiro: true,
  aplicaEnvio: true,
  cobroOnline: slug === "mercadopago",
  orden,
}));
vi.mock("@/lib/medios-pago-repo", () => ({ leerMediosPagoTolerante: async () => mediosCrm }));
vi.mock("@/lib/sucursales-repo", async (orig) => ({
  ...(await orig<typeof import("@/lib/sucursales-repo")>()),
  leerConfigEnvio: (...a: unknown[]) => leerConfigEnvio(...a),
}));

vi.mock("@/lib/envios/tarifas", async (orig) => ({
  ...(await orig<typeof import("@/lib/envios/tarifas")>()),
  pedirTarifas: (...a: unknown[]) => pedirTarifas(...a),
}));

import { POST } from "./route";

const conEnvio = {
  entregaTipo: "envio",
  entregaCiudad: "Rosario",
  entregaDireccion: "Calle Ejemplo 123",
  entregaProvincia: "Santa Fe",
  destino: { calle: "Calle Ejemplo 123", localidad: "Rosario", cp: "S2000ABC" },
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
        ...conEnvio,
        ...extra,
      }),
    }),
  );

const datosGuardados = () => crearPedido.mock.calls[0][1];

beforeEach(() => {
  setFlag("envio-por-zona", true);
  pedirTarifas.mockReset();
  pedirTarifas.mockResolvedValue([tarifasDePrueba()]);
  crearPedido.mockReset();
  crearPedido.mockImplementation(async () => ({ id: "p1", numero: "PED-1", repetido: false, cuotas: null }));
  cotizar.mockReset();
  cotizar.mockImplementation(async (_l: unknown, o: { costoEnvioPara?: (s: number) => number }) => {
    const costoEnvio = o.costoEnvioPara ? o.costoEnvioPara(1000) : 0;
    return { lineas: [{ id: "1", qty: 1 }], hayProblemas: false, subtotal: 1000, iva: 210, costoEnvio, total: 1210 + costoEnvio };
  });
  leerConfigEnvio.mockReset();
  leerConfigEnvio.mockImplementation(async (_db: unknown, opts?: { conMetodos?: boolean }) => ({
    ...CONFIG_ENVIO_DEFAULT,
    ...(opts?.conMetodos ? { metodos: [], transportistas: [transportistaDePrueba()] } : {}),
  }));
  direccionParaEnvio.mockReset();
  direccionParaEnvio.mockResolvedValue(null);
});

afterEach(() => vi.unstubAllEnvs());

const DOMICILIO = "correo-argentino:CP:domicilio";
const SUCURSAL = "correo-argentino:CP:sucursal";
const agencia = { codigo: "S0001", nombre: "Centro", direccion: "Calle Sucursal 1", ciudad: "Rosario", cp: "2000" };

describe("POST /api/pedidos — transportista", () => {
  it("a domicilio: cobra la opción elegida y guarda los datos de entrega por separado", async () => {
    const r = await post({ envioOpcion: DOMICILIO, entregaPiso: "2", entregaDepto: "B", totalVisto: 13_210, costoEnvioVisto: 12_000 });
    expect(r.status).toBe(201);
    expect(crearPedido.mock.calls[0][2]).toMatchObject({ costoEnvio: 12_000 });
    expect(datosGuardados()).toMatchObject({
      entregaDireccion: "Calle Ejemplo 123",
      entregaCp: "2000",
      entregaProvincia: "Santa Fe",
      entregaPiso: "2",
      entregaDepto: "B",
      envioTransporte: { proveedor: "correo-argentino", cuenta: "mdp", entrega: "domicilio", precio: 12_000, sucursal: null },
    });
    expect(datosGuardados()).not.toHaveProperty("envioZona");
    expect(pedirTarifas).toHaveBeenCalledWith(expect.objectContaining({ cp: "S2000ABC", provinciaClave: "santafe" }));
  });

  it("a sucursal: sin calle; la dirección del pedido es la de la sucursal que resolvió el servidor", async () => {
    pedirTarifas.mockResolvedValue([tarifasDePrueba({ sucursal: agencia })]);
    const r = await post({ envioOpcion: SUCURSAL, envioSucursal: "S0001", entregaDireccion: "", totalVisto: 11_010, costoEnvioVisto: 9_800 });
    expect(r.status).toBe(201);
    expect(datosGuardados().entregaDireccion).toBe("Sucursal Centro: Calle Sucursal 1, Rosario");
    expect(datosGuardados().envioTransporte.sucursal.codigo).toBe("S0001");
  });

  it.each([
    ["sin elegirla", { envioSucursal: undefined }],
    ["con una que no está en la lista", { envioSucursal: "NOEXISTE" }],
  ])("a sucursal %s: 422 y no se crea", async (_n, extra) => {
    const r = await post({ envioOpcion: SUCURSAL, totalVisto: 11_010, costoEnvioVisto: 9_800, ...extra });
    expect(r.status).toBe(422);
    expect((await r.json()).motivo).toBe("sucursal_envio");
    expect(crearPedido).not.toHaveBeenCalled();
  });

  it("el transportista dejó de contestar: 409 aunque el total coincida", async () => {
    pedirTarifas.mockResolvedValue([]);
    const r = await post({ envioOpcion: DOMICILIO, totalVisto: 1_210, costoEnvioVisto: 0 });
    expect(r.status).toBe(409);
    expect((await r.json()).motivo).toBe("envio_cambio");
    expect(crearPedido).not.toHaveBeenCalled();
  });

  it("cambió la tarifa: 409 con el total nuevo", async () => {
    const r = await post({ envioOpcion: DOMICILIO, totalVisto: 11_210, costoEnvioVisto: 10_000 });
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ motivo: "envio_cambio", totalNuevo: 13_210 });
  });

  it("al asignar sucursal resultó otra: vuelve a cotizar desde ahí y responde 409", async () => {
    crearPedido.mockRejectedValue(new EnvioCambioError({ sucursal: "igz", conTraslado: false }));
    const r = await post({ envioOpcion: DOMICILIO, totalVisto: 13_210, costoEnvioVisto: 12_000 });
    expect(r.status).toBe(409);
    expect(pedirTarifas).toHaveBeenLastCalledWith(expect.objectContaining({ sucursalOrigen: "igz" }));
  });
});
