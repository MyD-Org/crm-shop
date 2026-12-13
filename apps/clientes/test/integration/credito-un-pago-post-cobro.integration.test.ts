import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { crearPedido, registrarCobro, reservarIntento, type DatosCliente, type DatosPedido } from "@/lib/pedidos";
import type { IntencionCobro } from "@/lib/pagos/cuotas-validacion";
import type { Cotizacion, LineaCotizada } from "@/lib/cotizacion";
import type { MedioPago } from "@/lib/medios-pago";
import { assertLocalTestDb } from "./db-url";

/**
 * Crédito en 1 pago (change `credito-un-pago`, rebanada B) contra Postgres REAL (local): la migración
 * 0051 admite `forma_cobro = 'credito_1pago'` y la red post-cobro usa las cuotas reales.
 *
 * - `credito_1pago` cobrado en 2 o más cuotas: pedido `pendiente` + `forma_distinta`. Idempotente.
 * - `credito` (en cuotas) con split, pedido en cuotas y cobrado en 1: `pendiente` + `forma_distinta`.
 * - Sin split, ese mismo caso queda como siempre: `pagado` + `cuotas_distintas` (sin regresión).
 *
 * Los medios del CRM se fijan con un doble: la fila `credito_1pago` de `lista_precio_condiciones` es de
 * la migración 0118 del CRM (otra rebanada). Datos inventados.
 */

const medios = vi.hoisted(() => ({ lista: [] as unknown[] }));
vi.mock("@/lib/medios-pago-repo", async (orig) => ({
  ...(await orig<typeof import("@/lib/medios-pago-repo")>()),
  leerMediosPagoTolerante: async () => medios.lista,
}));

const TENANT = process.env.SHOP_TENANT_ID!;
const cliente: DatosCliente = { clerkUserId: "user_1", email: "cliente@cliente.example" };

const datos = (extra: Partial<DatosPedido> = {}): DatosPedido => ({
  contactoNombre: "Cliente de Prueba",
  contactoTelefono: "1100000000",
  entregaTipo: "retiro",
  pagoMetodo: "mercadopago",
  ...extra,
});

const linea: LineaCotizada = {
  id: "item-1",
  code: "COD-1",
  name: "Producto 1",
  brand: "Marca",
  qty: 1,
  precioUnitario: 1000,
  ivaPorcentaje: 21,
  subtotal: 1000,
  iva: 210,
  total: 1210,
  stockDisponible: null,
};
const cotizacion: Cotizacion = { lineas: [linea], subtotal: 1000, iva: 210, costoEnvio: 0, total: 1210, hayProblemas: false, listaPrivada: false, flujo: "normal" };

const medioMP = (listasPorForma: MedioPago["listasPorForma"]): MedioPago => ({
  slug: "mercadopago",
  nombre: "Mercado Pago",
  instrucciones: "",
  activo: true,
  aplicaRetiro: true,
  aplicaEnvio: true,
  cobroOnline: true,
  orden: 0,
  idListaPrecios: "lista-cuotas",
  destacarEnCatalogo: false,
  mostrarEnFicha: false,
  ...(listasPorForma ? { listasPorForma } : {}),
});

async function limpiar() {
  assertLocalTestDb(process.env.DATABASE_URL || "");
  await getDb().transaction(async (tx) => {
    await tx.execute(sql`set local client_min_messages = warning`);
    await tx.execute(sql`truncate table public.tenants, shop.order_items, shop.orders, shop.carts restart identity cascade`);
  });
}

async function sembrar() {
  const db = getDb();
  await db.execute(
    sql`insert into public.tenants (id, name, logo_path, resend_from) values (${TENANT}, 'Tenant de Test', '/logos/test.svg', 'test@cliente.example')`,
  );
  await db.execute(
    sql`insert into public.catalog_products (tenant_id, alegra_id, name, stock, status) values (${TENANT}, 'item-1', 'Producto 1', 10, 'active')`,
  );
}

async function fila(id: string) {
  const [f] = (await getDb().execute(
    sql`select forma_cobro, pago_estado, pago_revision from shop.orders where id = ${id}`,
  )) as unknown as { forma_cobro: string | null; pago_estado: string; pago_revision: string | null }[];
  return f;
}

async function reservar(pedidoId: string, i: IntencionCobro) {
  const r = await reservarIntento(pedidoId, "mercadopago", "tarjeta", i, { cuenta: "igz", cuentaPrevista: "igz" });
  if (!r || !("intentoId" in r)) throw new Error("no se reservó el intento");
  return r.intentoId;
}

