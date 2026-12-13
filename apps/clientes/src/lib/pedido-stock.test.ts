import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import type { DatosSucursales } from "./sucursales-repo";
import type { DisponibilidadBruta } from "./stock-sucursal";

/**
 * Revalidación del stock de un pedido ya creado (change `pedidos-abandonados`): sólo si el pedido no
 * está reservando; con lock por ítem; por sucursal (origen `a_traer_de` o la del pedido) o global.
 */
const { disponibles, bruta, sucursales, validarUnidades, canjeVigente } = vi.hoisted(() => ({
  disponibles: vi.fn<(tx: unknown, ids: string[]) => Promise<Map<string, number | null>>>(),
  bruta: vi.fn<(ids: string[], activas: string[], heredado: string, tx: unknown) => Promise<unknown>>(),
  sucursales: vi.fn<(tx: unknown) => Promise<unknown>>(),
  validarUnidades: vi.fn<(tx: unknown, lineas: unknown[], excluir?: string) => Promise<void>>(async () => {}),
  canjeVigente: vi.fn<(tx: unknown, id: string) => Promise<boolean>>(async () => true),
}));
vi.mock("./tenant", () => ({ shopTenantId: () => "tenant-ejemplo" }));
vi.mock("./stock-disponible", () => ({ disponiblesEnTx: (tx: unknown, ids: string[]) => disponibles(tx, ids) }));
vi.mock("./stock-sucursal", () => ({
  leerDisponibilidadBruta: (ids: string[], activas: string[], heredado: string, tx: unknown) => bruta(ids, activas, heredado, tx),
}));
vi.mock("./sucursales-repo", () => ({ leerSucursalesYZonas: (tx: unknown) => sucursales(tx) }));
vi.mock("./campanias/unidades", async (orig) => ({
  ...(await orig<typeof import("./campanias/unidades")>()),
  validarUnidadesEnTx: (tx: unknown, lineas: unknown[], excluir?: string) => validarUnidades(tx, lineas, excluir),
}));
vi.mock("./cupones/repo", () => ({ canjeSigueVigenteEnTx: (tx: unknown, id: string) => canjeVigente(tx, id) }));

import { bloquearItems, faltantesDelPedidoEnTx, revalidarCobroEnTx } from "./pedido-stock";
import { UnidadesCampaniaError } from "./campanias/unidades";

/** Respuestas de los `select` en orden: pedido (reserva, sucursal), líneas, ... */
let respuestas: unknown[][] = [];
const ejecutados: SQL[] = [];
const consulta = () => {
  const r = respuestas.shift() ?? [];
  return Object.assign(Promise.resolve(r), { limit: async () => r });
};
const tx = {
  select: () => ({ from: () => ({ where: consulta }) }),
  execute: vi.fn(async (q: SQL) => {
    ejecutados.push(q);
    return [];
  }),
};
const Tx = tx as never;

const linea = (id: string, qty: number, extra: Record<string, unknown> = {}) => ({
  id,
  qty: qty.toFixed(3),
  aTraerDe: null,
  ventaSinStock: null,
  campaniaReglaId: null,
  ...extra,
});
const sucursal = (slug: string, orden: number) => ({ slug, orden, activa: true });

const dialecto = new PgDialect();
const parametros = (q: SQL) => dialecto.sqlToQuery(q).params;

beforeEach(() => {
  respuestas = [];
  ejecutados.length = 0;
  tx.execute.mockClear();
  for (const f of [disponibles, bruta, sucursales, validarUnidades, canjeVigente]) f.mockReset();
  validarUnidades.mockResolvedValue(undefined);
  canjeVigente.mockResolvedValue(true);
});

