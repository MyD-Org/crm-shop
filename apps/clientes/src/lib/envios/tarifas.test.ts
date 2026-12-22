import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tarifa } from "./tipos";

const datos = vi.fn();
const cotizar = vi.fn();
const sucursales = vi.fn();
const guardadas = new Map<string, unknown>();
vi.mock("./datos-producto", () => ({ datosEnvioDeProductos: (...a: unknown[]) => datos(...a) }));
vi.mock("./index", () => ({
  limitesProveedorEnvio: () => ({ pesoMaxG: 50_000, ladoMaxCm: 200, sumaLadosMaxCm: 300 }),
  proveedorEnvio: () => ({ configurado: () => true, cotizar, sucursales }),
}));
vi.mock("../rate-limit", () => ({
  leerDeRedis: async (k: string) => guardadas.get(k) ?? null,
  guardarEnRedis: async (k: string, v: unknown, ttlMs: number) => void (ttlMs >= 1000 && guardadas.set(k, v)),
}));

import { leerEleccionEnvio, pedirTarifas, transportistasDeOrigen } from "./tarifas";
import { transportistaDePrueba } from "@/test/envio-transportista";

const tarifa = (entrega: Tarifa["entrega"], precio: number, servicio = "CP"): Tarifa => ({ servicio, entrega, nombre: "X", precio, diasMin: 2, diasMax: 5 });
const base = {
  transportistas: [transportistaDePrueba()],
  sucursalOrigen: "mdp",
  cp: "S2000ABC",
  provinciaClave: "santafe",
  lineas: [{ id: "1", qty: 2 }],
  eleccion: { opcionId: null, sucursal: null },
};

beforeEach(() => {
  guardadas.clear();
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  datos.mockResolvedValue(new Map([["1", { pesoKg: 1, ladosCm: [10, 10, 10], estimado: false }]]));
  cotizar.mockResolvedValue([tarifa("domicilio", 100), tarifa("sucursal", 80), tarifa("domicilio", 300, "EP")]);
  sucursales.mockResolvedValue([{ codigo: "S1", nombre: "Uno", direccion: "Calle 1", ciudad: "Ciudad", cp: "2100" }]);
});

describe("pedirTarifas", () => {
  it("cotiza con el CP de origen y el bulto, y sólo ofrece los servicios habilitados", async () => {
    const [r] = await pedirTarifas(base);
    expect(cotizar).toHaveBeenCalledWith({ cpOrigen: "7600", cpDestino: "2000", bulto: expect.objectContaining({ pesoG: 2000 }) });
    expect(r.tarifas.map((t) => t.precio)).toEqual([100, 80]);
  });

  it("la segunda vez sale de la caché", async () => {
    await pedirTarifas(base);
    await pedirTarifas(base);
    expect(cotizar).toHaveBeenCalledTimes(1);
  });

  it("a sucursal: el precio es el del CP de la sucursal elegida", async () => {
    cotizar.mockResolvedValueOnce([tarifa("domicilio", 100), tarifa("sucursal", 80)]).mockResolvedValueOnce([tarifa("domicilio", 999), tarifa("sucursal", 90)]);
    const [r] = await pedirTarifas({ ...base, eleccion: { opcionId: "correo-argentino:CP:sucursal", sucursal: "S1" } });
    expect(cotizar.mock.calls[1][0].cpDestino).toBe("2100");
    expect(r.tarifas.map((t) => [t.entrega, t.precio])).toEqual([["domicilio", 100], ["sucursal", 90]]);
    expect(r.sucursal?.codigo).toBe("S1");
  });

  it("una sucursal que no está en la lista no se acepta", async () => {
    const [r] = await pedirTarifas({ ...base, eleccion: { opcionId: "correo-argentino:CP:sucursal", sucursal: "NO" } });
    expect(r.sucursal).toBeNull();
  });

  it("si falla la lista de sucursales, a domicilio se sigue ofreciendo", async () => {
    sucursales.mockRejectedValue(new Error("x"));
    const [r] = await pedirTarifas({ ...base, eleccion: { opcionId: "correo-argentino:CP:sucursal", sucursal: "S1" } });
    expect(r.sucursal).toBeNull();
    expect(r.tarifas.some((t) => t.entrega === "domicilio")).toBe(true);
  });

  it.each([
    ["falla el transportista", () => cotizar.mockRejectedValue(new Error("x")), {}],
    ["falla la base", () => datos.mockRejectedValue(new Error("x")), {}],
    ["un producto sin peso ni medidas", () => datos.mockResolvedValue(new Map()), {}],
    ["sin código postal", () => {}, { cp: "" }],
    ["despacha otra sucursal", () => {}, { sucursalOrigen: "igz" }],
    ["excede los límites", () => datos.mockResolvedValue(new Map([["1", { pesoKg: 30, ladosCm: [1, 1, 1], estimado: false }]])), {}],
  ])("sin opciones y sin error: %s", async (_n, preparar, extra) => {
    preparar();
    expect(await pedirTarifas({ ...base, ...extra })).toEqual([]);
  });

  it("un error no queda en la caché", async () => {
    cotizar.mockRejectedValueOnce(new Error("x"));
    expect(await pedirTarifas(base)).toEqual([]);
    expect(await pedirTarifas(base)).toHaveLength(1);
  });
});

it("sin origen conocido toma una cuenta por transportista", () => {
  const dos = [transportistaDePrueba(), transportistaDePrueba({ cuenta: "igz" })];
  expect(transportistasDeOrigen(dos, null).map((t) => t.cuenta)).toEqual(["mdp"]);
  expect(transportistasDeOrigen(dos, "igz").map((t) => t.cuenta)).toEqual(["igz"]);
});

it("leerEleccionEnvio descarta lo que no tiene forma de opción o de código", () => {
  expect(leerEleccionEnvio("zona:envio-en-el-dia", "S1")).toEqual({ opcionId: "zona:envio-en-el-dia", sucursal: "S1" });
  expect(leerEleccionEnvio("correo-argentino:CP:sucursal", "../x")).toEqual({ opcionId: "correo-argentino:CP:sucursal", sucursal: null });
  expect(leerEleccionEnvio({}, 4)).toEqual({ opcionId: null, sucursal: null });
});
