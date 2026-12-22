import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONFIG_ENVIO_DEFAULT } from "@/lib/envio";
import { setFlag } from "@/test/flags";
import { tarifasDePrueba, transportistaDePrueba } from "@/test/envio-transportista";

/** Transportistas en `/api/carrito/cotizar`: origen, código postal y envío congelado al cambiar el medio. */
const ID = "00000000-0000-4000-8000-0000000000f1";
const pedirTarifas = vi.fn();
const congelado = vi.fn();
const cotizar = vi.fn();
const leerConfigEnvio = vi.fn();
let clerkUserId: string | null = "user_ana";
vi.mock("@/lib/auth", () => ({ identidadActual: async () => ({ clerkUserId, cliente: null }) }));
vi.mock("@/lib/cotizacion", async (orig) => ({ ...(await orig<typeof import("@/lib/cotizacion")>()), cotizar: (...a: unknown[]) => cotizar(...a) }));
vi.mock("@/lib/sucursales-repo", async (orig) => ({
  ...(await orig<typeof import("@/lib/sucursales-repo")>()),
  leerConfigEnvio: () => leerConfigEnvio(),
}));
vi.mock("@/lib/zona-servidor", () => ({ dispDelVisitante: async () => undefined }));
vi.mock("@/lib/sucursales-datos", () => ({
  sucursalesCacheadas: async () => ({
    sucursales: [{ slug: "mdp", activa: true, predeterminada: true, orden: 0 }, { slug: "igz", activa: true, predeterminada: false, orden: 1 }],
    zonas: [{ id: "z1", provinciaClave: "misiones", sucursal: "igz" }],
  }),
}));
vi.mock("@/lib/envios/tarifas", async (orig) => ({ ...(await orig<typeof import("@/lib/envios/tarifas")>()), pedirTarifas: (...a: unknown[]) => pedirTarifas(...a) }));
vi.mock("@/lib/pedidos", () => ({ envioCongeladoDelPedido: (...a: unknown[]) => congelado(...a) }));
vi.mock("@/lib/cupones/repo", () => ({ cuponDelPedido: async () => null }));

import { POST } from "./route";
import { acuñarTokenCompra } from "@/lib/pedido-token";
import { HEADER_TOKEN_PEDIDO } from "@/lib/invitado-token-cliente";

const pedir = async (extra: Record<string, unknown> = {}, headers: Record<string, string> = {}) =>
  (
    await POST(
      new Request("https://tienda.example/api/carrito/cotizar", {
        method: "POST",
        headers,
        body: JSON.stringify({ items: [{ id: "1", qty: 1 }], entregaTipo: "envio", provincia: "Misiones", destino: { localidad: "Ciudad", cp: "3300" }, ...extra }),
      }),
    )
  ).json();

afterEach(() => vi.unstubAllEnvs());
beforeEach(() => {
  clerkUserId = "user_ana";
  setFlag("envio-por-zona", true);
  setFlag("sucursales", true);
  pedirTarifas.mockReset().mockResolvedValue([tarifasDePrueba()]);
  congelado.mockReset().mockResolvedValue(null);
  leerConfigEnvio.mockReset().mockResolvedValue({ ...CONFIG_ENVIO_DEFAULT, transportistas: [transportistaDePrueba()] });
  cotizar.mockReset().mockImplementation(async (_l: unknown, o: { costoEnvioPara?: (s: number) => number }) => {
    const costoEnvio = o.costoEnvioPara?.(1000) ?? 0;
    return { lineas: [], subtotal: 1000, iva: 210, costoEnvio, total: 1210 + costoEnvio, hayProblemas: false, flujo: "normal" };
  });
});

describe("cotizar con transportistas", () => {
  it("cotiza desde la sucursal que va a asignar el pedido", async () => {
    await pedir();
    expect(pedirTarifas).toHaveBeenCalledWith(expect.objectContaining({ sucursalOrigen: "igz", cp: "3300" }));
  });

  it("al cambiar el medio de un pedido rige su envío congelado, sin pedir tarifas", async () => {
    congelado.mockResolvedValue({ costo: 12_345, conMetodo: true });
    const r = await pedir({ pedidoId: ID });
    expect(congelado).toHaveBeenCalledWith(ID, expect.objectContaining({ clerkUserId: "user_ana" }));
    expect(pedirTarifas).not.toHaveBeenCalled();
    expect(r).toMatchObject({ costoEnvio: 12_345, total: 13_555, envio: { costo: 12_345, gratis: false, aCoordinar: false } });
    expect(r.envio.opciones).toBeUndefined();
  });

  it("invitado: sólo con el token de ESE pedido se lee su envío; con otro, o sin token, cotiza como un carrito", async () => {
    clerkUserId = null;
    vi.stubEnv("SHOP_TENANT_ID", "tenant-a.example");
    vi.stubEnv("PEDIDO_LINK_SECRET", "secreto-de-prueba-pedido-link-0123456789");
    setFlag("compra-invitado", true);
    congelado.mockResolvedValue({ costo: 12_345, conMetodo: true });
    const propio = { [HEADER_TOKEN_PEDIDO]: acuñarTokenCompra(ID).token };
    const ajeno = { [HEADER_TOKEN_PEDIDO]: acuñarTokenCompra("00000000-0000-4000-8000-0000000000f2").token };
    await pedir({ pedidoId: ID }, ajeno);
    await pedir({ pedidoId: ID });
    // Sin `pedidoId` el token no abre nada.
    await pedir({}, propio);
    expect(congelado).not.toHaveBeenCalled();
    expect(pedirTarifas).toHaveBeenCalledTimes(3);
    expect(await pedir({ pedidoId: ID }, propio)).toMatchObject({ costoEnvio: 12_345 });
    expect(congelado).toHaveBeenCalledWith(ID, { clerkUserId: null, invitadoOrderId: ID });
  });

  it("un pedido con el envío gratis sigue gratis; uno a coordinar, a coordinar", async () => {
    congelado.mockResolvedValue({ costo: 0, conMetodo: true });
    expect(await pedir({ pedidoId: ID })).toMatchObject({ total: 1210, envio: { gratis: true, costo: 0 } });
    congelado.mockResolvedValue({ costo: 0, conMetodo: false });
    expect(await pedir({ pedidoId: ID })).toMatchObject({ total: 1210, envio: { aCoordinar: true } });
  });
});