const cobro = (cuotas: number, extra: { referencia?: string; totalPagado?: number } = {}) => ({
  proveedor: "mercadopago",
  referencia: extra.referencia ?? "ref-1",
  estado: "pagado" as const,
  detalle: "accredited",
  medio: "tarjeta",
  cuotas,
  totalPagado: extra.totalPagado ?? 1210,
  info: { tipo: "credito" as const, marca: "Visa" },
});

beforeEach(async () => {
  medios.lista = [];
  await limpiar();
  await sembrar();
});
afterAll(async () => {
  await limpiar();
  await getDb().$client.end({ timeout: 5 });
});

describe("migración 0051: orders.forma_cobro admite credito_1pago", () => {
  it("se congela credito_1pago; un valor desconocido lo rechaza el CHECK", async () => {
    const p = await crearPedido(cliente, datos({ cuotas: 1, formaCobro: "credito_1pago" }), cotizacion);
    expect((await fila(p.id)).forma_cobro).toBe("credito_1pago");
    await expect(
      getDb().execute(sql`update shop.orders set forma_cobro = 'credito_2pagos' where id = ${p.id}`),
    ).rejects.toThrow();
  });
});

describe("registrarCobro: crédito en 1 pago (red post-cobro por cuotas)", () => {
  it("credito_1pago cobrado en 1 cuota: pagado sin marca", async () => {
    const p = await crearPedido(cliente, datos({ cuotas: 1, formaCobro: "credito_1pago" }), cotizacion);
    await reservar(p.id, { cuotas: 1, totalEsperado: 1210, conInteres: false });
    await registrarCobro(p.id, cobro(1), { avisar: false });
    expect(await fila(p.id)).toMatchObject({ pago_estado: "pagado", pago_revision: null });
  });

  it("credito_1pago cobrado en 6 cuotas: pendiente + forma_distinta; el webhook repetido no cambia nada", async () => {
    const p = await crearPedido(cliente, datos({ cuotas: 1, formaCobro: "credito_1pago" }), cotizacion);
    await registrarCobro(p.id, cobro(6, { totalPagado: 1500 }), { avisar: false });
    expect(await fila(p.id)).toMatchObject({ pago_estado: "pendiente", pago_revision: "forma_distinta" });
    await registrarCobro(p.id, cobro(6, { totalPagado: 1500 }), { avisar: false });
    expect(await fila(p.id)).toMatchObject({ pago_estado: "pendiente", pago_revision: "forma_distinta" });
    const n = (await getDb().execute(sql`select count(*)::int as n from shop.pago_intentos where order_id = ${p.id}`)) as unknown as {
      n: number;
    }[];
    expect(n[0].n).toBe(1);
  });

  it("crédito en cuotas con split, pedido en 6 y cobrado en 1: pendiente + forma_distinta", async () => {
    medios.lista = [medioMP({ credito_1pago: "lista-un-pago" })];
    const p = await crearPedido(cliente, datos({ cuotas: 1, formaCobro: "credito" }), cotizacion);
    await reservar(p.id, { cuotas: 6, totalEsperado: 1210, conInteres: true });
    await registrarCobro(p.id, cobro(1), { avisar: false });
    expect(await fila(p.id)).toMatchObject({ pago_estado: "pendiente", pago_revision: "forma_distinta" });
    // Idempotente (webhook o reconciliación).
    await registrarCobro(p.id, cobro(1), { avisar: false });
    expect(await fila(p.id)).toMatchObject({ pago_estado: "pendiente", pago_revision: "forma_distinta" });
  });

  it("sin split, el mismo caso queda como siempre: pagado + cuotas_distintas", async () => {
    medios.lista = [medioMP(undefined)];
    const p = await crearPedido(cliente, datos({ cuotas: 1, formaCobro: "credito" }), cotizacion);
    await reservar(p.id, { cuotas: 6, totalEsperado: 1210, conInteres: true });
    await registrarCobro(p.id, cobro(1), { avisar: false });
    expect(await fila(p.id)).toMatchObject({ pago_estado: "pagado", pago_revision: "cuotas_distintas" });
  });

  it("crédito con split cobrado en las cuotas pedidas: pagado sin marca", async () => {
    medios.lista = [medioMP({ credito_1pago: "lista-un-pago" })];
    const p = await crearPedido(cliente, datos({ cuotas: 1, formaCobro: "credito" }), cotizacion);
    await reservar(p.id, { cuotas: 6, totalEsperado: 1210, conInteres: true });
    await registrarCobro(p.id, cobro(6, { totalPagado: 1500 }), { avisar: false });
    expect(await fila(p.id)).toMatchObject({ pago_estado: "pagado", pago_revision: null });
  });
});
