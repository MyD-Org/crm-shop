import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { crearPedido, type DatosCliente, type DatosPedido } from "@/lib/pedidos";
import type { Cotizacion, LineaCotizada } from "@/lib/cotizacion";
import { leerAlcanceTienda, leerSucursalesYZonas } from "@/lib/sucursales-repo";
import { leerDatosCuentas } from "@/lib/pagos/cuentas-sucursales";
import { assertLocalTestDb } from "./db-url";

/**
 * Sucursales propias por tienda (change `tiendas-separadas`, S1) contra Postgres REAL local: la vista
 * `tiendas_shop` (0117 del CRM) y `sucursales_cuenta_shop` (0115) recortan sucursales y zonas a la
 * cuenta de la tienda; sin la vista, todo sigue como antes y el pedido se crea igual. Datos inventados.
 *
 * Dos sucursales: `igz` (cuenta principal, predeterminada) y `mdp` (cuenta `mdp`). Misiones tiene
 * zona -> igz con factura igz.
 */

const TENANT = process.env.SHOP_TENANT_ID!;
const CUENTA_PRINCIPAL = "00000000-0000-4000-8000-0000000000e1";
const CUENTA_MDP = "00000000-0000-4000-8000-0000000000e2";

const cliente: DatosCliente = { clerkUserId: "user_1", email: "cliente@cliente.example" };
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
const cotizacion: Cotizacion = {
  lineas: [linea],
  subtotal: 1000,
  iva: 210,
  costoEnvio: 0,
  total: 1210,
  hayProblemas: false,
  listaPrivada: false,
  flujo: "normal",
};
const envioMisiones: DatosPedido = {
  contactoNombre: "Cliente de Prueba",
  contactoTelefono: "1100000000",
  entregaTipo: "envio",
  entregaCiudad: "Puerto Iguazú",
  entregaDireccion: "Calle Ejemplo 123",
  pagoMetodo: "transferencia",
  sucursalEntrada: { entregaTipo: "envio", provincia: "Misiones", ciudad: "Puerto Iguazú" },
};

