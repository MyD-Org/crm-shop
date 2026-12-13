import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dbGrabadora, type ConsultaGrabada } from "@/db/__fixtures__/db-grabadora";
import type { Cotizacion } from "./cotizacion";

/**
 * Pedidos con pago en línea que dejan de reservar (change `pedidos-abandonados`, rebanada R1): al
 * retomar el cobro (intento de Brick/Payway, preferencia de Checkout Pro, paso a un medio lento) se
 * revalida con lock, y un pago tardío sin stock queda marcado `sin_stock`. Se ejecutan las funciones
 * reales contra la grabadora de SQL; la revalidación en sí (`pedido-stock.ts`) se prueba aparte.
 */
const { revalidar, faltantes, reservando, canjeVigente } = vi.hoisted(() => ({
  revalidar: vi.fn<(tx: unknown, id: string) => Promise<unknown>>(async () => null),
  faltantes: vi.fn<(tx: unknown, id: string) => Promise<string[]>>(async () => []),
  reservando: vi.fn<(tx: unknown, id: string) => Promise<boolean>>(async () => true),
  canjeVigente: vi.fn<(tx: unknown, id: string) => Promise<boolean>>(async () => true),
}));

let grabadora = dbGrabadora();
vi.mock("@/db", () => ({ getDb: () => grabadora.db }));
vi.mock("./pedido-stock", async (orig) => ({
  ...(await orig<typeof import("./pedido-stock")>()),
  revalidarCobroEnTx: (tx: unknown, id: string) => revalidar(tx, id),
  faltantesDelPedidoEnTx: (tx: unknown, id: string) => faltantes(tx, id),
  pedidoReservandoEnTx: (tx: unknown, id: string) => reservando(tx, id),
}));
vi.mock("./cupones/repo", async (orig) => ({
  ...(await orig<typeof import("./cupones/repo")>()),
  canjeSigueVigenteEnTx: (tx: unknown, id: string) => canjeVigente(tx, id),
}));
vi.mock("./sucursales-repo", async (orig) => ({
  ...(await orig<typeof import("./sucursales-repo")>()),
  leerReglasVenta: async () => ({ reservaDias: 7 }),
}));

import { cambiarMedioPedido, iniciarPagoPreferencia, registrarCobro, reservarIntento } from "./pedidos";

const ID = "00000000-0000-4000-8000-000000000001";
const CUENTAS = { cuenta: "igz", cuentaPrevista: "igz" };

const esLock = (c: ConsultaGrabada) => c.sql.startsWith("select") && c.sql.includes("for update");
const esIntentoAbierto = (c: ConsultaGrabada) =>
  c.sql.startsWith("select") && c.sql.includes('from "shop"."pago_intentos"') && c.sql.includes('"pago_intentos"."estado" =');
const insertIntento = () => grabadora.consultas.find((c) => c.sql.startsWith('insert into "shop"."pago_intentos"'));
const updatesOrders = () => grabadora.consultas.filter((c) => c.sql.startsWith('update "shop"."orders"'));

