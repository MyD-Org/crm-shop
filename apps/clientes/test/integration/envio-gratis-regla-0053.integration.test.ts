import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { orders } from "@/db/schema";
import { assertLocalTestDb } from "./db-url";

/**
 * Migración 0053 (change `envio-gratis-por-zona`) contra Postgres REAL (local, datos inventados): la columna
 * `orders.envio_gratis_regla` existe, es nullable y sin default, y el CHECK sólo admite NULL o un objeto.
 */

const TENANT = process.env.SHOP_TENANT_ID!;
type Fila = Record<string, unknown>;
const q = async (c: ReturnType<typeof sql>) => (await getDb().execute(c)) as unknown as Fila[];

async function limpiar() {
  assertLocalTestDb(process.env.DATABASE_URL || "");
  await getDb().transaction(async (tx) => {
    await tx.execute(sql`set local client_min_messages = warning`);
    await tx.execute(sql`truncate table public.tenants, shop.order_items, shop.orders restart identity cascade`);
  });
}

const pedido = (regla: string | null) =>
  getDb().execute(sql`
    insert into shop.orders (tenant_id, cliente_email, contacto_nombre, contacto_telefono, entrega_tipo,
                             pago_metodo, subtotal, iva, total, estado, pago_estado, envio_gratis, envio_gratis_regla)
    values (${TENANT}, 'comprador@cliente.example', 'Comprador', '1100000000', 'envio', 'transferencia',
            100, 21, 121, 'pendiente', 'pendiente', true, ${regla}::jsonb)
    returning id`);

describe("0053 regla de envío gratis congelada", () => {
  beforeEach(limpiar);
  afterAll(limpiar);

  it("la columna existe, nullable y sin default", async () => {
    const [f] = await q(sql`
      select is_nullable, column_default, data_type from information_schema.columns
      where table_schema = 'shop' and table_name = 'orders' and column_name = 'envio_gratis_regla'`);
    expect(f).toEqual({ is_nullable: "YES", column_default: null, data_type: "jsonb" });
  });

  it("admite NULL y un objeto; rechaza un array o un escalar", async () => {
    await expect(pedido(null)).resolves.toBeDefined();
    const snap = { v: 1, id: "r-mdp", nombre: "Mar del Plata", alcance: "localidad", destino: "Mar del Plata", minimo: 82644.63 };
    const [creado] = (await pedido(JSON.stringify(snap))) as unknown as { id: string }[];
    const [leido] = await getDb().select({ regla: orders.envioGratisRegla }).from(orders).where(eq(orders.id, creado.id));
    expect(leido.regla).toEqual(snap);
    await expect(pedido("[1]")).rejects.toThrow();
    await expect(pedido('"x"')).rejects.toThrow();
  });
});
