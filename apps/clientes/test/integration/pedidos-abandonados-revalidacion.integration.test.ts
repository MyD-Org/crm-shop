import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { cotizar } from "@/lib/cotizacion";
import {
  cambiarMedioPedido,
  crearPedido,
  iniciarPagoPreferencia,
  registrarCobro,
  reservarIntento,
  type DatosPedido,
} from "@/lib/pedidos";
import { canjeSigueVigenteEnTx, leerPromocionCupon, type QuienCupon } from "@/lib/cupones/repo";
import { aplicarCupon } from "@/lib/cupones/reglas";
import { faltantesDelPedidoEnTx } from "@/lib/pedido-stock";
import { assertLocalTestDb } from "./db-url";

/**
 * Change `pedidos-abandonados` (rebanada R1) contra Postgres REAL (local, datos inventados): un pedido
 * que ya no reserva (en R1, un pendiente con `reserva_vence_en` vencida) se revalida con lock al retomar
 * el cobro, al pasarlo a un medio lento y al acreditar un pago tardío. Un pedido que reserva no se cuenta
 * a sí mismo.
 */

const TENANT = process.env.SHOP_TENANT_ID!;
const PROMO = "00000000-0000-4000-8000-00000000c0a1";
const ana: QuienCupon = { clerkUserId: "user_ana", email: "ana@cliente.example", listaPrivada: false };
const beto: QuienCupon = { clerkUserId: "user_beto", email: "beto@cliente.example", listaPrivada: false };
const datos = (pagoMetodo: string): DatosPedido => ({
  contactoNombre: "Cliente",
  contactoTelefono: "1100000000",
  entregaTipo: "retiro",
  pagoMetodo,
});

async function limpiar() {
  assertLocalTestDb(process.env.DATABASE_URL || "");
  await getDb().transaction(async (tx) => {
    await tx.execute(sql`set local client_min_messages = warning`);
    await tx.execute(
      sql`truncate table public.tenants, shop.cupon_canjes, shop.pago_intentos, shop.order_items, shop.orders, shop.carts restart identity cascade`,
    );
  });
}

async function sembrar(stock: number) {
  const db = getDb();
  await db.execute(
    sql`insert into public.tenants (id, name, logo_path, resend_from) values (${TENANT}, 'Tenant de Test', '/logos/test.svg', 'test@cliente.example')`,
  );
  const precios = JSON.stringify([{ idPriceList: "00000000-0000-4000-8000-0000000000a1", name: "General", price: 1000, main: true }]);
  await db.execute(sql`insert into public.catalog_products (tenant_id, alegra_id, name, stock, status, alegra_status, iva_porcentaje, precios_online)
                       values (${TENANT}, 'N1', 'Normal', ${stock}, 'active', 'active', 0, ${precios}::jsonb)`);
}

async function sembrarCupon() {
  const db = getDb();
  await db.execute(sql`insert into public.cupon_promociones (id, tenant_id, nombre, tipo, pct, inicio, fin, prefijo, creado_por)
                       values (${PROMO}, ${TENANT}, 'Único', 'unicos', 10, now() - interval '1 day', now() + interval '30 days', 'LUZ', 'test')`);
  await db.execute(sql`insert into public.cupon_codigos (promocion_id, tenant_id, codigo, origen) values (${PROMO}, ${TENANT}, 'LUZ-ABND1', 'lote')`);
}

const ctxCupon = (slug: string) => ({
  ahora: new Date(),
  opcion: { slug, forma: null, cuotasSinInteres: false },
  entrega: { tipo: "retiro" as const, provincia: null },
  totalListaGeneral: 0,
  motivoCuenta: null,
  verificado: true,
  congelado: false,
});

async function pedido(pagoMetodo: string, qty = 1, quien: QuienCupon = ana, conCupon = false): Promise<string> {
  let cot = await cotizar([{ id: "N1", qty }], {});
  const promo = conCupon ? (await leerPromocionCupon("LUZABND1"))! : null;
  if (promo) cot = aplicarCupon(cot, promo, ctxCupon(pagoMetodo));
  const r = await crearPedido(
    { clerkUserId: quien.clerkUserId, email: quien.email ?? undefined },
    { ...datos(pagoMetodo), ...(promo ? { cupon: { promo, quien } } : {}) },
    cot,
  );
  return r.id;
}

/** Con la regla de R1 (0028/0025), un pendiente deja de reservar cuando vence `reserva_vence_en`. */
const dejarDeReservar = (id: string) =>
  getDb().execute(sql`update shop.orders set reserva_vence_en = now() - interval '1 minute' where id = ${id}`);

const faltantes = (id: string) => getDb().transaction((tx) => faltantesDelPedidoEnTx(tx, id));
const fila = async (id: string) =>
  (
    (await getDb().execute(
      sql`select pago_iniciado_en, pago_revision, pago_estado, pago_metodo from shop.orders where id = ${id}`,
    )) as unknown as { pago_iniciado_en: string | null; pago_revision: string | null; pago_estado: string; pago_metodo: string }[]
  )[0];
const intentos = async (id: string) =>
  ((await getDb().execute(sql`select count(*)::int as n from shop.pago_intentos where order_id = ${id}`)) as unknown as { n: number }[])[0].n;

beforeEach(limpiar);
afterAll(async () => {
  await limpiar();
  await getDb().$client.end({ timeout: 5 });
});