beforeEach(() => {
  vi.stubEnv("SHOP_TENANT_ID", "tenant-a");
  for (const f of [revalidar, faltantes, reservando, canjeVigente]) f.mockReset();
  revalidar.mockResolvedValue(null);
  faltantes.mockResolvedValue([]);
  reservando.mockResolvedValue(true);
  canjeVigente.mockResolvedValue(true);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("reservarIntento", () => {
  const responder =
    (r: { estado?: string; abierto?: unknown[] }) =>
    (c: ConsultaGrabada): unknown[][] | undefined => {
      if (esLock(c)) return [[ID, r.estado ?? "pendiente"]];
      if (esIntentoAbierto(c)) return r.abierto ? [r.abierto] : [];
      if (c.sql.startsWith('insert into "shop"."pago_intentos"')) return [["i-nuevo"]];
      return [];
    };

  it("con lock, revalida y abre el intento; marca pago_iniciado_en = now()", async () => {
    grabadora = dbGrabadora(responder({}));
    expect(await reservarIntento(ID, "payway", "tarjeta", undefined, CUENTAS)).toEqual({ intentoId: "i-nuevo" });
    expect(revalidar).toHaveBeenCalledWith(expect.anything(), ID);
    expect(insertIntento()).toBeDefined();
    const [u] = updatesOrders();
    expect(u.sql).toMatch(/set "pago_iniciado_en" = now\(\)/);
    expect(u.sql).toMatch(/"orders"\."tenant_id" = \$\d+/);
  });

  it("intento abierto: lo devuelve como hoy, sin revalidar", async () => {
    const abierto = ["i-1", "payway", null, new Date().toISOString(), "igz"];
    grabadora = dbGrabadora(responder({ abierto }));
    const r = await reservarIntento(ID, "payway", "tarjeta", undefined, CUENTAS);
    expect(r).toHaveProperty("abierto");
    expect(revalidar).not.toHaveBeenCalled();
    expect(insertIntento()).toBeUndefined();
  });

  it("sin stock: lo devuelve y no abre intento ni toca pago_iniciado_en", async () => {
    revalidar.mockResolvedValue({ sinStock: ["7"] });
    grabadora = dbGrabadora(responder({}));
    expect(await reservarIntento(ID, "payway", "tarjeta", undefined, CUENTAS)).toEqual({ sinStock: ["7"] });
    expect(insertIntento()).toBeUndefined();
    expect(updatesOrders()).toEqual([]);
  });

  it("cupón que ya no vale: { cuponNoVigente } sin abrir intento", async () => {
    revalidar.mockResolvedValue({ cuponNoVigente: true });
    grabadora = dbGrabadora(responder({}));
    expect(await reservarIntento(ID, "payway", "tarjeta", undefined, CUENTAS)).toEqual({ cuponNoVigente: true });
    expect(insertIntento()).toBeUndefined();
  });

  it("pedido que ya no está pendiente: noCobrable sin revalidar", async () => {
    grabadora = dbGrabadora(responder({ estado: "cancelado" }));
    expect(await reservarIntento(ID, "payway", "tarjeta", undefined, CUENTAS)).toEqual({ noCobrable: true });
    expect(revalidar).not.toHaveBeenCalled();
  });
});

describe("iniciarPagoPreferencia", () => {
  const responder = (estado: string | null) => (c: ConsultaGrabada) =>
    esLock(c) ? (estado ? [[ID, estado]] : []) : [];

  it("pedido pendiente que alcanza: marca pago_iniciado_en y NO abre intento", async () => {
    grabadora = dbGrabadora(responder("pendiente"));
    expect(await iniciarPagoPreferencia(ID)).toBe("ok");
    expect(grabadora.consultas[0].sql).toContain("for update");
    expect(revalidar).toHaveBeenCalledWith(expect.anything(), ID);
    expect(updatesOrders()[0].sql).toMatch(/set "pago_iniciado_en" = now\(\)/);
    expect(insertIntento()).toBeUndefined();
  });

  it("sin stock: { sinStock } sin escribir nada", async () => {
    revalidar.mockResolvedValue({ sinStock: ["7"] });
    grabadora = dbGrabadora(responder("pendiente"));
    expect(await iniciarPagoPreferencia(ID)).toEqual({ sinStock: ["7"] });
    expect(updatesOrders()).toEqual([]);
  });

  it("unidades de campaña: { sinStock, motivo }", async () => {
    revalidar.mockResolvedValue({ sinStock: ["7"], motivo: "unidades_campania" });
    grabadora = dbGrabadora(responder("pendiente"));
    expect(await iniciarPagoPreferencia(ID)).toEqual({ sinStock: ["7"], motivo: "unidades_campania" });
  });

  it("cupón que ya no vale: cupon_no_vigente", async () => {
    revalidar.mockResolvedValue({ cuponNoVigente: true });
    grabadora = dbGrabadora(responder("pendiente"));
    expect(await iniciarPagoPreferencia(ID)).toBe("cupon_no_vigente");
    expect(updatesOrders()).toEqual([]);
  });

  it("cancelado o inexistente: no_cobrable sin revalidar", async () => {
    grabadora = dbGrabadora(responder("cancelado"));
    expect(await iniciarPagoPreferencia(ID)).toBe("no_cobrable");
    grabadora = dbGrabadora(responder(null));
    expect(await iniciarPagoPreferencia(ID)).toBe("no_cobrable");
    expect(revalidar).not.toHaveBeenCalled();
  });
});

describe("cambiarMedioPedido: revalidación al pasar a un medio lento", () => {
  const cot = {
    lineas: [{ id: "1", qty: 2, precioUnitario: 100, ivaPorcentaje: 21, subtotal: 200, iva: 42, total: 242 }],
    hayProblemas: false,
    subtotal: 200,
    iva: 42,
    costoEnvio: 0,
    total: 242,
  } as unknown as Cotizacion;
  const DUENO = { clerkUserId: "user_1" };
  const responder = (cupon: unknown = null) => (c: ConsultaGrabada) => {
    if (esLock(c)) return [[ID, 7, "payway", null, "0.00", "user_1", null, cupon]];
    if (c.sql.startsWith("select") && c.sql.includes('from "shop"."order_items"')) return [["1", "2.000"]];
    return [];
  };
  const cambiar = (pagoMetodo: string, extra: Record<string, unknown> = {}) =>
    cambiarMedioPedido(ID, DUENO, { pagoMetodo, cuotas: null, idPriceList: null, cotizacion: cot, ...extra });

  it("a efectivo con el pedido que ya no reservaba y sin stock: sin_stock y no escribe nada", async () => {
    reservando.mockResolvedValue(false);
    faltantes.mockResolvedValue(["1"]);
    grabadora = dbGrabadora(responder());
    expect(await cambiar("efectivo")).toEqual({ ok: false, motivo: "sin_stock" });
    expect(updatesOrders()).toEqual([]);
  });

  it("a efectivo con stock pero el cupón que conserva lo usó otro: cupon_no_vigente", async () => {
    reservando.mockResolvedValue(false);
    const foto = { codigoId: "c1", codigo: "PROMO", descuento: 10 };
    grabadora = dbGrabadora(responder(foto));
    canjeVigente.mockResolvedValue(false);
    expect(await cambiar("efectivo", { cupon: foto })).toEqual({ ok: false, motivo: "cupon_no_vigente" });
    expect(updatesOrders()).toEqual([]);
  });

  it("a efectivo si el pedido sigue reservando: no revalida stock ni cupón", async () => {
    reservando.mockResolvedValue(true);
    grabadora = dbGrabadora(responder());
    expect(await cambiar("efectivo")).toMatchObject({ ok: true });
    expect(faltantes).not.toHaveBeenCalled();
    expect(canjeVigente).not.toHaveBeenCalled();
  });

  it("destino en línea (Mercado Pago): no revalida (se revalida al iniciar el cobro)", async () => {
    reservando.mockResolvedValue(false);
    faltantes.mockResolvedValue(["1"]);
    grabadora = dbGrabadora(responder());
    expect(await cambiar("mercadopago")).toMatchObject({ ok: true });
    expect(reservando).not.toHaveBeenCalled();
    expect(faltantes).not.toHaveBeenCalled();
  });
});

describe("registrarCobro: pago tardío sin stock", () => {
  const cobro = { proveedor: "mercadopago", referencia: "ref-1", estado: "pagado" as const, detalle: "accredited" };
  const pagado = ["i1", "ref-1", "pagado", "mercadopago", "accredited", null, null, null];

  const responder =
    (r: { pago?: string; pedido?: string; revision?: string | null; todos?: unknown[][] }) =>
    (c: ConsultaGrabada): unknown[][] | undefined => {
      if (esLock(c))
        return [[r.pago ?? "pendiente", r.pedido ?? "pendiente", null, "1000.00", null, null, null, false, "mercadopago", r.revision ?? null]];
      if (c.sql.startsWith('insert into "shop"."pago_intentos"')) return [["i1", "ref-1", "pendiente"]];
      if (c.sql.startsWith("select") && c.sql.includes('from "shop"."pago_intentos"') && !c.sql.includes("is null") && !c.sql.includes('"referencia" ='))
        return r.todos ?? [pagado];
      return [];
    };
  const revisionGuardada = () => {
    const u = updatesOrders().find((c) => c.sql.includes('"pago_revision" ='))!;
    const n = Number(u.sql.match(/"pago_revision" = \$(\d+)/)?.[1]);
    return Number.isNaN(n) ? null : u.params[n - 1];
  };

  it("pasa a pagado un pendiente que ya no reservaba y falta stock: queda pagado con sin_stock", async () => {
    faltantes.mockResolvedValue(["7"]);
    grabadora = dbGrabadora(responder({}));
    await registrarCobro(ID, cobro);
    expect(faltantes).toHaveBeenCalledWith(expect.anything(), ID);
    const u = updatesOrders().find((c) => c.sql.includes('"pago_revision" ='))!;
    expect(u.params).toContain("pagado");
    expect(revisionGuardada()).toBe("sin_stock");
  });

  it("con stock: pagado sin marca", async () => {
    grabadora = dbGrabadora(responder({}));
    await registrarCobro(ID, cobro);
    expect(revisionGuardada()).toBeNull();
  });

  it("un evento posterior del mismo cobro conserva sin_stock sin volver a revalidar", async () => {
    grabadora = dbGrabadora(responder({ pago: "pagado", revision: "sin_stock" }));
    await registrarCobro(ID, cobro);
    expect(faltantes).not.toHaveBeenCalled();
    expect(revisionGuardada()).toBe("sin_stock");
  });

  it("otra revisión (cobro duplicado) tiene prioridad sobre sin_stock", async () => {
    faltantes.mockResolvedValue(["7"]);
    grabadora = dbGrabadora(
      responder({ todos: [pagado, ["i2", "ref-2", "pagado", "mercadopago", "accredited", null, null, null]] }),
    );
    await registrarCobro(ID, cobro);
    expect(revisionGuardada()).toBe("cobro_duplicado");
  });

  it("si revalidar el stock falla, el cobro se registra igual (sin marca) y queda el log", async () => {
    faltantes.mockRejectedValue(new Error("vista ausente"));
    grabadora = dbGrabadora(responder({}));
    expect(await registrarCobro(ID, cobro)).toBe(true);
    const u = updatesOrders().find((c) => c.sql.includes('"pago_revision" ='))!;
    expect(u.params).toContain("pagado");
    expect(revisionGuardada()).toBeNull();
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("no se pudo revalidar el stock"), "vista ausente");
  });

  it("pedido ya confirmado: no revalida (el operador ya decidió)", async () => {
    grabadora = dbGrabadora(responder({ pedido: "confirmado" }));
    await registrarCobro(ID, cobro);
    expect(faltantes).not.toHaveBeenCalled();
  });
});