describe("faltantesDelPedidoEnTx", () => {
  it("si el pedido está reservando devuelve [] sin tomar locks ni leer stock", async () => {
    respuestas = [[{ reserva: true, sucursal: null }]];
    expect(await faltantesDelPedidoEnTx(Tx, "p1")).toEqual([]);
    expect(tx.execute).not.toHaveBeenCalled();
    expect(disponibles).not.toHaveBeenCalled();
  });

  it("pedido inexistente (u otro tenant): []", async () => {
    respuestas = [[]];
    expect(await faltantesDelPedidoEnTx(Tx, "p1")).toEqual([]);
    expect(tx.execute).not.toHaveBeenCalled();
  });

  it("sin sucursal: compara contra el disponible global sumando las líneas del mismo producto", async () => {
    respuestas = [[{ reserva: false, sucursal: null }], [linea("b", 2), linea("a", 1), linea("a", 1)]];
    disponibles.mockResolvedValue(new Map([["a", 1], ["b", 5]]));
    expect(await faltantesDelPedidoEnTx(Tx, "p1")).toEqual(["a"]);
    expect(disponibles.mock.calls[0][1]).toEqual(["a", "b"]);
  });

  it("sin sucursal: alcanza → []; no inventariable (null) nunca falta; fuera del espejo sí", async () => {
    respuestas = [[{ reserva: false, sucursal: null }], [linea("a", 3), linea("n", 100), linea("x", 1)]];
    disponibles.mockResolvedValue(new Map<string, number | null>([["a", 3], ["n", null]]));
    expect(await faltantesDelPedidoEnTx(Tx, "p1")).toEqual(["x"]);
  });

  it("ignora las líneas «a pedido» (venta sin stock): ni se validan ni se bloquean", async () => {
    respuestas = [
      [{ reserva: false, sucursal: null }],
      [linea("a", 1), linea("p", 9, { ventaSinStock: { id: "mod", flujo: "en_linea" } })],
    ];
    disponibles.mockResolvedValue(new Map([["a", 1]]));
    expect(await faltantesDelPedidoEnTx(Tx, "p1")).toEqual([]);
    expect(disponibles.mock.calls[0][1]).toEqual(["a"]);
    expect(parametros(ejecutados[0])).not.toContain("p");
  });

  it("toma los locks por ítem ANTES de releer el disponible", async () => {
    respuestas = [[{ reserva: false, sucursal: null }], [linea("a", 1)]];
    const orden: string[] = [];
    tx.execute.mockImplementationOnce(async (q: SQL) => {
      ejecutados.push(q);
      orden.push("lock");
      return [];
    });
    disponibles.mockImplementation(async () => {
      orden.push("disponible");
      return new Map([["a", 1]]);
    });
    await faltantesDelPedidoEnTx(Tx, "p1");
    expect(orden).toEqual(["lock", "disponible"]);
  });

  it("con sucursal: valida por sucursal con el origen de cada línea (a_traer_de o la del pedido)", async () => {
    respuestas = [
      [{ reserva: false, sucursal: "igz" }],
      [linea("x", 2, { aTraerDe: "mdp" }), linea("y", 2)],
    ];
    const datos = { sucursales: [sucursal("mdp", 2), sucursal("igz", 1)], zonas: [] } as unknown as DatosSucursales;
    sucursales.mockResolvedValue(datos);
    const leida: DisponibilidadBruta = {
      // x: hay 10 en igz pero sólo 1 en mdp (de donde se trae); y: 2 en igz con 1 reservado.
      stockPorSucursal: { x: { igz: 10, mdp: 1 }, y: { igz: 2, mdp: 50 } },
      reservadoPorSucursal: { y: { igz: 1 } },
      ocultoEn: {},
      ventaSinStock: {},
    };
    bruta.mockResolvedValue(leida);
    expect(await faltantesDelPedidoEnTx(Tx, "p1")).toEqual(["x", "y"]);
    // Sucursales activas ordenadas; la primera hereda el stock sin fila por sucursal.
    expect(bruta.mock.calls[0].slice(0, 3)).toEqual([["x", "y"], ["igz", "mdp"], "igz"]);
    expect(disponibles).not.toHaveBeenCalled();
  });

  it("con sucursal: alcanza en el origen → []; un id fuera del espejo falta", async () => {
    respuestas = [[{ reserva: false, sucursal: "igz" }], [linea("x", 2), linea("z", 1)]];
    sucursales.mockResolvedValue({ sucursales: [sucursal("igz", 1)], zonas: [] });
    bruta.mockResolvedValue({ stockPorSucursal: { x: { igz: 2 } }, reservadoPorSucursal: {}, ocultoEn: {}, ventaSinStock: {} });
    expect(await faltantesDelPedidoEnTx(Tx, "p1")).toEqual(["z"]);
  });

  it("con sucursal pero sin sucursales activas: cae al disponible global", async () => {
    respuestas = [[{ reserva: false, sucursal: "igz" }], [linea("a", 1)]];
    sucursales.mockResolvedValue({ sucursales: [], zonas: [] });
    disponibles.mockResolvedValue(new Map([["a", 0]]));
    expect(await faltantesDelPedidoEnTx(Tx, "p1")).toEqual(["a"]);
    expect(bruta).not.toHaveBeenCalled();
  });
});

