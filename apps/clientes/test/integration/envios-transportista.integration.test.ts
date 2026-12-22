import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { cotizar } from "@/lib/cotizacion";
import { crearPedido, type DatosCliente, type DatosPedido } from "@/lib/pedidos";
import { EnvioCambioError } from "@/lib/envio-snapshot";
import type { TransporteElegido } from "@/lib/envios/opciones";
import { tarifasDePrueba } from "@/test/envio-transportista";
import { assertLocalTestDb } from "./db-url";

/**
 * Pedido con transportista (change `envios-multiproveedor`) contra Postgres REAL (local, datos inventados): el
 * detalle v2 y los datos de entrega quedan congelados y la sucursal que despacha se verifica al asignar stock.
 */

const TENANT = process.env.SHOP_TENANT_ID!;
const GENERAL = "00000000-0000-4000-8000-0000000000a1";
const cliente: DatosCliente = { clerkUserId: "user_ana", email: "ana@cliente.example" };
const base: DatosPedido = {
  contactoNombre: "Cliente",
  contactoTelefono: "1100000000",
  entregaTipo: "envio",
  entregaCiudad: "Ciudad Ejemplo",
  entregaDireccion: "Calle Ejemplo 123",
  pagoMetodo: "transferencia",
};

const t = tarifasDePrueba();
const envioTransporte: TransporteElegido = {
  metodoId: t.transportista.metodoId,
  slug: t.transportista.slug,
  proveedor: t.transportista.proveedor,
  cuenta: "mdp",
  servicio: "CP",
  entrega: "domicilio",
  nombre: "Correo Argentino Clásico",
  tarifa: 12_000,
  precio: 12_000,
  diasMin: 2,
  diasMax: 5,
  sucursal: null,
  bulto: t.bulto,
  alegra: t.transportista.alegra,
};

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
  const precio = JSON.stringify([{ idPriceList: GENERAL, name: "General", price: 1000, main: true }]);
  await db.execute(sql`insert into public.catalog_products (tenant_id, alegra_id, name, stock, status, alegra_status, iva_porcentaje, precios_online)
                       values (${TENANT}, 'N1', 'Normal', 50, 'active', 'active', 21, ${precio}::jsonb)`);
  await db.execute(sql`insert into public.sucursales (tenant_id, slug, nombre, predeterminada, orden)
                       values (${TENANT}, 'mdp', 'Mar del Plata', true, 1), (${TENANT}, 'igz', 'Iguazú', false, 2)`);
  await db.execute(sql`insert into public.zonas (tenant_id, provincia_clave, provincia, sucursal)
                       values (${TENANT}, 'buenosaires', 'Buenos Aires', 'mdp'), (${TENANT}, 'misiones', 'Misiones', 'igz')`);
}

const cotizacionConEnvio = (costo: number) =>
  cotizar([{ id: "N1", qty: 1 }], { costoEnvioPara: () => costo });

type Fila = Record<string, unknown>;
const pedidoDe = async (id: string) =>
  ((await getDb().execute(sql`select * from shop.orders where id = ${id}`)) as unknown as Fila[])[0];

beforeEach(async () => {
  await limpiar();
  await sembrar();
});
afterAll(async () => {
  await limpiar();
  await getDb().$client.end({ timeout: 5 });
});

describe("crearPedido con transportista", () => {
  it("congela el detalle v2 y los datos de entrega; zona y fechas quedan NULL", async () => {
    const { id } = await crearPedido(
      cliente,
      { ...base, envioTransporte, entregaCp: "2000", entregaProvincia: "Santa Fe", entregaPiso: "2", entregaDepto: "" },
      await cotizacionConEnvio(12_000),
    );
    const o = await pedidoDe(id);
    expect(Number(o.costo_envio)).toBe(12_000);
    expect(o).toMatchObject({
      envio_metodo: "correo-argentino-mdp",
      envio_zona: null,
      envio_entrega_estimada: null,
      entrega_cp: "2000",
      entrega_provincia: "Santa Fe",
      entrega_piso: "2",
      entrega_depto: null,
    });
    expect(o.envio_detalle).toMatchObject({ v: 2, tipo: "transportista", proveedor: "correo-argentino", cuenta: "mdp", precio: 12_000, medioOnline: false });
  });

  it("si despacha otra sucursal que la que cotizó, EnvioCambioError y no se crea nada", async () => {
    const datos: DatosPedido = {
      ...base,
      envioTransporte: { ...envioTransporte, cuenta: "igz" },
      sucursalEntrada: { entregaTipo: "envio", provincia: "buenosaires", ciudad: "Ciudad Ejemplo", sucursalRetiro: null },
    };
    await expect(crearPedido(cliente, datos, await cotizacionConEnvio(12_000))).rejects.toBeInstanceOf(EnvioCambioError);
    expect(((await getDb().execute(sql`select 1 from shop.orders`)) as unknown as Fila[]).length).toBe(0);
  });
});

describe("shop.envios", () => {
  const insertar = (orderId: string, ref: string, estado = "cargado") =>
    getDb().execute(sql`insert into shop.envios (tenant_id, order_id, intento, proveedor, cuenta, referencia, estado, datos)
                        values (${TENANT}, ${orderId}, ${Number(ref.slice(-1))}, 'correo-argentino', 'mdp', ${ref}, ${estado}, '{}'::jsonb)`);

  it("un solo envío vivo por pedido; uno reemplazado no estorba", async () => {
    const { id } = await crearPedido(cliente, { ...base, envioTransporte }, await cotizacionConEnvio(12_000));
    await insertar(id, "A-1", "reemplazado");
    await insertar(id, "A-2");
    await expect(insertar(id, "A-3")).rejects.toThrow();
  });
});
