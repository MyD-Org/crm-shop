import { describe, expect, it, vi } from "vitest";

vi.mock("./tenant", () => ({ shopTenantId: () => "tenant-ejemplo" }));
vi.mock("@/db", () => ({ getDb: () => ({}) }));

import {
  configEnvioDeFila,
  leerAlcanceTienda,
  leerConfigEnvio,
  leerSucursalesYZonas,
  type FilaEnvio,
} from "./sucursales-repo";
import { CONFIG_ENVIO_DEFAULT } from "./envio";
import { getTableColumns } from "drizzle-orm";
import { crmSucursales, crmSucursalesCuenta, crmTiendas, crmZonas } from "@/db/crm";

/**
 * DB falsa: cada `from(tabla)` devuelve las filas de esa tabla (`limit` y `where` no filtran: el
 * filtro por tenant y cuenta lo verifica la integración). `falla` = tablas cuya lectura tira.
 */
function dbFalsa(filas: Map<unknown, unknown[]>, falla: Set<unknown> = new Set()) {
  const leidas: unknown[] = [];
  const consulta = (tabla: unknown) => {
    leidas.push(tabla);
    const resultado = falla.has(tabla) ? Promise.reject(new Error("permission denied")) : Promise.resolve(filas.get(tabla) ?? []);
    resultado.catch(() => {});
    return Object.assign(resultado, { limit: () => resultado });
  };
  const db = { select: () => ({ from: (tabla: unknown) => ({ where: () => consulta(tabla) }) }) };
  return { db, leidas };
}

const SUCURSALES = [
  { slug: "igz", orden: 1, activa: true, predeterminada: true, aceptaRetiro: true, aceptaEnvio: true, envioCiudades: [], schedule: {}, scheduleExceptions: [] },
  { slug: "mdp", orden: 2, activa: true, predeterminada: false, aceptaRetiro: true, aceptaEnvio: true, envioCiudades: [], schedule: {}, scheduleExceptions: [] },
];
const ZONAS = [
  { id: "z-mis", provinciaClave: "misiones", sucursal: "igz", facturaSucursal: "igz" },
  { id: "z-ba", provinciaClave: "buenosaires", sucursal: "mdp", facturaSucursal: "igz" },
];

function filasCon(tiendas: unknown[], propias: unknown[] = [{ slug: "mdp" }]) {
  return new Map<unknown, unknown[]>([
    [crmSucursales, SUCURSALES],
    [crmZonas, ZONAS],
    [crmTiendas, tiendas],
    [crmSucursalesCuenta, propias],
  ]);
}

describe("leerAlcanceTienda", () => {
  it("interruptor encendido: activo con las sucursales de la cuenta", async () => {
    const { db } = dbFalsa(filasCon([{ activo: true }]));
    expect(await leerAlcanceTienda("mdp", db as never)).toEqual({ activo: true, propias: ["mdp"] });
  });

  it("apagado: inactivo, sin leer las sucursales de la cuenta", async () => {
    const { db, leidas } = dbFalsa(filasCon([{ activo: false }]));
    expect(await leerAlcanceTienda("mdp", db as never)).toEqual({ activo: false, propias: [] });
    expect(leidas).not.toContain(crmSucursalesCuenta);
  });

  it("sin fila para la cuenta: inactivo", async () => {
    const { db } = dbFalsa(filasCon([]));
    expect(await leerAlcanceTienda("mdp", db as never)).toEqual({ activo: false, propias: [] });
  });

  it("vista ausente o sin permiso: null y log, sin tirar", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { db } = dbFalsa(filasCon([]), new Set([crmTiendas]));
    expect(await leerAlcanceTienda("mdp", db as never)).toBeNull();
    expect(String(error.mock.calls[0][0])).toContain("alcance de tienda");
    error.mockRestore();
  });

  it("encendido sin sucursales propias: lo avisa en el log", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { db } = dbFalsa(filasCon([{ activo: true }], []));
    expect(await leerAlcanceTienda("mdp", db as never)).toEqual({ activo: true, propias: [] });
    expect(String(error.mock.calls[0][0])).toContain("sin sucursales propias");
    error.mockRestore();
  });

  it("dentro de una transacción lee en un savepoint (un error no aborta el pedido)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { db: interna } = dbFalsa(filasCon([]), new Set([crmTiendas]));
    const savepoints: number[] = [];
    const tx = {
      ...interna,
      rollback: () => {},
      transaction: async <T,>(fn: (sp: unknown) => Promise<T>) => {
        savepoints.push(1);
        return fn(interna);
      },
    };
    expect(await leerAlcanceTienda("mdp", tx as never)).toBeNull();
    expect(savepoints).toHaveLength(1);
    vi.mocked(console.error).mockRestore();
  });
});

