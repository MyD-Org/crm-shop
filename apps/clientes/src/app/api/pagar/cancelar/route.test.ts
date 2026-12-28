import { beforeEach, describe, expect, it, vi } from "vitest";
import type { IntentoAbierto } from "@/lib/pedidos";

// La marca de estos tests trata de usted (pisa la de `test/setup-flags.ts`, Central, vos).
vi.mock("@/lib/marca", async () => {
  const base = await import("@/lib/marca-base");
  return { ...base, getMarca: vi.fn(async () => ({ ...base.MARCA_POR_DEFECTO, registro: "usted" as const })) };
});

const cancelarPedidoInvitadoPendiente = vi.fn();
const cancelarPedidoPendiente = vi.fn();
const intentoAbiertoDelPedido = vi.fn();
const resolverIntentoAbierto = vi.fn();
const permitirAsync = vi.fn();
const marcarStockCambiado = vi.fn();

vi.mock("@/lib/pedidos", () => ({
  cancelarPedidoInvitadoPendiente: (...a: unknown[]) => cancelarPedidoInvitadoPendiente(...a),
  cancelarPedidoPendiente: (...a: unknown[]) => cancelarPedidoPendiente(...a),
  intentoAbiertoDelPedido: (...a: unknown[]) => intentoAbiertoDelPedido(...a),
}));
vi.mock("@/lib/rate-limit", () => ({ permitirAsync: (...a: unknown[]) => permitirAsync(...a) }));
vi.mock("@/lib/cache-invalidar", () => ({ marcarStockCambiado: (...a: unknown[]) => marcarStockCambiado(...a) }));
vi.mock("@/lib/pagos/cuentas-sucursales", () => ({
  proveedorDeIntento: async (i: { proveedor: string }) => ({ id: i.proveedor, cuenta: "mdp" }),
}));
vi.mock("@/lib/pagos/intento-abierto", () => ({
  resolverIntentoAbierto: (...a: unknown[]) => resolverIntentoAbierto(...a),
}));

process.env.PEDIDO_LINK_SECRET = "x".repeat(40);
process.env.SHOP_TENANT_ID = "tenant-test";
import { tokenLinkPago } from "@/lib/pedido-link-pago";
import { acuñarTokenCompra, firmarToken } from "@/lib/pedido-token";
import { TEXTOS_PAGAR } from "@/lib/pagar-textos";
import { POST } from "./route";

const ID = "11111111-1111-4111-8111-111111111111";
const OTRO = "22222222-2222-4222-8222-222222222222";
const link = (id = ID) => tokenLinkPago({ orderId: id, creadoEn: Date.now(), reservaVenceEn: null, enLinea: true })!;

function pedir(cuerpo: unknown, headers: Record<string, string> = {}) {
  return POST(
    new Request("https://shop.example/api/pagar/cancelar", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "sec-fetch-site": "same-origin",
        "x-forwarded-for": "203.0.113.9",
        ...headers,
      },
      body: typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo),
    }),
  );
}

const abierto: IntentoAbierto = { id: "i1", proveedor: "nave", referencia: "r1", creadoEn: new Date() };

beforeEach(() => {
  for (const f of [
    cancelarPedidoInvitadoPendiente,
    cancelarPedidoPendiente,
    intentoAbiertoDelPedido,
    resolverIntentoAbierto,
    marcarStockCambiado,
  ]) {
    f.mockReset();
  }
  intentoAbiertoDelPedido.mockResolvedValue(null);
  cancelarPedidoInvitadoPendiente.mockResolvedValue("cancelado");
  permitirAsync.mockReset().mockResolvedValue(true);
});

describe("POST /api/pagar/cancelar (invitado, desde el link del mail)", () => {
  it("token válido de un pedido pendiente: cancela ESE pedido como invitado y libera el stock", async () => {
    const r = await pedir({ token: link() });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true });
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(cancelarPedidoInvitadoPendiente).toHaveBeenCalledWith(ID);
    // Nunca la cancelación de cuenta: la llave es la del invitado.
    expect(cancelarPedidoPendiente).not.toHaveBeenCalled();
    expect(intentoAbiertoDelPedido).toHaveBeenCalledWith(ID, { clerkUserId: null, invitadoOrderId: ID });
    expect(marcarStockCambiado).toHaveBeenCalledTimes(1);
  });

  it("token inválido, vencido, alterado, de compra o ausente: el MISMO 404 y ni se consulta la base", async () => {
    const vencido = firmarToken({ proposito: "pago", orderId: ID, venceEn: Date.now() - 1 });
    const casos: unknown[] = [
      { token: vencido },
      { token: link().replace(ID, OTRO) },
      { token: acuñarTokenCompra(ID).token },
      { token: "basura" },
      { token: 123 },
      {},
      "no es json",
    ];
    const salidas = new Set<string>();
    for (const c of casos) {
      const r = await pedir(c);
      expect(r.status).toBe(404);
      salidas.add(JSON.stringify(await r.json()));
    }
    expect([...salidas]).toEqual([JSON.stringify({ error: TEXTOS_PAGAR.noDisponible })]);
    expect(intentoAbiertoDelPedido).not.toHaveBeenCalled();
    expect(cancelarPedidoInvitadoPendiente).not.toHaveBeenCalled();
  });

  it("pedido con cuenta, inexistente o que ya no se puede cancelar: el mismo 404 que un token inválido", async () => {
    cancelarPedidoInvitadoPendiente.mockResolvedValue(null);
    const r = await pedir({ token: link() });
    expect(r.status).toBe(404);
    expect(await r.json()).toEqual({ error: TEXTOS_PAGAR.noDisponible });
    expect(marcarStockCambiado).not.toHaveBeenCalled();
  });

  it("pedido que resultó pagado (el cobro abierto se aprobó): 409 'pagado' y no se cancela", async () => {
    intentoAbiertoDelPedido.mockResolvedValue(abierto);
    resolverIntentoAbierto.mockResolvedValue("pagado");
    const r = await pedir({ token: link() });
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ motivo: "pagado" });
    expect(cancelarPedidoInvitadoPendiente).not.toHaveBeenCalled();
  });

  it("pago en curso que no se pudo cerrar: 409 y no se cancela", async () => {
    intentoAbiertoDelPedido.mockResolvedValue(abierto);
    resolverIntentoAbierto.mockResolvedValue("en_curso");
    const r = await pedir({ token: link() });
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ motivo: "pago_en_curso" });
    expect(cancelarPedidoInvitadoPendiente).not.toHaveBeenCalled();
  });

  it("pago abierto que se cerró en el procesador: cancela", async () => {
    intentoAbiertoDelPedido.mockResolvedValue(abierto);
    resolverIntentoAbierto.mockResolvedValue("libre");
    expect((await pedir({ token: link() })).status).toBe(200);
    expect(cancelarPedidoInvitadoPendiente).toHaveBeenCalledWith(ID);
  });

  it("desde otro sitio o sin JSON: 403 sin tocar nada", async () => {
    expect((await pedir({ token: link() }, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await pedir({ token: link() }, { "content-type": "text/plain" })).status).toBe(403);
    expect(cancelarPedidoInvitadoPendiente).not.toHaveBeenCalled();
  });

  it("límite por IP (nunca por token): 429 sin verificar el token", async () => {
    permitirAsync.mockResolvedValue(false);
    const r = await pedir({ token: link() });
    expect(r.status).toBe(429);
    expect(permitirAsync).toHaveBeenCalledWith("pagar-cancelar:ip:203.0.113.9", 10, 60_000);
    expect(cancelarPedidoInvitadoPendiente).not.toHaveBeenCalled();
  });
});