describe("bloquearItems", () => {
  it("un solo statement con los ids ordenados y la clave por tenant", async () => {
    await bloquearItems(Tx, ["c", "a", "b"]);
    expect(tx.execute).toHaveBeenCalledTimes(1);
    const { sql: texto, params } = dialecto.sqlToQuery(ejecutados[0]);
    expect(texto).toContain("pg_advisory_xact_lock");
    expect(texto).toContain("order by k");
    expect(params).toEqual(["tenant-ejemplo", "a", "b", "c"]);
  });

  it("sin ids no ejecuta nada", async () => {
    await bloquearItems(Tx, []);
    expect(tx.execute).not.toHaveBeenCalled();
  });
});

describe("revalidarCobroEnTx", () => {
  it("pedido que reserva: null sin revalidar nada", async () => {
    respuestas = [[{ reserva: true, sucursal: null }]];
    expect(await revalidarCobroEnTx(Tx, "p1")).toBeNull();
    expect(validarUnidades).not.toHaveBeenCalled();
    expect(canjeVigente).not.toHaveBeenCalled();
  });

  it("sin stock: { sinStock } y no sigue con campaña ni cupón", async () => {
    respuestas = [[{ reserva: false, sucursal: null }], [linea("a", 2)]];
    disponibles.mockResolvedValue(new Map([["a", 1]]));
    expect(await revalidarCobroEnTx(Tx, "p1")).toEqual({ sinStock: ["a"] });
    expect(validarUnidades).not.toHaveBeenCalled();
    expect(canjeVigente).not.toHaveBeenCalled();
  });

  it("unidades de campaña agotadas: { sinStock, motivo: unidades_campania } sin contar al propio pedido", async () => {
    respuestas = [
      [{ reserva: false, sucursal: null }],
      [linea("a", 1)],
      [{ id: "a", qty: "1.000", campaniaReglaId: "regla-1" }],
    ];
    disponibles.mockResolvedValue(new Map([["a", 5]]));
    validarUnidades.mockRejectedValue(new UnidadesCampaniaError("regla-1", 0, ["a"]));
    expect(await revalidarCobroEnTx(Tx, "p1")).toEqual({ sinStock: ["a"], motivo: "unidades_campania" });
    expect(validarUnidades.mock.calls[0][1]).toEqual([{ id: "a", qty: 1, campaniaReglaId: "regla-1" }]);
    expect(validarUnidades.mock.calls[0][2]).toBe("p1");
    expect(canjeVigente).not.toHaveBeenCalled();
  });

  it("cupón que ya no vale: { cuponNoVigente }", async () => {
    respuestas = [[{ reserva: false, sucursal: null }], [linea("a", 1)], [{ id: "a", qty: "1.000", campaniaReglaId: null }]];
    disponibles.mockResolvedValue(new Map([["a", 5]]));
    canjeVigente.mockResolvedValue(false);
    expect(await revalidarCobroEnTx(Tx, "p1")).toEqual({ cuponNoVigente: true });
  });

  it("todo alcanza: null (orden ítems → campaña → cupón)", async () => {
    respuestas = [[{ reserva: false, sucursal: null }], [linea("a", 1)], [{ id: "a", qty: "1.000", campaniaReglaId: null }]];
    disponibles.mockResolvedValue(new Map([["a", 5]]));
    expect(await revalidarCobroEnTx(Tx, "p1")).toBeNull();
    expect(tx.execute.mock.invocationCallOrder[0]).toBeLessThan(validarUnidades.mock.invocationCallOrder[0]);
    expect(validarUnidades.mock.invocationCallOrder[0]).toBeLessThan(canjeVigente.mock.invocationCallOrder[0]);
  });

  it("otro error de campaña no se traga", async () => {
    respuestas = [[{ reserva: false, sucursal: null }], [linea("a", 1)], []];
    disponibles.mockResolvedValue(new Map([["a", 5]]));
    validarUnidades.mockRejectedValue(new Error("DB caída"));
    await expect(revalidarCobroEnTx(Tx, "p1")).rejects.toThrow("DB caída");
  });
});