describe("leerSucursalesYZonas con el alcance de la tienda", () => {
  it("encendido en mdp: igz inactiva, mdp predeterminada, zona de igz fuera y factura ajena a null", async () => {
    const { db } = dbFalsa(filasCon([{ activo: true }]));
    const r = await leerSucursalesYZonas(db as never, { cuenta: "mdp" });
    expect(r.sucursales.map((s) => [s.slug, s.activa, s.predeterminada])).toEqual([
      ["igz", false, false],
      ["mdp", true, true],
    ]);
    expect(r.zonas).toEqual([{ id: "z-ba", provinciaClave: "buenosaires", sucursal: "mdp", facturaSucursal: null }]);
  });

  it("deploy inerte: apagado, sin fila o sin la vista devuelve exactamente lo de antes", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { db: sinRecorte } = dbFalsa(filasCon([]));
    const antes = await leerSucursalesYZonas(sinRecorte as never, { cuenta: null });
    for (const db of [
      dbFalsa(filasCon([{ activo: false }])).db,
      dbFalsa(filasCon([])).db,
      dbFalsa(filasCon([{ activo: true }]), new Set([crmTiendas])).db,
      dbFalsa(filasCon([{ activo: true }], [])).db,
    ]) {
      expect(await leerSucursalesYZonas(db as never, { cuenta: "mdp" })).toEqual(antes);
    }
    vi.mocked(console.error).mockRestore();
  });

  it("sin cuenta explícita usa la del despliegue (principal fuera de Vercel)", async () => {
    vi.stubEnv("SHOP_CUENTA_ALEGRA", "");
    vi.stubEnv("VERCEL_ENV", "");
    const { db } = dbFalsa(filasCon([{ activo: true }], [{ slug: "igz" }]));
    const r = await leerSucursalesYZonas(db as never);
    expect(r.sucursales.map((s) => [s.slug, s.activa])).toEqual([
      ["igz", true],
      ["mdp", false],
    ]);
    vi.unstubAllEnvs();
  });
});

/** La lectura filtra por tenant y sólo pide columnas concedidas por el GRANT del CRM. */
describe("leerSucursalesYZonas", () => {
  it("consulta sucursales y zonas con where de tenant", async () => {
    const wheres: unknown[] = [];
    const db = {
      select: (cols: Record<string, unknown>) => ({
        from: () => ({
          where: async (w: unknown) => {
            wheres.push(w);
            return "slug" in cols
              ? [
                  { slug: "s", schedule: { monday: [{ open: "09:00", close: "18:00" }] }, scheduleExceptions: "basura" },
                  { slug: "t", schedule: {}, scheduleExceptions: [] },
                ]
              : [{ id: "z" }];
          },
        }),
      }),
    };
    const r = await leerSucursalesYZonas(db as never, { cuenta: null });
    expect(wheres).toHaveLength(2);
    expect(r.zonas).toEqual([{ id: "z" }]);
    // El horario sale normalizado: siete días, y lo inválido de la base se descarta.
    expect(r.sucursales[0].slug).toBe("s");
    expect(r.sucursales[0].schedule?.monday).toEqual([{ open: "09:00", close: "18:00" }]);
    expect(r.sucursales[0].schedule?.sunday).toEqual([]);
    expect(r.sucursales[0].excepciones).toEqual([]);
    expect(r.sucursales[1].schedule?.monday).toEqual([]);
  });

  it("no pide columnas fuera del contrato", () => {
    expect(Object.keys(getTableColumns(crmSucursales))).not.toContain(
      "cuentaAlegraId",
    );
  });
});

const FILA: FilaEnvio = {
  envioDomicilioActivo: true,
  envioGratisActivo: true,
  envioGratisAlcance: "provincias",
  envioGratisProvincias: ["misiones", "corrientes"],
  envioGratisMinimoModo: "desde",
  envioGratisMinimo: "100000.00",
};

describe("configEnvioDeFila (fila del CRM -> ConfigEnvio)", () => {
  it("gratis activo y completo: alcance, provincias y mínimo como número", () => {
    expect(configEnvioDeFila(FILA)).toEqual({
      domicilioActivo: true,
      gratis: { alcance: "provincias", provincias: ["misiones", "corrientes"], minimo: 100000 },
    });
  });

  it("gratis apagado (lo que deja la migración): gratis null, domicilio activo", () => {
    expect(
      configEnvioDeFila({ ...FILA, envioGratisActivo: false, envioGratisAlcance: null, envioGratisMinimoModo: null, envioGratisMinimo: null }),
    ).toEqual(CONFIG_ENVIO_DEFAULT);
  });

  it("sin_minimo: mínimo null; todo el país ignora la lista de provincias", () => {
    expect(
      configEnvioDeFila({ ...FILA, envioGratisAlcance: "pais", envioGratisMinimoModo: "sin_minimo", envioGratisMinimo: null }),
    ).toEqual({ domicilioActivo: true, gratis: { alcance: "pais", provincias: [], minimo: null } });
  });

  it("columnas incompletas con gratis activo: nunca 'todo' ni 'sin mínimo', gratis null", () => {
    expect(configEnvioDeFila({ ...FILA, envioGratisAlcance: null }).gratis).toBeNull();
    expect(configEnvioDeFila({ ...FILA, envioGratisMinimoModo: null }).gratis).toBeNull();
    expect(configEnvioDeFila({ ...FILA, envioGratisMinimo: null }).gratis).toBeNull();
    expect(configEnvioDeFila({ ...FILA, envioGratisMinimo: "0.00" }).gratis).toBeNull();
  });

  it("domicilio inactivo se respeta", () => {
    expect(configEnvioDeFila({ ...FILA, envioDomicilioActivo: false }).domicilioActivo).toBe(false);
  });
});

describe("leerConfigEnvio", () => {
  const dbCon = (resultado: () => Promise<unknown[]>) => ({
    select: () => ({ from: () => ({ where: () => ({ limit: resultado }) }) }),
  });

  it("lee la fila del tenant y la mapea", async () => {
    expect(await leerConfigEnvio(dbCon(async () => [FILA]) as never)).toMatchObject({ gratis: { alcance: "provincias" } });
  });

  it("sin fila: el default", async () => {
    expect(await leerConfigEnvio(dbCon(async () => []) as never)).toEqual(CONFIG_ENVIO_DEFAULT);
  });

  it("si la lectura falla (columnas sin migrar, base caída): el default, sin tirar", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const rota = dbCon(async () => {
      throw new Error('column "envio_domicilio_activo" does not exist');
    });
    expect(await leerConfigEnvio(rota as never)).toEqual(CONFIG_ENVIO_DEFAULT);
  });
});
