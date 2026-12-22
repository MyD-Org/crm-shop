import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { ErrorTransportista } from "@/lib/envios/tipos";

/**
 * Cargar un envío y seguirlo (change `envios-multiproveedor`) contra Postgres REAL (local, datos inventados) y un
 * transportista simulado: reserva única, reintentos con la misma referencia, reemplazo y número de seguimiento.
 */
const crearEnvio = vi.fn();
const seguimiento = vi.fn();
const configurado = vi.fn(() => true);
vi.mock("@/lib/envios/index", () => ({
  proveedorEnvio: () => ({ configurado, crearEnvio, seguimiento }),
  limitesProveedorEnvio: () => ({ pesoMaxG: 50_000, ladoMaxCm: 200, sumaLadosMaxCm: 300 }),
  urlSeguimiento: () => "https://transportista.example/seguir",
}));

import { getDb } from "@/db";
import { anotarTracking, despacharEnvio, type AccionEnvio } from "@/lib/envios/despacho";
import { consultarSeguimientos, seguimientoDePedido } from "@/lib/envios/seguimiento";
import { assertLocalTestDb } from "./db-url";

const TENANT = process.env.SHOP_TENANT_ID!;
const ORDEN = "00000000-0000-4000-8000-0000000000f1";
const DETALLE = { v: 2, tipo: "transportista", proveedor: "correo-argentino", cuenta: "mdp", servicio: "CP", entrega: "domicilio", sucursal: null };
const cuerpo = {
  destinatario: { nombre: "Nombre Ejemplo", telefono: "2230000000", email: "comprador@cliente.example" },
  direccion: { calle: "Calle Ejemplo", altura: "123", piso: "", depto: "", ciudad: "Rosario", provincia: "santafe", cp: "S2000ABC" },
  bulto: { pesoG: 1200, altoCm: 20, anchoCm: 20, largoCm: 30 },
  valorDeclarado: 1210,
};
const pedir = (accion: AccionEnvio, c: unknown = cuerpo, ahora?: Date) => despacharEnvio({ pedidoId: ORDEN, accion, cuerpo: c, operador: "Operador", ahora });
type Fila = Record<string, unknown>;
const filas = async () => (await getDb().execute(sql`select * from shop.envios order by intento`)) as unknown as Fila[];
const estadoPedido = (estado: string) => getDb().execute(sql`update shop.orders set estado = ${estado} where id = ${ORDEN}`);

async function limpiar() {
  assertLocalTestDb(process.env.DATABASE_URL || "");
  await getDb().transaction(async (tx) => {
    await tx.execute(sql`set local client_min_messages = warning`);
    await tx.execute(sql`truncate table public.tenants, shop.order_items, shop.orders restart identity cascade`);
  });
}
beforeEach(async () => {
  await limpiar();
  crearEnvio.mockReset().mockResolvedValue({ tracking: null });
  seguimiento.mockReset();
  configurado.mockReturnValue(true);
  const db = getDb();
  await db.execute(sql`insert into public.tenants (id, name, logo_path, resend_from) values (${TENANT}, 'Tenant de Test', '/logos/test.svg', 'test@cliente.example')`);
  await db.execute(sql`insert into shop.orders (id, tenant_id, estado, contacto_nombre, contacto_telefono, entrega_tipo, pago_metodo, subtotal, iva, total, envio_detalle)
                       values (${ORDEN}, ${TENANT}, 'confirmado', 'Nombre Ejemplo', '1', 'envio', 'transferencia', 1000, 210, 1210, ${JSON.stringify(DETALLE)}::jsonb)`);
});
afterAll(async () => {
  await limpiar();
  await getDb().$client.end({ timeout: 5 });
});

