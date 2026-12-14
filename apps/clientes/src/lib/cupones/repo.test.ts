import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";

/**
 * `canjeSigueVigenteEnTx` (change `pedidos-abandonados`): al retomar el cobro de un pedido que dejó de
 * reservar, su canje sigue valiendo si nadie más usó el código mientras tanto. Mismos locks que
 * `reservarCanjeEnTx`; el propio pedido no cuenta; no vuelve a mirar «sólo primera compra».
 */
vi.mock("../tenant", () => ({ shopTenantId: () => "tenant-ejemplo" }));

import { canjeSigueVigenteEnTx } from "./repo";

const dialecto = new PgDialect();
const PEDIDO = "00000000-0000-4000-8000-000000000001";

type Canje = { codigo: string; promo: string; clerk: string | null; email: string | null; tipo: string | null; limite: number | null };
let canje: Canje | null;
let usado = false;
let vivos = 0;
const consultas: { sql: string; params: unknown[] }[] = [];
const tx = {
  execute: vi.fn(async (q: SQL) => {
    const c = dialecto.sqlToQuery(q);
    consultas.push(c);
    if (c.sql.includes("from shop.cupon_canjes k\n    left join public.cupones_shop")) return canje ? [canje] : [];
    if (c.sql.includes("pg_advisory_xact_lock")) return [];
    if (c.sql.includes("select exists")) return [{ si: usado }];
    if (c.sql.includes("count(*)")) return [{ n: vivos }];
    throw new Error(`consulta inesperada: ${c.sql}`);
  }),
};
const vigente = () => canjeSigueVigenteEnTx(tx as never, PEDIDO);

beforeEach(() => {
  consultas.length = 0;
  tx.execute.mockClear();
  canje = { codigo: "c-1", promo: "p-1", clerk: "user_1", email: "Ana@Cliente.example", tipo: "unicos", limite: null };
  usado = false;
  vivos = 0;
});

describe("canjeSigueVigenteEnTx", () => {
  it("pedido sin cupón: vigente, sin locks", async () => {
    canje = null;
    expect(await vigente()).toBe(true);
    expect(consultas).toHaveLength(1);
  });

  it("código único sin otro canje vivo: vigente", async () => {
    expect(await vigente()).toBe(true);
  });

  it("código único que otro pedido vivo canjeó: no vigente (excluye al propio pedido)", async () => {
    usado = true;
    expect(await vigente()).toBe(false);
    const q = consultas.find((c) => c.sql.includes("select exists"))!;
    expect(q.sql).toContain("k.codigo_id =");
    expect(q.sql).toContain("o.id <>");
    expect(q.params).toContain(PEDIDO);
  });

  it("promoción agotada (vivos sin éste ≥ límite): no vigente", async () => {
    canje = { ...canje!, limite: 3 };
    vivos = 3;
    expect(await vigente()).toBe(false);
    vivos = 2;
    expect(await vigente()).toBe(true);
  });

  it("toma los locks de código, promoción y usuario, en un solo statement ordenado", async () => {
    await vigente();
    const lock = consultas.find((c) => c.sql.includes("pg_advisory_xact_lock"))!;
    expect(lock.sql).toContain("order by k");
    expect(lock.params).toEqual([
      "shop-cupon-codigo:tenant-ejemplo:c-1",
      "shop-cupon-promo:tenant-ejemplo:p-1",
      "shop-cupon-usuario:tenant-ejemplo:user_1",
    ]);
  });

  it("invitado (sin cuenta): lock por email normalizado", async () => {
    canje = { ...canje!, clerk: null };
    await vigente();
    const lock = consultas.find((c) => c.sql.includes("pg_advisory_xact_lock"))!;
    expect(lock.params).toContain("shop-cupon-email:tenant-ejemplo:ana@cliente.example");
  });

  it("promoción genérica: «usado» es otro canje vivo de la promoción de la misma persona", async () => {
    canje = { ...canje!, tipo: "generica" };
    usado = true;
    expect(await vigente()).toBe(false);
    const q = consultas.find((c) => c.sql.includes("select exists"))!;
    expect(q.sql).toContain("k.promocion_id =");
    expect(q.sql).toContain("k.clerk_user_id =");
  });

  it("no vuelve a mirar «sólo primera compra»", async () => {
    await vigente();
    expect(consultas.some((c) => c.sql.includes("solo_primera_compra"))).toBe(false);
  });
});
