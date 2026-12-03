import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { getFacetas, getPaginaCatalogo, getProducto, getProductosPorIds } from "@/lib/catalog";
import { cotizar } from "@/lib/cotizacion";
import { disponiblesEnTx } from "@/lib/stock-disponible";
import { leerDisponibilidadBruta } from "@/lib/stock-sucursal";
import { elegibleParaAviso } from "@/lib/aviso-reingreso-elegibilidad";
import { campaniasActivasEn } from "@/lib/campanias/vigentes";
import { assertLocalTestDb } from "./db-url";

/**
 * Producto FUERA de la cuenta de precios (change `precios-desde-listas-alegra`, E5) contra las vistas
 * REALES de la 0112 del CRM (local, datos inventados). Un tenant con la principal en `calculo` y `mdp`
 * en `alegra`. En la sombra de mdp:
 * - 101 en cuenta con precio (control);
 * - 103 FUERA de cuenta (sólo existe en la otra cuenta): sin precio, con stock 50 en la vista;
 * - 104 en cuenta SIN referencia (precios `[]`): sigue oculto, como hoy;
 * - 105 fuera de cuenta y NO inventariable (stock null);
 * - modelo g1 con 201 (representante en la principal) y 202 (representante en mdp, porque 201 está
 *   fuera de esa cuenta).
 * En la principal (`calculo`) todo está en cuenta: nada cambia.
 */

const TENANT = process.env.SHOP_TENANT_ID!;
const PRINCIPAL = "00000000-0000-4000-8000-00000000e501";
const MDP = "00000000-0000-4000-8000-00000000e502";
const GENERAL = "00000000-0000-4000-8000-0000000000a1";
const CAMPANIA = "00000000-0000-4000-8000-0000000000c5";
const REGLA = "00000000-0000-4000-8000-0000000000e5";

const precio = (p: number) => JSON.stringify([{ idPriceList: GENERAL, name: "General", price: p, main: true }]);