describe("despacharEnvio", () => {
  it("carga con los datos del operador y el servicio del pedido", async () => {
    const r = await pedir("cargar");
    expect(r).toMatchObject({ ok: true, estado: "cargado", error: null });
    const [f] = await filas();
    expect(f).toMatchObject({ estado: "cargado", intento: 1, cargado_por: "Operador", cuenta: "mdp" });
    expect(f.referencia).toMatch(/^PED-\d{8}$/);
    expect(crearEnvio).toHaveBeenCalledWith(expect.objectContaining({ servicio: "CP", referencia: f.referencia, direccion: expect.objectContaining({ cp: "2000" }) }));
  });

  it("dos a la vez: una sola llamada al transportista", async () => {
    const rs = await Promise.all([pedir("cargar"), pedir("cargar")]);
    expect(rs.filter((r) => r.ok)).toHaveLength(1);
    expect(crearEnvio).toHaveBeenCalledTimes(1);
    expect(await filas()).toHaveLength(1);
  });

  it("rechazo: se corrige y se reintenta con la misma referencia", async () => {
    crearEnvio.mockRejectedValueOnce(new ErrorTransportista("rechazo", "Peso no válido"));
    expect(await pedir("cargar")).toMatchObject({ ok: true, estado: "error", error: "Peso no válido" });
    expect(await pedir("reintentar", { ...cuerpo, bulto: { ...cuerpo.bulto, pesoG: 900 } })).toMatchObject({ estado: "cargado" });
    const [a, b] = crearEnvio.mock.calls.map(([x]) => x);
    expect(b.referencia).toBe(a.referencia);
    expect(b.bulto.pesoG).toBe(900);
  });

  it("sin respuesta: repite los datos guardados aunque manden otros, y «duplicado» confirma que había entrado", async () => {
    crearEnvio.mockRejectedValueOnce(new ErrorTransportista("sin_respuesta", "x")).mockRejectedValueOnce(new ErrorTransportista("duplicado", "ya"));
    expect(await pedir("cargar")).toMatchObject({ estado: "sin_confirmar" });
    expect(await pedir("cargar")).toMatchObject({ ok: false, status: 409 });
    expect(await pedir("reintentar", { ...cuerpo, bulto: { ...cuerpo.bulto, pesoG: 1 } })).toMatchObject({ estado: "cargado", error: null });
    expect(crearEnvio.mock.calls[1][0]).toEqual(crearEnvio.mock.calls[0][0]);
  });

  it("«duplicado» en la primera carga es un error: ese número lo usó otro envío", async () => {
    crearEnvio.mockRejectedValueOnce(new ErrorTransportista("duplicado", "ya fue importada"));
    expect(await pedir("cargar")).toMatchObject({ estado: "error" });
  });

  it("al repetir, un rechazo cualquiera no afirma que la primera no entró", async () => {
    crearEnvio.mockRejectedValueOnce(new ErrorTransportista("sin_respuesta", "x")).mockRejectedValueOnce(new ErrorTransportista("rechazo", "Demasiados pedidos"));
    await pedir("cargar");
    expect(await pedir("reintentar")).toMatchObject({ estado: "sin_confirmar" });
    crearEnvio.mockRejectedValueOnce(new ErrorTransportista("duplicado", "ya fue importada"));
    expect(await pedir("reintentar")).toMatchObject({ estado: "cargado" });
  });

  it.each(["duplicado", "sin_respuesta"] as const)("salida de «%s»: volver a cargar con otra referencia", async (motivo) => {
    crearEnvio.mockRejectedValueOnce(new ErrorTransportista(motivo, "x"));
    await pedir("cargar");
    const [{ referencia }] = await filas();
    expect(await pedir("reemplazar", { ...cuerpo, referencia })).toMatchObject({ estado: "cargado", referencia: `${referencia}-2` });
  });

  it("un pedido bonificado al 100 % declara 0 y se despacha; un valor negativo o ausente no", async () => {
    expect(await pedir("cargar", { ...cuerpo, valorDeclarado: -1 })).toMatchObject({ status: 400, campo: "valorDeclarado" });
    expect(await pedir("cargar", { ...cuerpo, valorDeclarado: undefined })).toMatchObject({ status: 400, campo: "valorDeclarado" });
    expect(await pedir("cargar", { ...cuerpo, valorDeclarado: 0 })).toMatchObject({ estado: "cargado" });
  });

  it("una carga colgada se puede repetir recién a los dos minutos", async () => {
    await pedir("cargar");
    await getDb().execute(sql`update shop.envios set estado = 'cargando'`);
    expect(await pedir("reintentar")).toMatchObject({ ok: false, motivo: "en_curso" });
    expect(await pedir("reintentar", {}, new Date(Date.now() + 3 * 60_000))).toMatchObject({ ok: true });
  });

  it("reemplazar: marca el anterior y usa una referencia nueva", async () => {
    await pedir("cargar");
    const [{ referencia }] = await filas();
    expect(await pedir("reemplazar", { ...cuerpo, referencia })).toMatchObject({ estado: "cargado" });
    // Otra pestaña que todavía ve el primero no reemplaza al segundo.
    expect(await pedir("reemplazar", { ...cuerpo, referencia })).toMatchObject({ status: 409, motivo: "cambio" });
    expect(crearEnvio).toHaveBeenCalledTimes(2);
    const fs = await filas();
    expect(fs.map((f) => f.estado)).toEqual(["reemplazado", "cargado"]);
    expect(fs[1].referencia).toBe(`${fs[0].referencia}-2`);
  });

  it("no llama al transportista si el pedido no se puede despachar", async () => {
    expect(await pedir("cargar", { ...cuerpo, direccion: { ...cuerpo.direccion, altura: "" } })).toMatchObject({ status: 400, campo: "altura" });
    expect(await pedir("cargar", { ...cuerpo, direccion: { ...cuerpo.direccion, depto: "FONDO" } })).toMatchObject({ status: 400, campo: "depto" });
    expect(await pedir("reemplazar")).toMatchObject({ status: 409 });
    configurado.mockReturnValue(false);
    expect(await pedir("cargar")).toMatchObject({ motivo: "sin_credenciales" });
    configurado.mockReturnValue(true);
    await estadoPedido("pendiente");
    expect(await pedir("cargar")).toMatchObject({ motivo: "estado" });
    await getDb().execute(sql`update shop.orders set tenant_id = 'otro' where id = ${ORDEN}`).catch(() => {});
    expect(crearEnvio).not.toHaveBeenCalled();
  });
});