describe("faltantesDelPedidoEnTx (SQL real)", () => {
  it("un pedido que reserva la última unidad no se cuenta a sí mismo", async () => {
    await sembrar(1);
    const a = await pedido("transferencia");
    expect(await faltantes(a)).toEqual([]);
  });

  it("un pedido que dejó de reservar y cuya unidad tomó otro: falta", async () => {
    await sembrar(1);
    const a = await pedido("transferencia");
    await dejarDeReservar(a);
    const b = await pedido("transferencia", 1, beto);
    expect(await faltantes(a)).toEqual(["N1"]);
    expect(await faltantes(b)).toEqual([]);
  });

  it("un pedido que dejó de reservar con stock libre: no falta", async () => {
    await sembrar(5);
    const a = await pedido("transferencia", 2);
    await dejarDeReservar(a);
    expect(await faltantes(a)).toEqual([]);
  });
});

describe("retomar el cobro de un pedido que dejó de reservar", () => {
  const CUENTAS = { cuenta: "principal", cuentaPrevista: "principal" };

  it("reservarIntento sin stock: { sinStock } y no abre intento", async () => {
    await sembrar(1);
    const a = await pedido("mercadopago");
    await dejarDeReservar(a);
    await pedido("transferencia", 1, beto);
    expect(await reservarIntento(a, "mercadopago", "tarjeta", undefined, CUENTAS)).toEqual({ sinStock: ["N1"] });
    expect(await intentos(a)).toBe(0);
    expect((await fila(a)).pago_iniciado_en).toBeNull();
  });

  it("reservarIntento con stock: abre el intento y marca pago_iniciado_en", async () => {
    await sembrar(3);
    const a = await pedido("mercadopago");
    await dejarDeReservar(a);
    const r = await reservarIntento(a, "mercadopago", "tarjeta", undefined, CUENTAS);
    expect(r).toHaveProperty("intentoId");
    expect(await intentos(a)).toBe(1);
    expect((await fila(a)).pago_iniciado_en).not.toBeNull();
  });

  it("iniciarPagoPreferencia: sin stock no marca nada; con stock marca pago_iniciado_en sin abrir intento", async () => {
    await sembrar(1);
    const a = await pedido("mercadopago");
    await dejarDeReservar(a);
    const b = await pedido("transferencia", 1, beto);
    expect(await iniciarPagoPreferencia(a)).toEqual({ sinStock: ["N1"] });
    expect((await fila(a)).pago_iniciado_en).toBeNull();
    await getDb().execute(sql`update shop.orders set estado = 'cancelado', cancelacion_motivo = 'test' where id = ${b}`);
    expect(await iniciarPagoPreferencia(a)).toBe("ok");
    expect((await fila(a)).pago_iniciado_en).not.toBeNull();
    expect(await intentos(a)).toBe(0);
  });

  it("cupón único que otro pedido usó mientras éste no reservaba: no vigente", async () => {
    await sembrar(10);
    await sembrarCupon();
    const a = await pedido("transferencia", 1, ana, true);
    expect(await getDb().transaction((tx) => canjeSigueVigenteEnTx(tx, a))).toBe(true);
    await dejarDeReservar(a);
    await pedido("transferencia", 1, beto, true);
    expect(await getDb().transaction((tx) => canjeSigueVigenteEnTx(tx, a))).toBe(false);
    expect(await reservarIntento(a, "mercadopago", "tarjeta", undefined, CUENTAS)).toEqual({ cuponNoVigente: true });
  });
});

describe("cambiar a un medio lento un pedido que dejó de reservar", () => {
  it("sin stock: sin_stock y el pedido sigue como estaba", async () => {
    await sembrar(1);
    const a = await pedido("mercadopago");
    await dejarDeReservar(a);
    // La cotización (como la de la ruta, que ignora el stock) se arma antes de que otro tome la unidad.
    const cot = await cotizar([{ id: "N1", qty: 1 }], { excluirPedidoId: a });
    await pedido("transferencia", 1, beto);
    const r = await cambiarMedioPedido(a, { clerkUserId: "user_ana" }, { pagoMetodo: "efectivo", cuotas: null, idPriceList: null, cotizacion: cot });
    expect(r).toEqual({ ok: false, motivo: "sin_stock" });
    expect((await fila(a)).pago_metodo).toBe("mercadopago");
  });
});

describe("pago tardío", () => {
  const cobro = { proveedor: "mercadopago", referencia: "ref-tarde", estado: "pagado" as const, detalle: "accredited", totalPagado: 1000, cuotas: 1 };

  it("sin stock: se acredita y queda pago_revision = 'sin_stock'", async () => {
    await sembrar(1);
    const a = await pedido("mercadopago");
    await dejarDeReservar(a);
    await pedido("transferencia", 1, beto);
    await registrarCobro(a, cobro, { avisar: false });
    expect(await fila(a)).toMatchObject({ pago_estado: "pagado", pago_revision: "sin_stock" });
  });

  it("con stock: pagado sin marca", async () => {
    await sembrar(3);
    const a = await pedido("mercadopago");
    await dejarDeReservar(a);
    await registrarCobro(a, cobro, { avisar: false });
    expect(await fila(a)).toMatchObject({ pago_estado: "pagado", pago_revision: null });
  });
});
