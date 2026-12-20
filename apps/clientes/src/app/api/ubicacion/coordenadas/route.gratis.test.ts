import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COOKIE_UBICACION } from "@/lib/ubicacion";
import { estadoFlags } from "@/test/flags";
import type { ConfigEnvio } from "@/lib/envio";

/**
 * «Usar mi ubicación» con reglas de envío gratis por localidad (change `envio-gratis-por-zona`): SIN el flag
 * `envio-por-zona`, si el punto cae en el rectángulo de una localidad con regla, la cookie lleva esa localidad
 * (no el municipio de Georef). Sin reverse geocoding ni métodos.
 */
vi.mock("@/lib/marca", () => ({ getMarca: async () => ({}) }));
vi.mock("@/lib/marca-base", () => ({ idTecnico: () => "shop" }));
let config: ConfigEnvio = { domicilioActivo: true, gratisReglas: [] };
const leerConfigEnvio = vi.fn<(...a: unknown[]) => Promise<ConfigEnvio>>(async () => config);
vi.mock("@/lib/sucursales-repo", () => ({ leerConfigEnvio: (...a: unknown[]) => leerConfigEnvio(...a) }));
vi.mock("@/lib/rate-limit", () => ({ permitirAsync: async () => true }));

import { POST } from "./route";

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
          bbox: { sur: -38.2, oeste: -57.8, norte: -37.9, este: -57.5 },
        },
      ],
    },
  ],
};

const fetchMock = vi.fn();
let ip = 0;
const llamar = (lat: number, lon: number) =>
  POST(
    new Request("https://tienda.example/api/ubicacion/coordenadas", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": `10.2.0.${ip}` },
      body: JSON.stringify({ lat, lon }),
    }),
  );
const cookie = (res: Response) => {
  const m = (res.headers.get("set-cookie") ?? "").match(new RegExp(`${COOKIE_UBICACION}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : "";
};

beforeEach(() => {
  ip += 1;
  config = { domicilioActivo: true, gratisReglas: [] };
  leerConfigEnvio.mockClear();
  fetchMock.mockReset();
  fetchMock.mockImplementation(
    async () =>
      new Response(
        JSON.stringify({
          ubicacion: { provincia: { nombre: "Buenos Aires" }, departamento: { nombre: "General Pueyrredón" }, municipio: { nombre: "General Pueyrredón" } },
        }),
        { status: 200 },
      ),
  );
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
  estadoFlags()["envio-por-zona"] = false;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("POST /api/ubicacion/coordenadas con reglas de envío gratis por localidad", () => {
  it("sin el flag: el punto en Mar del Plata guarda «Mar del Plata», sin pedir métodos ni reverse", async () => {
    config = MDP;
    const res = await llamar(-38.0, -57.55);
    expect(res.status).toBe(200);
    expect(cookie(res)).toContain("Mar del Plata");
    expect(cookie(res)).not.toContain("-38");
    expect(leerConfigEnvio).toHaveBeenCalledWith(undefined, { conMetodos: false });
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes("/reverse"))).toBe(false);
  });

  it("fuera del rectángulo o sin reglas por localidad: el municipio de Georef", async () => {
    config = MDP;
    expect(cookie(await llamar(-34.6, -58.4))).toContain("General Pueyrredón");
    config = { domicilioActivo: true, gratisReglas: [] };
    expect(cookie(await llamar(-38.0, -57.55))).toContain("General Pueyrredón");
  });
});
