import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let filas: { slug: string; activa: boolean; predeterminada: boolean; orden?: number }[] = [];
// Alcance de la tienda (change `tiendas-separadas`): null = sin recorte (vista ausente, apagado).
let alcance: { activo: boolean; propias: string[] } | null = null;
let cuentaTienda: string | null = "principal";
const leerAlcance = vi.fn<(...a: unknown[]) => Promise<typeof alcance>>(async () => alcance);
vi.mock("@/lib/sucursales-repo", () => ({
  cuentaDeLaTienda: () => cuentaTienda,
  leerAlcanceTienda: (...a: unknown[]) => leerAlcance(...a),
}));
const lecturas = vi.fn();
// Evidencia de credenciales rechazadas en el pedido (filas cerradas de pago_intentos).
const rechazadas = vi.fn<(...a: unknown[]) => Promise<string[]>>(async () => []);
vi.mock("@/lib/pedidos", () => ({ cuentasRechazadasDelPedido: (...a: unknown[]) => rechazadas(...a) }));
vi.mock("@/lib/tenant", () => ({ shopTenantId: () => "tenant-ejemplo" }));
vi.mock("@/db", () => ({
  getDb: () => ({
    select: () => ({
      from: () => ({
        where: async () => {
          lecturas();
          return filas;
        },
      }),
    }),
  }),
}));

import {
  MEMO_CUENTAS_MS,
  cuentaParaCobrar,
  cuentaPrevistaDelPedido,
  datosCuentas,
  leerDatosCuentas,
  limpiarMemoCuentas,
  proveedorDeIntento,
} from "./cuentas-sucursales";

beforeEach(() => {
  limpiarMemoCuentas();
  alcance = null;
  cuentaTienda = "principal";
  leerAlcance.mockClear();
  filas = [
    { slug: "mdp", activa: true, predeterminada: false },
    { slug: "igz", activa: true, predeterminada: true },
  ];
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  lecturas.mockClear();
});

describe("leerDatosCuentas", () => {
  it("predeterminada y slugs (predeterminada primero, luego por slug)", async () => {
    filas.push({ slug: "alfa", activa: false, predeterminada: false });
    expect(await leerDatosCuentas()).toEqual({ predeterminada: "igz", slugs: ["igz", "alfa", "mdp"] });
  });

  it("sin predeterminada: null", async () => {
    filas = [{ slug: "mdp", activa: true, predeterminada: false }];
    expect((await leerDatosCuentas()).predeterminada).toBeNull();
  });

  it("loguea si dos slugs comparten el sufijo de variables", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    filas = [
      { slug: "mar-del-plata", activa: true, predeterminada: false },
      { slug: "MAR-DEL-PLATA", activa: true, predeterminada: false },
    ];
    await leerDatosCuentas();
    expect(error).toHaveBeenCalledTimes(1);
    expect(String(error.mock.calls[0][0])).toContain("_MAR_DEL_PLATA");
  });
});

