import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const despacharEnvio = vi.fn();
const anotarTracking = vi.fn();
const avisarSeguimiento = vi.fn();
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (f: () => unknown) => f() }));
vi.mock("@/lib/envios/despacho", async (orig) => ({
  ...(await orig<typeof import("@/lib/envios/despacho")>()),
  despacharEnvio: (...a: unknown[]) => despacharEnvio(...a),
  anotarTracking: (...a: unknown[]) => anotarTracking(...a),
}));
vi.mock("@/lib/pedido-avisos", () => ({ avisarSeguimiento: (...a: unknown[]) => avisarSeguimiento(...a) }));

import { POST } from "./route";
import { PATCH } from "./[pedidoId]/route";
import { GET } from "./proveedores/route";

const ID = "00000000-0000-4000-8000-0000000000f1";
const SECRETO = "placeholder-para-tests-de-envios";
const req = (cuerpo: unknown, secreto = SECRETO) =>
  new Request("http://localhost/api/internal/envios", { method: "POST", headers: { Authorization: `Bearer ${secreto}` }, body: JSON.stringify(cuerpo) });
const patch = (tracking: unknown, id = ID) => PATCH(req({ tracking }), { params: Promise.resolve({ pedidoId: id }) });

beforeEach(() => {
  vi.stubEnv("SHOP_CRM_SECRET", SECRETO);
  despacharEnvio.mockReset().mockResolvedValue({ ok: true, estado: "cargado", referencia: "PED-1", error: null });
  anotarTracking.mockReset().mockResolvedValue({ ok: true, avisar: true });
  avisarSeguimiento.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe("/api/internal/envios", () => {
  it("sin el secreto: 401 en los tres", async () => {
    expect((await POST(req({}, "otro"))).status).toBe(401);
    expect((await PATCH(req({}, "otro"), { params: Promise.resolve({ pedidoId: ID }) })).status).toBe(401);
    expect((await GET(new Request("http://localhost"))).status).toBe(401);
    expect(despacharEnvio).not.toHaveBeenCalled();
  });

  it("POST: resultado, y el motivo con su código si no se llegó a llamar", async () => {
    const r = await POST(req({ pedidoId: ID, accion: "cargar", operador: "Op" }));
    expect(await r.json()).toEqual({ estado: "cargado", referencia: "PED-1", error: null });
    despacharEnvio.mockResolvedValue({ ok: false, status: 400, motivo: "dato_invalido", error: "x", campo: "altura" });
    const mal = await POST(req({ pedidoId: ID, accion: "cargar" }));
    expect(mal.status).toBe(400);
    expect(await mal.json()).toMatchObject({ campo: "altura" });
    expect((await POST(req({ pedidoId: ID, accion: "borrar" }))).status).toBe(400);
  });

  it("PATCH: sanea el número y avisa sólo la primera vez", async () => {
    expect((await patch(" ab 123-456 ")).status).toBe(200);
    expect(anotarTracking).toHaveBeenCalledWith(ID, "AB123456");
    expect(avisarSeguimiento).toHaveBeenCalledTimes(1);
    anotarTracking.mockResolvedValue({ ok: true, avisar: false });
    await patch("AB123456");
    expect(avisarSeguimiento).toHaveBeenCalledTimes(1);
    expect((await patch("<x>")).status).toBe(400);
    anotarTracking.mockResolvedValue({ ok: false, avisar: false });
    expect((await patch("AB123456")).status).toBe(409);
  });
});
