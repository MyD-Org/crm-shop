import { describe, expect, it, vi } from "vitest";
import { reglaLegada } from "./envio-gratis";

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
      gratisReglas: reglaLegada({ alcance: "provincias", provincias: ["misiones", "corrientes"], minimo: 100000 }),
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
    ).toEqual({ domicilioActivo: true, gratisReglas: reglaLegada({ alcance: "pais", provincias: [], minimo: null }) });
  });

  it("columnas incompletas con gratis activo: nunca 'todo' ni 'sin mínimo', sin reglas", () => {
    expect(configEnvioDeFila({ ...FILA, envioGratisAlcance: null }).gratisReglas).toEqual([]);
    expect(configEnvioDeFila({ ...FILA, envioGratisMinimoModo: null }).gratisReglas).toEqual([]);
    expect(configEnvioDeFila({ ...FILA, envioGratisMinimo: null }).gratisReglas).toEqual([]);
    expect(configEnvioDeFila({ ...FILA, envioGratisMinimo: "0.00" }).gratisReglas).toEqual([]);
  });

  it("domicilio inactivo se respeta", () => {
    expect(configEnvioDeFila({ ...FILA, envioDomicilioActivo: false }).domicilioActivo).toBe(false);
  });
});

describe("leerConfigEnvio", () => {
  // 1er select: la fila de reglas_venta (.limit); 2do: las reglas nuevas; 3ro: sus destinos. Las
  // reglas nuevas, por defecto, fallan como si la tabla no existiera (0120 sin aplicar).
  const dbCon = (
    resultado: () => Promise<unknown[]>,
    reglas: () => Promise<unknown[]> = async () => {
      throw new Error('relation "envio_gratis_reglas" does not exist');
    },
    destinos: () => Promise<unknown[]> = async () => [],
  ) => {
    let n = 0;
    return {
      select: () => {
        n += 1;
        const i = n;
        return {
          from: () => ({
            where: () => {
              if (i === 1) return { limit: resultado };
              return i === 2 ? reglas() : destinos();
            },
          }),
        };
      },
    };
  };

  it("lee la fila del tenant y la mapea", async () => {
    expect(await leerConfigEnvio(dbCon(async () => [FILA]) as never)).toEqual({
      domicilioActivo: true,
      gratisReglas: reglaLegada({ alcance: "provincias", provincias: ["misiones", "corrientes"], minimo: 100000 }),
    });
  });

  it("0 reglas nuevas con el envío gratis viejo encendido: rige la regla vieja", async () => {
    const cfg = await leerConfigEnvio(dbCon(async () => [FILA], async () => []) as never);
    expect(cfg.gratisReglas[0].id).toBe("legacy");
  });

  it("con reglas nuevas rigen ésas; las filas malas se descartan", async () => {
    const reglas = [
      { id: "r1", nombre: "Mar del Plata", activo: true, orden: 0, minimo: "82644.63" },
      { id: "r2", nombre: "Sin destinos válidos", activo: true, orden: 1, minimo: null },
      { id: "r3", nombre: "Mínimo roto", activo: true, orden: 2, minimo: "-1" },
    ];
    const destinos = [
      {
        reglaId: "r1",
        tipo: "localidad",
        provinciaClave: "buenosaires",
        georefId: "0642",
        etiqueta: "Mar del Plata — Buenos Aires",
        nombreNorm: "mardelplata",
        abreviaturas: ["mdp"],
        bboxSur: "-38.2",
        bboxOeste: "-57.8",
        bboxNorte: "-37.9",
        bboxEste: "-57.5",
      },
      { reglaId: "r2", tipo: "localidad", provinciaClave: "buenosaires", georefId: "no-numerico", etiqueta: "X", nombreNorm: "x", abreviaturas: [], bboxSur: null, bboxOeste: null, bboxNorte: null, bboxEste: null },
      { reglaId: "r3", tipo: "pais", provinciaClave: null, georefId: null, etiqueta: null, nombreNorm: null, abreviaturas: [], bboxSur: null, bboxOeste: null, bboxNorte: null, bboxEste: null },
    ];
    const cfg = await leerConfigEnvio(dbCon(async () => [FILA], async () => reglas, async () => destinos) as never);
    expect(cfg.domicilioActivo).toBe(true);
    expect(cfg.gratisReglas).toEqual([
      {
        id: "r1",
        nombre: "Mar del Plata",
        minimo: 82644.63,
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
    ]);
  });

  it("con el gratis viejo apagado y sin reglas nuevas: sin envío gratis", async () => {
    const cfg = await leerConfigEnvio(dbCon(async () => [{ ...FILA, envioGratisActivo: false }], async () => []) as never);
    expect(cfg.gratisReglas).toEqual([]);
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
