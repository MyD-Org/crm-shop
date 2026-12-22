import { beforeEach, describe, expect, it, vi } from "vitest";
import { transportistaDePrueba } from "@/test/envio-transportista";
import { setFlag } from "@/test/flags";

const leerTransportistas = vi.fn();
const sucursalesDe = vi.fn();
vi.mock("@/lib/envios/repo", () => ({ leerTransportistas: () => leerTransportistas() }));
vi.mock("@/lib/envios/tarifas", () => ({ sucursalesDe: (...a: unknown[]) => sucursalesDe(...a) }));
vi.mock("@/lib/rate-limit", () => ({ permitirAsync: async () => true }));

import { GET } from "./route";

const pedir = (q: string) => GET(new Request(`http://localhost/api/envios/sucursales?${q}`));

beforeEach(() => {
  setFlag("envio-por-zona", true);
  leerTransportistas.mockResolvedValue([transportistaDePrueba()]);
  sucursalesDe.mockReset().mockResolvedValue([{ codigo: "S1" }]);
});

describe("GET /api/envios/sucursales", () => {
  it("devuelve las del transportista activo", async () => {
    const r = await pedir("proveedor=correo-argentino&provincia=santafe");
    expect(await r.json()).toEqual({ sucursales: [{ codigo: "S1" }] });
    expect(sucursalesDe).toHaveBeenCalledWith("correo-argentino", "mdp", "santafe");
  });
  it("404 si no está activo o el flag está apagado; 400 con otra provincia; 502 si no contesta", async () => {
    expect((await pedir("proveedor=otro&provincia=santafe")).status).toBe(404);
    expect((await pedir("proveedor=correo-argentino&provincia=x")).status).toBe(400);
    sucursalesDe.mockRejectedValue(new Error("x"));
    expect((await pedir("proveedor=correo-argentino&provincia=santafe")).status).toBe(502);
    setFlag("envio-por-zona", false);
    expect((await pedir("proveedor=correo-argentino&provincia=santafe")).status).toBe(404);
  });
});
