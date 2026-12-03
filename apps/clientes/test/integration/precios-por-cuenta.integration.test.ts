import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { getPaginaCatalogo, getProducto } from "@/lib/catalog";
import { cotizar } from "@/lib/cotizacion";
import { crearPedido, type DatosCliente, type DatosPedido } from "@/lib/pedidos";
import { campaniasActivasEn } from "@/lib/campanias/vigentes";
import { leerPromocionCupon, type QuienCupon } from "@/lib/cupones/repo";
import { aplicarCupon } from "@/lib/cupones/reglas";
import { shopCuentaPrecios } from "@/lib/cuenta-alegra";
import { assertLocalTestDb } from "./db-url";

/**
 * Precios por cuenta (change `precios-desde-listas-alegra`, E4) contra las vistas REALES de la 0112
 * del CRM (local, datos inventados). Un tenant con dos cuentas de Alegra: la principal en `calculo`
 * (precios de `catalog_products`) y `mdp` en `alegra` (precios de la sombra
 * `catalog_precios_web_alegra`), con precios distintos. En cada cuenta, el precio de la card, el de
 * la ficha, el de la cotización (la misma que usa el carrito) y el que congela `order_items` son el
 * mismo, también con campaña, con cupón y con IVA; y nunca el de la otra cuenta.
 */

const TENANT = process.env.SHOP_TENANT_ID!;
const PRINCIPAL = "00000000-0000-4000-8000-00000000d001";
const MDP = "00000000-0000-4000-8000-00000000d002";
const GENERAL = "00000000-0000-4000-8000-0000000000a1";
const CAMPANIA = "00000000-0000-4000-8000-0000000000c1";
const REGLA = "00000000-0000-4000-8000-0000000000e1";
const PROMO = "00000000-0000-4000-8000-00000000c001";

/** Neto (sin IVA) por cuenta: 101 (N1) sin campaña, 102 (C1) con campaña al 20 %. */
const ESPERADO = {
  principal: { N1: 1000, C1: 500, C1campania: 400 },
  mdp: { N1: 1300, C1: 700, C1campania: 560 },
} as const;

const datos: DatosPedido = { contactoNombre: "Cliente", contactoTelefono: "1100000000", entregaTipo: "retiro", pagoMetodo: "transferencia" };

async function limpiar() {
  assertLocalTestDb(process.env.DATABASE_URL || "");
  await getDb().transaction(async (tx) => {
    await tx.execute(sql`set local client_min_messages = warning`);
    await tx.execute(sql`truncate table public.tenants, shop.cupon_canjes, shop.order_items, shop.orders, shop.carts restart identity cascade`);
  });
}

async function sembrar() {
  const db = getDb();
  await db.execute(sql`insert into public.tenants (id, name, logo_path, resend_from) values (${TENANT}, 'Tenant de Test', '/logos/test.svg', 'test@cliente.example')`);
  await db.execute(sql`insert into public.alegra_cuentas (id, tenant_id, slug, nombre, principal) values
    (${PRINCIPAL}, ${TENANT}, 'central', 'Cuenta principal', true),
    (${MDP}, ${TENANT}, 'mdp', 'Cuenta secundaria', false)`);
  await db.execute(sql`insert into public.precios_fuente_cuenta (tenant_id, cuenta_id, modo) values (${TENANT}, ${MDP}, 'alegra')`);
  const inicio = new Date(Date.now() - 3_600_000).toISOString();
  const fin = new Date(Date.now() + 86_400_000).toISOString();
  await db.execute(sql`insert into public.campanias (id, tenant_id, nombre, etiqueta, inicio, fin) values (${CAMPANIA}, ${TENANT}, 'Apertura', 'Apertura', ${inicio}::timestamptz, ${fin}::timestamptz)`);
  const precio = (p: number) => JSON.stringify([{ idPriceList: GENERAL, name: "General", price: p, main: true }]);
  const campania = (p: number) =>
    JSON.stringify([{ id: CAMPANIA, reglaId: REGLA, inicio, fin, pct: 20, unidades: null, precios: [{ idPriceList: GENERAL, price: p }] }]);
  const p = ESPERADO.principal;
  const m = ESPERADO.mdp;
  // Principal (`calculo`): los precios de catalog_products.
  await db.execute(sql`insert into public.catalog_products (tenant_id, alegra_id, name, stock, status, alegra_status, iva_porcentaje, precios_online, campanias_online) values
    (${TENANT}, '101', 'Normal', 50, 'active', 'active', 21, ${precio(p.N1)}::jsonb, null),
    (${TENANT}, '102', 'En campaña', 50, 'active', 'active', 21, ${precio(p.C1)}::jsonb, ${campania(p.C1campania)}::jsonb)`);
  // mdp (`alegra`): la sombra de esa cuenta, con otros precios y la campaña sobre su precio.
  await db.execute(sql`insert into public.catalog_precios_web_alegra (tenant_id, cuenta_id, alegra_id, en_cuenta, precios_online, campanias_online, es_representante, motivo) values
    (${TENANT}, ${MDP}, '101', true, ${precio(m.N1)}::jsonb, null, true, 'ok'),
    (${TENANT}, ${MDP}, '102', true, ${precio(m.C1)}::jsonb, ${campania(m.C1campania)}::jsonb, true, 'ok')`);
  await db.execute(sql`insert into public.cupon_promociones (id, tenant_id, nombre, tipo, pct, inicio, fin, prefijo, creado_por)
                       values (${PROMO}, ${TENANT}, 'Promo de prueba', 'unicos', 10, now() - interval '1 day', now() + interval '30 days', 'LUZ', 'test')`);
  await db.execute(sql`insert into public.cupon_codigos (promocion_id, tenant_id, codigo, origen) values (${PROMO}, ${TENANT}, 'LUZ-7KQ2M', 'integracion')`);
}