describe("leerDatosCuentas recortado a la tienda (stock_solo_propio)", () => {
  it("tienda mdp encendida: la predeterminada pasa a mdp y los slugs no incluyen igz", async () => {
    cuentaTienda = "mdp";
    alcance = { activo: true, propias: ["mdp"] };
    expect(await leerDatosCuentas()).toEqual({ predeterminada: "mdp", slugs: ["mdp"] });
    expect(leerAlcance).toHaveBeenCalledWith("mdp", expect.anything());
  });

  it("tienda principal encendida con su predeterminada propia: la conserva, sin la ajena", async () => {
    alcance = { activo: true, propias: ["igz"] };
    expect(await leerDatosCuentas()).toEqual({ predeterminada: "igz", slugs: ["igz"] });
  });

  it("varias propias: la primera activa por orden, no la inactiva", async () => {
    cuentaTienda = "mdp";
    filas = [
      { slug: "igz", activa: true, predeterminada: true, orden: 1 },
      { slug: "mdp-centro", activa: false, predeterminada: false, orden: 2 },
      { slug: "mdp-puerto", activa: true, predeterminada: false, orden: 3 },
    ];
    alcance = { activo: true, propias: ["mdp-centro", "mdp-puerto"] };
    expect(await leerDatosCuentas()).toEqual({ predeterminada: "mdp-puerto", slugs: ["mdp-puerto", "mdp-centro"] });
  });

  it("alcance null (vista ausente), apagado o sin propias: igual que siempre", async () => {
    const esperado = { predeterminada: "igz", slugs: ["igz", "mdp"] };
    alcance = null;
    expect(await leerDatosCuentas()).toEqual(esperado);
    alcance = { activo: false, propias: [] };
    expect(await leerDatosCuentas()).toEqual(esperado);
    alcance = { activo: true, propias: [] };
    expect(await leerDatosCuentas()).toEqual(esperado);
  });

  it("sin cuenta de la tienda resoluble: no lee el alcance", async () => {
    cuentaTienda = null;
    expect((await leerDatosCuentas()).predeterminada).toBe("igz");
    expect(leerAlcance).not.toHaveBeenCalled();
  });

  it("el cobro de un pedido sin sucursal en la tienda mdp sale por mdp", async () => {
    cuentaTienda = "mdp";
    alcance = { activo: true, propias: ["mdp"] };
    expect(await cuentaPrevistaDelPedido({ sucursal: null, facturaSucursal: null })).toBe("mdp");
  });
});

describe("datosCuentas (memo de 60 s por instancia)", () => {
  it("lee una vez dentro de la ventana y vuelve a leer al vencer", async () => {
    const t0 = 1_000_000;
    await datosCuentas(t0);
    await datosCuentas(t0 + MEMO_CUENTAS_MS - 1);
    expect(lecturas).toHaveBeenCalledTimes(1);
    filas = [{ slug: "mdp", activa: true, predeterminada: true }];
    expect((await datosCuentas(t0 + MEMO_CUENTAS_MS)).predeterminada).toBe("mdp");
    expect(lecturas).toHaveBeenCalledTimes(2);
  });
});

describe("cuentaPrevistaDelPedido", () => {
  it("facturaSucursal ?? sucursal ?? predeterminada", async () => {
    expect(await cuentaPrevistaDelPedido({ sucursal: "igz", facturaSucursal: "mdp" })).toBe("mdp");
    expect(await cuentaPrevistaDelPedido({ sucursal: "mdp", facturaSucursal: null })).toBe("mdp");
    expect(lecturas).not.toHaveBeenCalled();
    expect(await cuentaPrevistaDelPedido({ sucursal: null, facturaSucursal: null })).toBe("igz");
    expect(await cuentaPrevistaDelPedido({})).toBe("igz");
  });

  it("sin sucursal ni predeterminada: null", async () => {
    filas = [];
    expect(await cuentaPrevistaDelPedido({ sucursal: null })).toBeNull();
  });
});