async function limpiar() {
  assertLocalTestDb(process.env.DATABASE_URL || "");
  await getDb().transaction(async (tx) => {
    await tx.execute(sql`set local client_min_messages = warning`);
    await tx.execute(sql`truncate table public.tenants, shop.order_items, shop.orders, shop.carts restart identity cascade`);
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
  const campania = (p: number) =>
    JSON.stringify([{ id: CAMPANIA, reglaId: REGLA, inicio, fin, pct: 20, unidades: null, precios: [{ idPriceList: GENERAL, price: p }] }]);

  // Principal (`calculo`): todos con precio; 103 con campaña (para ver que en mdp no la arrastra).
  await db.execute(sql`insert into public.catalog_products (tenant_id, alegra_id, name, stock, status, alegra_status, iva_porcentaje, precios_online, campanias_online) values
    (${TENANT}, '101', 'Producto A', 50, 'active', 'active', 21, ${precio(1000)}::jsonb, null),
    (${TENANT}, '103', 'Producto B', 50, 'active', 'active', 21, ${precio(800)}::jsonb, ${campania(640)}::jsonb),
    (${TENANT}, '104', 'Producto C', 50, 'active', 'active', 21, ${precio(900)}::jsonb, null),
    (${TENANT}, '105', 'Producto D', null, 'active', 'active', 21, ${precio(700)}::jsonb, null)`);
  await db.execute(sql`insert into public.catalog_products (tenant_id, alegra_id, name, stock, status, alegra_status, tipo, grupo_id, precios_online) values
    (${TENANT}, 'g1', 'Modelo', 0, 'active', 'active', 'padre', 'g1', ${precio(1)}::jsonb)`);
  await db.execute(sql`insert into public.catalog_products (tenant_id, alegra_id, name, stock, status, alegra_status, iva_porcentaje, tipo, grupo_id, etiqueta, es_representante, precios_online) values
    (${TENANT}, '201', 'Modelo Rojo', 10, 'active', 'active', 21, 'variante', 'g1', 'Rojo', true, ${precio(1100)}::jsonb),
    (${TENANT}, '202', 'Modelo Azul', 10, 'active', 'active', 21, 'variante', 'g1', 'Azul', false, ${precio(1200)}::jsonb)`);

  // mdp (`alegra`): la sombra.
  await db.execute(sql`insert into public.catalog_precios_web_alegra (tenant_id, cuenta_id, alegra_id, en_cuenta, precios_online, campanias_online, es_representante, motivo) values
    (${TENANT}, ${MDP}, '101', true, ${precio(1300)}::jsonb, null, true, 'ok'),
    (${TENANT}, ${MDP}, '103', false, '[]'::jsonb, null, true, 'fuera_de_cuenta'),
    (${TENANT}, ${MDP}, '104', true, '[]'::jsonb, null, true, 'sin_referencia'),
    (${TENANT}, ${MDP}, '105', false, '[]'::jsonb, null, true, 'fuera_de_cuenta'),
    (${TENANT}, ${MDP}, '201', false, '[]'::jsonb, null, false, 'fuera_de_cuenta'),
    (${TENANT}, ${MDP}, '202', true, ${precio(1250)}::jsonb, null, true, 'ok')`);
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

const ids = (ps: { id: string }[]) => ps.map((p) => p.id).sort();

describe("mdp (alegra): fuera de cuenta = sin stock y sin precio", () => {
  beforeEach(() => {
    vi.stubEnv("SHOP_CUENTA_ALEGRA", "mdp");
  });

  it("listado: aparece agotado y sin precio; en cuenta sin referencia sigue oculto; 'Solo con stock' lo saca", async () => {
    const todos = await getPaginaCatalogo("mdp", { soloVisibles: false, filtros: {}, orden: "nombre" });
    const porId = new Map(todos.productos.map((p) => [p.id, p]));
    expect(ids(todos.productos)).toEqual(["101", "103", "105", "201", "202"]);
    expect(porId.has("104")).toBe(false);
    for (const id of ["103", "105", "201"]) {
      const p = porId.get(id)!;
      expect(p.fueraDeCuenta, id).toBe(true);
      expect(p.price, id).toBe(0);
      expect(p.precioFinal, id).toBeUndefined();
      expect(p.stock, id).toBe("out");
      expect(p.campania, id).toBeUndefined();
    }
    expect(porId.get("101")!.fueraDeCuenta).toBeUndefined();

    const conStock = await getPaginaCatalogo("mdp", { soloVisibles: false, filtros: { soloStock: true }, orden: "nombre" });
    expect(ids(conStock.productos)).toEqual(["101", "202"]);
  });

  it("orden por precio: los sin precio al final (asc y desc); rango y ofertas los excluyen", async () => {
    for (const orden of ["precio-asc", "precio-desc"] as const) {
      const r = await getPaginaCatalogo("mdp", { soloVisibles: false, filtros: {}, orden });
      const lista = r.productos.map((p) => p.id);
      expect(lista.slice(0, 2).sort(), orden).toEqual(["101", "202"]);
      expect(lista.slice(2).sort(), orden).toEqual(["103", "105", "201"]);
    }
    const rango = await getPaginaCatalogo("mdp", { soloVisibles: false, filtros: { precioMax: 100000 }, orden: "nombre" });
    expect(ids(rango.productos)).toEqual(["101", "202"]);
    const facetas = await getFacetas("mdp", {}, false);
    expect(facetas.precio?.min).toBeGreaterThan(0);

    const campanias = await campaniasActivasEn(new Date());
    const ofertas = await getPaginaCatalogo("mdp", {
      soloVisibles: false,
      filtros: { soloOfertas: true },
      orden: "nombre",
      mediosPrecio: { campanias, destacado: null, ficha: [] },
    });
    expect(ofertas.productos).toEqual([]);
  });

  it("variantes: la card es la del representante de la cuenta (202), no la del de la principal", async () => {
    const r = await getPaginaCatalogo("mdp", { soloVisibles: false, agrupar: true, filtros: {}, orden: "nombre" });
    const delModelo = r.productos.filter((p) => p.id === "201" || p.id === "202").map((p) => p.id);
    expect(delModelo).toEqual(["202"]);
  });

  it("ficha: sin precio, agotado, sin campaña ni medios", async () => {
    const p = (await getProducto("mdp", "103", { soloVisibles: false }))!;
    expect(p.fueraDeCuenta).toBe(true);
    expect(p.price).toBe(0);
    expect(p.stock).toBe("out");
    expect(p.stockQty).toBe(0);
    expect(p.preciosMedios).toBeUndefined();
    expect(p.cuotasSinInteres).toBeUndefined();
  });

  it("stock 0 en todas las sucursales (también el no inventariable) y sin aviso de reingreso", async () => {
    const disponibles = await getDb().transaction((tx) => disponiblesEnTx(tx, ["101", "103", "105"]));
    expect(disponibles.get("101")).toBe(50);
    expect(disponibles.get("103")).toBe(0);
    expect(disponibles.get("105")).toBe(0);
    const bruta = await leerDisponibilidadBruta(["103", "105"], ["sede-a", "sede-b"], "sede-a");
    expect(bruta.stockPorSucursal).toEqual({ "103": { "sede-a": 0, "sede-b": 0 }, "105": { "sede-a": 0, "sede-b": 0 } });
    expect(await elegibleParaAviso("103", { sucursales: [], modalidades: [] })).toEqual({ ok: false, motivo: "no_comprable" });
  });

  it("cotización: la línea queda sin stock y bloquea el pedido", async () => {
    const c = await cotizar([{ id: "101", qty: 1 }, { id: "103", qty: 1 }], {});
    const l = c.lineas.find((x) => x.id === "103")!;
    expect(l.problema).toBe("sin_stock");
    expect(l.precioUnitario).toBe(0);
    expect(l.stockDisponible).toBe(0);
    expect(c.hayProblemas).toBe(true);
    expect(c.lineas.find((x) => x.id === "101")!.problema).toBeUndefined();
  });
});

describe("principal (calculo): nada cambia", () => {
  it("todo en cuenta, con su precio y su stock; el representante es el de la principal", async () => {
    vi.stubEnv("SHOP_CUENTA_ALEGRA", "principal");
    const r = await getPaginaCatalogo("principal", { soloVisibles: false, filtros: {}, orden: "nombre" });
    expect(ids(r.productos)).toEqual(["101", "103", "104", "105", "201", "202"]);
    for (const p of r.productos) expect(p.fueraDeCuenta, p.id).toBeUndefined();
    const productos = await getProductosPorIds("principal", ["103", "105"]);
    expect(productos.get("103")!.price).toBe(800);
    expect(productos.get("105")!.stock).toBe("in");
    const agrupado = await getPaginaCatalogo("principal", { soloVisibles: false, agrupar: true, filtros: {}, orden: "nombre" });
    expect(agrupado.productos.filter((p) => p.id === "201" || p.id === "202").map((p) => p.id)).toEqual(["201"]);
    const c = await cotizar([{ id: "103", qty: 1 }], {});
    expect(c.hayProblemas).toBe(false);
  });
});