describe("número de seguimiento", () => {
  it("avisa una sola vez; corregirlo borra los eventos del anterior", async () => {
    expect(await anotarTracking(ORDEN, "ABC123")).toEqual({ ok: false, avisar: false });
    await pedir("cargar");
    expect(await anotarTracking(ORDEN, "ABC123")).toEqual({ ok: true, avisar: true });
    seguimiento.mockResolvedValue([{ fecha: "1", evento: "INGRESO", lugar: "X" }]);
    expect(await consultarSeguimientos()).toEqual({ revisados: 1, errores: 0 });
    expect((await seguimientoDePedido(ORDEN))?.eventos).toHaveLength(1);
    expect(await consultarSeguimientos()).toEqual({ revisados: 0, errores: 0 });
    expect(await anotarTracking(ORDEN, "ABC124")).toEqual({ ok: true, avisar: false });
    expect(await seguimientoDePedido(ORDEN)).toMatchObject({ numero: "ABC124", eventos: [] });
  });

  it("un error conserva los eventos; un pedido entregado no se consulta", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await pedir("cargar");
    await anotarTracking(ORDEN, "ABC123");
    await getDb().execute(sql`update shop.envios set eventos = '[{"fecha":"1","evento":"A","lugar":""}]'::jsonb`);
    seguimiento.mockRejectedValue(new Error("x"));
    expect(await consultarSeguimientos()).toEqual({ revisados: 1, errores: 1 });
    expect((await seguimientoDePedido(ORDEN))?.eventos).toHaveLength(1);
    await getDb().execute(sql`update shop.envios set consultado_en = null`);
    await estadoPedido("entregado");
    expect(await consultarSeguimientos()).toEqual({ revisados: 0, errores: 0 });
  });
});