describe("cuentaParaCobrar (prevista primero; otra cuenta sólo si la prevista no se puede usar)", () => {
  beforeEach(() => {
    rechazadas.mockReset();
    rechazadas.mockResolvedValue([]);
    vi.stubEnv("MP_ACCESS_TOKEN_IGZ", "TEST-t-igz");
    vi.stubEnv("MP_PUBLIC_KEY_IGZ", "TEST-p-igz");
  });

  it("prevista configurada: esa", async () => {
    expect(await cuentaParaCobrar("mercadopago", { sucursal: "igz" })).toEqual({
      ok: true,
      cuenta: "igz",
      prevista: "igz",
      fallback: false,
    });
  });

  it("prevista sin configurar: cobra con otra configurada del mismo procesador (fallback)", async () => {
    expect(await cuentaParaCobrar("mercadopago", { sucursal: "mdp" })).toEqual({
      ok: true,
      cuenta: "igz",
      prevista: "mdp",
      fallback: true,
    });
  });

  it("ninguna configurada: sin_cuenta", async () => {
    vi.stubEnv("MP_ACCESS_TOKEN_IGZ", "");
    expect(await cuentaParaCobrar("mercadopago", { sucursal: "mdp" })).toEqual({ ok: false, motivo: "sin_cuenta" });
  });

  it("el procesador ya rechazó las credenciales de la prevista EN ESTE pedido: la otra", async () => {
    vi.stubEnv("MP_ACCESS_TOKEN_MDP", "TEST-t-mdp");
    vi.stubEnv("MP_PUBLIC_KEY_MDP", "TEST-p-mdp");
    rechazadas.mockResolvedValue(["mdp"]);
    expect(await cuentaParaCobrar("mercadopago", { id: "p1", sucursal: "mdp" })).toEqual({
      ok: true,
      cuenta: "igz",
      prevista: "mdp",
      fallback: true,
    });
    expect(rechazadas).toHaveBeenCalledWith("p1", "mercadopago");
  });

  it("otro pedido (sin evidencia) vuelve a la prevista", async () => {
    vi.stubEnv("MP_ACCESS_TOKEN_MDP", "TEST-t-mdp");
    vi.stubEnv("MP_PUBLIC_KEY_MDP", "TEST-p-mdp");
    expect(await cuentaParaCobrar("mercadopago", { id: "p2", sucursal: "mdp" })).toMatchObject({ cuenta: "mdp", fallback: false });
  });

  it("sin id no se lee evidencia", async () => {
    await cuentaParaCobrar("mercadopago", { sucursal: "igz" });
    expect(rechazadas).not.toHaveBeenCalled();
  });

  it("las dos rechazadas: sin_cuenta", async () => {
    vi.stubEnv("MP_ACCESS_TOKEN_MDP", "TEST-t-mdp");
    vi.stubEnv("MP_PUBLIC_KEY_MDP", "TEST-p-mdp");
    rechazadas.mockResolvedValue(["mdp", "igz"]);
    expect(await cuentaParaCobrar("mercadopago", { id: "p1", sucursal: "mdp" })).toEqual({ ok: false, motivo: "sin_cuenta" });
  });

  it("la declarada es la alternativa cuando la prevista no se puede usar: válida", async () => {
    expect(await cuentaParaCobrar("mercadopago", { sucursal: "mdp" }, "igz")).toMatchObject({ ok: true, cuenta: "igz" });
  });

  it("sin poder leer las sucursales: sólo la cuenta que el pedido define", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    lecturas.mockImplementationOnce(() => {
      throw new Error("sin base");
    });
    expect(await cuentaParaCobrar("mercadopago", { sucursal: "mdp" })).toEqual({ ok: false, motivo: "sin_cuenta" });
  });

  it("declarada distinta de la prevista: cuenta_no_valida", async () => {
    expect(await cuentaParaCobrar("mercadopago", { sucursal: "igz" }, "mdp")).toEqual({
      ok: false,
      motivo: "cuenta_no_valida",
    });
  });
});

describe("proveedorDeIntento", () => {
  it("la cuenta congelada en el intento manda sobre la del pedido", async () => {
    const p = await proveedorDeIntento({ proveedor: "payway", cuenta: "igz", sucursal: "mdp", facturaSucursal: null });
    expect(p?.cuenta).toBe("igz");
  });

  it("intento anterior a la 0035 (cuenta null): la derivada del pedido", async () => {
    const p = await proveedorDeIntento({ proveedor: "payway", sucursal: "igz", facturaSucursal: "mdp" });
    expect(p?.id).toBe("payway");
    expect(p?.cuenta).toBe("mdp");
    expect((await proveedorDeIntento({ proveedor: "mercadopago", sucursal: null }))?.cuenta).toBe("igz");
    expect(await proveedorDeIntento({ proveedor: "desconocido", sucursal: "igz" })).toBeNull();
  });
});
