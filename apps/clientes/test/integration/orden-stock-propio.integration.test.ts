import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { getPaginaCatalogo, type FiltrosCatalogo } from "@/lib/catalog";
import type { OrdenCatalogo } from "@/lib/catalogo-url";
import { contextoDisponibilidad, contextoUnion, type ContextoDisponibilidad } from "@/lib/disponibilidad-contexto";
import { leerSucursalesDeCuenta } from "@/lib/sucursales-repo";
import type { SucursalDato } from "@/lib/sucursales";
import { assertLocalTestDb } from "./db-url";

/**
 * Orden «con stock propio primero» (change `orden-stock-propio`) contra Postgres REAL local: con las
 * sucursales de la cuenta de la tienda (`ContextoDisponibilidad.propias`), el catálogo y la búsqueda
 * ordenan (a) con stock en una propia, (b) con stock sólo en otra (o a pedido), (c) sin stock. Sin
 * propias, el orden de siempre. Lo que se muestra como stock no cambia. Datos inventados.
 *
 * Dos sucursales: `igz` (cuenta principal) y `mdp` (cuenta secundaria `mdp`). La tienda de prueba es
 * la de `mdp`.
 */

const TENANT = process.env.SHOP_TENANT_ID!; // lo fija vitest.config.mts (proyecto integration)
const CUENTA_PRINCIPAL = "00000000-0000-4000-8000-0000000000c1";
const CUENTA_MDP = "00000000-0000-4000-8000-0000000000c2";
const MOD = "00000000-0000-4000-8000-0000000000d1";

/**
 * id → [nombre, precio, stock en igz, stock en mdp]. `null` en los dos = no inventariable (sin filas
 * por sucursal, stock NULL en la vista). Los nombres empiezan igual para la búsqueda por texto.
 */
const PRODUCTOS: Record<string, [string, number, number | null, number | null]> = {
  // Sólo en la otra sucursal, el más barato y el primero por nombre: hoy sube arriba.
  otra: ["Reflector A otra", 100, 50, 0],
  propia: ["Reflector B propia", 400, 0, 5],
  ambas: ["Reflector C ambas", 300, 3, 2],
  noInv: ["Reflector D servicio", 200, null, null],
  nada: ["Reflector E sin stock", 50, 0, 0],
  aPedido: ["Reflector F a pedido", 60, 0, 0],
};

const sucursales: SucursalDato[] = [
  { slug: "igz", aceptaRetiro: true, aceptaEnvio: true, envioCiudades: [], orden: 0, activa: true, predeterminada: true },
  { slug: "mdp", aceptaRetiro: true, aceptaEnvio: true, envioCiudades: [], orden: 1, activa: true, predeterminada: false },
];

/** El contexto del catálogo (`dispCatalogo`): la unión de las activas, con las propias de la cuenta. */
const catalogo = (propias?: string[]): ContextoDisponibilidad =>
  contextoUnion(contextoDisponibilidad({ zona: null, sucursales, propias })!);

async function limpiar() {
  assertLocalTestDb(process.env.DATABASE_URL || "");
  await getDb().transaction(async (tx) => {
    await tx.execute(sql`set local client_min_messages = warning`);
    await tx.execute(sql`truncate table public.tenants restart identity cascade`);
  });
}

async function sembrar() {
  const db = getDb();
  await db.execute(
    sql`insert into public.tenants (id, name, logo_path, resend_from) values (${TENANT}, 'Tenant de Test', '/logos/test.svg', 'test@cliente.example')`,
  );
  await db.execute(
    sql`insert into public.alegra_cuentas (id, tenant_id, slug, nombre, principal) values
        (${CUENTA_PRINCIPAL}, ${TENANT}, 'principal', 'Principal', true),
        (${CUENTA_MDP}, ${TENANT}, 'mdp', 'Secundaria', false)`,
  );
  await db.execute(
    sql`insert into public.sucursales (tenant_id, slug, nombre, orden, predeterminada, cuenta_alegra_id) values
        (${TENANT}, 'igz', 'Sucursal uno', 0, true, ${CUENTA_PRINCIPAL}),
        (${TENANT}, 'mdp', 'Sucursal dos', 1, false, ${CUENTA_MDP}),
        (${TENANT}, 'sin-cuenta', 'Sucursal sin cuenta', 2, false, null)`,
  );
  await db.execute(
    sql`insert into public.modalidades_sin_stock (id, tenant_id, nombre, texto, plazo_dias, flujo)
        values (${MOD}, ${TENANT}, 'Modalidad 48 h', 'Modalidad 48 h', 2, 'en_linea')`,
  );
  for (const [id, [nombre, precio, igz, mdp]] of Object.entries(PRODUCTOS)) {
    const inventariable = igz !== null;
    await db.execute(
      sql`insert into public.catalog_products (tenant_id, alegra_id, name, stock, status, alegra_status, precios_online)
          values (${TENANT}, ${id}, ${nombre}, ${inventariable ? (igz ?? 0) + (mdp ?? 0) : null}, 'active', 'active',
                  ${JSON.stringify([{ price: precio, main: true }])}::jsonb)`,
    );
    await db.execute(
      sql`insert into public.catalog_overlay (tenant_id, alegra_id, visible, fotos, modalidad_sin_stock_id)
          values (${TENANT}, ${id}, true, ${JSON.stringify([{ key: "foto/x.webp", w: 800 }])}::jsonb,
                  ${id === "aPedido" ? MOD : null})`,
    );
    if (!inventariable) continue;
    await db.execute(
      sql`insert into public.catalog_stock_sucursal (tenant_id, sucursal, alegra_id, stock, origen) values
          (${TENANT}, 'igz', ${id}, ${igz}, 'manual'), (${TENANT}, 'mdp', ${id}, ${mdp}, 'manual')`,
    );
  }
}