async function limpiar() {
  assertLocalTestDb(process.env.DATABASE_URL || "");
  await getDb().transaction(async (tx) => {
    await tx.execute(sql`set local client_min_messages = warning`);
    await tx.execute(
      sql`truncate table public.tenants, shop.order_items, shop.orders, shop.carts, shop.pago_intentos restart identity cascade`,
    );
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
        (${TENANT}, 'mdp', 'Sucursal dos', 1, false, ${CUENTA_MDP})`,
  );
  await db.execute(
    sql`insert into public.zonas (tenant_id, provincia_clave, provincia, sucursal, factura_sucursal)
        values (${TENANT}, 'misiones', 'Misiones', 'igz', 'igz')`,
  );
  await db.execute(
    sql`insert into public.catalog_products (tenant_id, alegra_id, name, stock, status) values (${TENANT}, 'item-1', 'Producto 1', 10, 'active')`,
  );
}

/** Enciende o apaga el interruptor de una cuenta (lo que hace el CRM desde Sucursales). */
async function interruptor(cuentaId: string, valor: boolean) {
  await getDb().execute(
    sql`insert into public.precios_fuente_cuenta (tenant_id, cuenta_id, stock_solo_propio) values (${TENANT}, ${cuentaId}, ${valor})
        on conflict (tenant_id, cuenta_id) do update set stock_solo_propio = excluded.stock_solo_propio`,
  );
}

/** Corre `fn` con la vista `tiendas_shop` ausente (renombrada) y la restaura siempre. */
async function sinVista<T>(fn: () => Promise<T>): Promise<T> {
  await getDb().execute(sql`alter view public.tiendas_shop rename to tiendas_shop_oculta`);
  try {
    return await fn();
  } finally {
    await getDb().execute(sql`alter view public.tiendas_shop_oculta rename to tiendas_shop`);
  }
}

beforeEach(async () => {
  await limpiar();
  await sembrar();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
afterAll(async () => {
  await limpiar();
  await getDb().$client.end({ timeout: 5 });
});

describe("leerAlcanceTienda contra la vista", () => {
  it("la principal sin fila está apagada; mdp encendida trae sus sucursales", async () => {
    expect(await leerAlcanceTienda("principal")).toEqual({ activo: false, propias: [] });
    await interruptor(CUENTA_MDP, true);
    expect(await leerAlcanceTienda("mdp")).toEqual({ activo: true, propias: ["mdp"] });
    expect(await leerAlcanceTienda("otra-cuenta")).toEqual({ activo: false, propias: [] });
  });

  it("sin la vista: null y log, sin tirar", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await sinVista(() => leerAlcanceTienda("mdp"))).toBeNull();
    expect(error).toHaveBeenCalled();
  });
});

describe("leerSucursalesYZonas recortado", () => {
  it("apagado: lo de siempre (deploy inerte)", async () => {
    const sinRecorte = await leerSucursalesYZonas(undefined, { cuenta: null });
    expect(await leerSucursalesYZonas(undefined, { cuenta: "mdp" })).toEqual(sinRecorte);
  });

  it("encendido en mdp: igz inactiva, mdp predeterminada, zona de Misiones fuera", async () => {
    await interruptor(CUENTA_MDP, true);
    const r = await leerSucursalesYZonas(undefined, { cuenta: "mdp" });
    expect(r.sucursales.map((s) => [s.slug, s.activa, s.predeterminada]).sort()).toEqual([
      ["igz", false, false],
      ["mdp", true, true],
    ]);
    expect(r.zonas).toEqual([]);
    // La principal no está encendida: sigue viendo todo.
    expect((await leerSucursalesYZonas(undefined, { cuenta: "principal" })).zonas).toHaveLength(1);
  });

  it("en una transacción sin la vista: no recorta y la transacción sigue viva (savepoint)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await interruptor(CUENTA_MDP, true);
    await sinVista(() =>
      getDb().transaction(async (tx) => {
        const r = await leerSucursalesYZonas(tx, { cuenta: "mdp" });
        expect(r.sucursales.every((s) => s.activa)).toBe(true);
        const [fila] = (await tx.execute(sql`select 1 as uno`)) as unknown as { uno: number }[];
        expect(fila.uno).toBe(1);
      }),
    );
  });
});

describe("crearPedido con stock_solo_propio", () => {
  const sucursalDe = async (id: string) => {
    const [f] = (await getDb().execute(
      sql`select sucursal, sucursal_regla from shop.orders where id = ${id}`,
    )) as unknown as { sucursal: string | null; sucursal_regla: { facturaSucursal: string | null; motivo: string } | null }[];
    return f;
  };

  it("tienda mdp encendida: envío a Misiones lo asigna a mdp, sin factura de igz", async () => {
    vi.stubEnv("SHOP_CUENTA_ALEGRA", "mdp");
    await interruptor(CUENTA_MDP, true);
    const p = await crearPedido(cliente, envioMisiones, cotizacion);
    const f = await sucursalDe(p.id);
    expect(f.sucursal).toBe("mdp");
    expect(f.sucursal_regla).toMatchObject({ motivo: "predeterminada", facturaSucursal: null });
  });

  it("tienda mdp apagada: Misiones sale de igz con factura igz, como siempre", async () => {
    vi.stubEnv("SHOP_CUENTA_ALEGRA", "mdp");
    const p = await crearPedido(cliente, envioMisiones, cotizacion);
    expect(await sucursalDe(p.id)).toMatchObject({ sucursal: "igz", sucursal_regla: { motivo: "zona", facturaSucursal: "igz" } });
  });

  it("sin la vista (0117 sin aplicar): el pedido se crea sin recorte", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("SHOP_CUENTA_ALEGRA", "mdp");
    await interruptor(CUENTA_MDP, true);
    const p = await sinVista(() => crearPedido(cliente, envioMisiones, cotizacion));
    expect((await sucursalDe(p.id)).sucursal).toBe("igz");
  });
});

describe("cuentas de cobro recortadas", () => {
  it("tienda mdp encendida: la predeterminada del cobro es mdp; apagada, igz", async () => {
    vi.stubEnv("SHOP_CUENTA_ALEGRA", "mdp");
    expect((await leerDatosCuentas()).predeterminada).toBe("igz");
    await interruptor(CUENTA_MDP, true);
    expect(await leerDatosCuentas()).toEqual({ predeterminada: "mdp", slugs: ["mdp"] });
  });
});