beforeEach(async () => {
  await limpiar();
  await sembrar();
});
afterEach(() => {
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await limpiar();
  await getDb().$client.end({ timeout: 5 });
});

const conIva = (neto: number) => Math.round(neto * 1.21 * 100) / 100;

describe.each(["principal", "mdp"] as const)("cuenta %s: card = ficha = cotización = order_items", (cuenta) => {
  const e = ESPERADO[cuenta];

  it("con campaña, cupón e IVA, y nunca el precio de la otra cuenta", async () => {
    vi.stubEnv("SHOP_CUENTA_ALEGRA", cuenta);
    expect(shopCuentaPrecios()).toBe(cuenta);
    const campanias = await campaniasActivasEn(new Date());
    const mediosPrecio = { campanias, destacado: null, ficha: [] };

    // Card (página del catálogo) y ficha.
    const pagina = await getPaginaCatalogo(cuenta, { soloVisibles: false, filtros: {}, orden: "nombre", mediosPrecio });
    const card = new Map(pagina.productos.map((p) => [p.id, p]));
    expect([...card.keys()].sort()).toEqual(["101", "102"]);
    const ficha = {
      "101": (await getProducto(cuenta, "101", { soloVisibles: false, mediosPrecio }))!,
      "102": (await getProducto(cuenta, "102", { soloVisibles: false, mediosPrecio }))!,
    };
    expect(card.get("101")!.price).toBe(e.N1);
    expect(card.get("102")!.price).toBe(e.C1campania);
    expect(card.get("102")!.campania).toBeDefined();
    for (const id of ["101", "102"] as const) {
      expect(ficha[id].price, `ficha ${id}`).toBe(card.get(id)!.price);
      expect(ficha[id].precioFinal, `ficha ${id} con IVA`).toBe(card.get(id)!.precioFinal);
      expect(card.get(id)!.precioFinal, `card ${id} con IVA`).toBe(conIva(card.get(id)!.price));
    }

    // Cotización (la del carrito y el checkout): los mismos unitarios.
    const c = await cotizar([{ id: "101", qty: 1 }, { id: "102", qty: 1 }], { campanias });
    const linea = new Map(c.lineas.map((l) => [l.id, l]));
    expect(linea.get("101")!.precioUnitario).toBe(e.N1);
    expect(linea.get("102")!.precioUnitario).toBe(e.C1campania);
    expect(linea.get("102")!.precioNormal).toBe(e.C1);
    expect(c.iva).toBeCloseTo((e.N1 + e.C1campania) * 0.21, 2);

    // Cupón del 10 % (sólo sobre la línea sin campaña) y pedido.
    const ana: QuienCupon = { clerkUserId: `user_${cuenta}`, email: `${cuenta}@cliente.example`, listaPrivada: false };
    const promo = (await leerPromocionCupon("LUZ7KQ2M"))!;
    const conCupon = aplicarCupon(c, promo, {
      ahora: new Date(),
      opcion: { slug: "transferencia", forma: null, cuotasSinInteres: false },
      entrega: { tipo: "retiro", provincia: null },
      totalListaGeneral: c.total,
      motivoCuenta: null,
      verificado: true,
      congelado: false,
    });
    const cliente: DatosCliente = { clerkUserId: ana.clerkUserId!, email: ana.email! };
    const { id } = await crearPedido(cliente, { ...datos, cupon: { promo, quien: ana } }, conCupon);
    const items = (await getDb().execute(
      sql`select alegra_item_id, precio_unitario, precio_normal, precio_sin_cupon, campania_id from shop.order_items where order_id = ${id} order by alegra_item_id`,
    )) as unknown as { alegra_item_id: string; precio_unitario: string; precio_normal: string | null; precio_sin_cupon: string | null; campania_id: string | null }[];
    expect(items.map((i) => ({ ...i, precio_unitario: Number(i.precio_unitario), precio_sin_cupon: i.precio_sin_cupon && Number(i.precio_sin_cupon), precio_normal: i.precio_normal && Number(i.precio_normal) }))).toEqual([
      { alegra_item_id: "101", precio_unitario: e.N1 * 0.9, precio_normal: null, precio_sin_cupon: e.N1, campania_id: null },
      { alegra_item_id: "102", precio_unitario: e.C1campania, precio_normal: e.C1, precio_sin_cupon: null, campania_id: CAMPANIA },
    ]);
    const [o] = (await getDb().execute(sql`select total from shop.orders where id = ${id}`)) as unknown as { total: string }[];
    expect(Number(o.total)).toBe(conCupon.total);
  });
});

describe("sin la cuenta en la vista", () => {
  it("una cuenta que no existe no ve productos (nunca cae a los precios de otra cuenta)", async () => {
    vi.stubEnv("SHOP_CUENTA_ALEGRA", "otra");
    const pagina = await getPaginaCatalogo("otra", { soloVisibles: false, filtros: {}, orden: "nombre" });
    expect(pagina.productos).toEqual([]);
    const c = await cotizar([{ id: "101", qty: 1 }], {});
    expect(c.hayProblemas).toBe(true);
  });
});