const ids = async (orden: OrdenCatalogo, disp: ContextoDisponibilidad, filtros: FiltrosCatalogo = {}) =>
  (await getPaginaCatalogo("principal", { soloVisibles: false, orden, filtros, disp })).productos.map((p) => p.id);

const BUSQUEDA_PLAN: FiltrosCatalogo = {
  texto: {
    q: "reflector",
    plan: { consulta: "reflector", blandos: { categorias: [], atributos: [], terminos: [{ texto: "reflector", peso: 1 }] } },
  },
};

describe("orden con stock en las sucursales de la tienda primero", () => {
  beforeAll(async () => {
    await limpiar();
    await sembrar();
  });
  afterAll(async () => {
    await limpiar();
    await getDb().$client.end({ timeout: 5 });
  });

  it("la vista 0115 da las sucursales de cada cuenta (sin cuenta asignada: ninguna)", async () => {
    expect(await leerSucursalesDeCuenta("mdp")).toEqual(["mdp"]);
    expect(await leerSucursalesDeCuenta("principal")).toEqual(["igz"]);
    expect(await leerSucursalesDeCuenta("otra-cuenta")).toEqual([]);
  });

  it("sin propias, el orden de siempre: con stock en cualquier sucursal primero", async () => {
    expect(await ids("nombre", catalogo())).toEqual(["otra", "propia", "ambas", "noInv", "aPedido", "nada"]);
    expect(await ids("precio-asc", catalogo())).toEqual(["aPedido", "otra", "noInv", "ambas", "propia", "nada"]);
  });

  it("con propias: (a) stock propio o no inventariable, (b) sólo en otra o a pedido, (c) sin stock; dentro, el orden elegido", async () => {
    const mdp = catalogo(["mdp"]);
    expect(await ids("nombre", mdp)).toEqual(["propia", "ambas", "noInv", "otra", "aPedido", "nada"]);
    expect(await ids("precio-asc", mdp)).toEqual(["noInv", "ambas", "propia", "aPedido", "otra", "nada"]);
    expect(await ids("precio-desc", mdp)).toEqual(["propia", "ambas", "noInv", "otra", "aPedido", "nada"]);
  });

  it("la otra tienda ve el orden al revés con el mismo catálogo", async () => {
    expect(await ids("nombre", catalogo(["igz"]))).toEqual(["otra", "ambas", "noInv", "propia", "aPedido", "nada"]);
  });

  it("destacados: el nivel manda sobre los escalones automáticos", async () => {
    const r = await ids("destacados", catalogo(["mdp"]));
    expect(r.slice(0, 3).sort()).toEqual(["ambas", "noInv", "propia"]);
    expect(r.slice(3, 5).sort()).toEqual(["aPedido", "otra"]);
    expect(r[5]).toBe("nada");
  });

  it("«Solo con stock»: quedan (a) y (b), en ese orden", async () => {
    const r = await ids("nombre", catalogo(["mdp"]), { soloStock: true });
    expect(r).toEqual(["propia", "ambas", "noInv", "otra", "aPedido"]);
  });

  it("búsqueda por texto sin plan y con plan: el stock propio va antes", async () => {
    const sinPlan = await ids("relevancia", catalogo(["mdp"]), { texto: { q: "reflector" } });
    expect(sinPlan.slice(0, 3).sort()).toEqual(["ambas", "noInv", "propia"]);
    expect(sinPlan.at(-1)).toBe("nada");
    const conPlan = await ids("relevancia", catalogo(["mdp"]), BUSQUEDA_PLAN);
    expect(conPlan.slice(0, 3).sort()).toEqual(["ambas", "noInv", "propia"]);
    expect(conPlan.slice(3, 5).sort()).toEqual(["aPedido", "otra"]);
    expect(conPlan.at(-1)).toBe("nada");
    // Sin propias, la búsqueda con plan pone «otra» (más stock) entre los primeros, como hoy.
    expect((await ids("relevancia", catalogo(), BUSQUEDA_PLAN)).slice(0, 5)).toContain("otra");
  });

  it("filtro «Con stock en» un local de otra cuenta: ninguna propia cuenta ahí y el orden es el de siempre", async () => {
    const retiroIgz = contextoDisponibilidad({ zona: null, sucursales, modalidad: "retiro", local: "igz", propias: ["mdp"] })!;
    const sinPropias = contextoDisponibilidad({ zona: null, sucursales, modalidad: "retiro", local: "igz" })!;
    expect(await ids("nombre", retiroIgz)).toEqual(await ids("nombre", sinPropias));
  });

  it("no cambia lo que se muestra como stock ni el filtro", async () => {
    const pagina = (disp: ContextoDisponibilidad) =>
      getPaginaCatalogo("principal", { soloVisibles: false, orden: "nombre", disp });
    const porId = (r: Awaited<ReturnType<typeof pagina>>) =>
      Object.fromEntries(r.productos.map((p) => [p.id, [p.stock, p.stockQty, p.ventaSinStock?.texto ?? null]]));
    const antes = await pagina(catalogo());
    const despues = await pagina(catalogo(["mdp"]));
    expect(porId(despues)).toEqual(porId(antes));
    expect(despues.total).toBe(antes.total);
  });
});
