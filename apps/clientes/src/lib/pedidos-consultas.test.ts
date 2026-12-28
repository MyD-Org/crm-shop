import { getTableColumns } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  dbGrabadora,
  valoresInsertados,
  type ConsultaGrabada,
} from "@/db/__fixtures__/db-grabadora";
import { orderItems, orders } from "@/db/schema";
import type { Cotizacion } from "./cotizacion";

/**
 * Forma de las consultas de pedidos ahora que el Shop comparte la base con el
 * CRM: todo acceso a `orders` va contra `"shop"."orders"` y lleva el tenant,
 * tanto al leer como al escribir. Se ejecutan las funciones reales contra un
 * cliente de drizzle que graba el SQL en vez de conectarse.
 */

let grabadora = dbGrabadora();
vi.mock("@/db", () => ({ getDb: () => grabadora.db }));
// `crearPedido` siempre lee las reglas de venta (reserva_dias) para congelar `reserva_vence_en`;
// acá no se ejercita esa lectura (la cubre pedidos.disponibilidad.test.ts), así que no ensucia la grabación.
vi.mock("./sucursales-repo", async (orig) => ({
  ...(await orig<typeof import("./sucursales-repo")>()),
  leerReglasVenta: async () => ({ reservaDias: 7 }),
}));

import {
  cancelarPedidoInvitadoPendiente,
  cancelarPedidoPendiente,
  contarPendientesInvitado,
  crearPedido,
  getPedidoParaLink,
  intentoAbiertoDelPedido,
  getPedido,
  getPedidoParaPago,
  getPedidoPorClave,
  listarPedidos,
  estadoDelPedido,
  motivoNoCobrable,
  pedidoDelPago,
  pedidoPendienteMasReciente,
  registrarCobro,
  registrarIntentoFallido,
  reservarIntento,
  resumenPedidos,
  type DatosPedido,
} from "./pedidos";
import { StockInsuficienteError } from "./stock-disponible";
import { setFlag } from "@/test/flags";

const DUENO = { clerkUserId: "user_1", clienteCodigo: "C-1" };
const ID = "00000000-0000-4000-8000-000000000001";

/** La consulta pega al esquema `shop` y filtra por el tenant del entorno. */
function esperaTenant(c: ConsultaGrabada, tenant = "tenant-a") {
  expect(c.sql).toContain('"shop"."orders"');
  expect(c.sql).toMatch(/"orders"\."tenant_id" = \$\d+/);
  const n = Number(c.sql.match(/"orders"\."tenant_id" = \$(\d+)/)![1]);
  expect(c.params[n - 1]).toBe(tenant);
}

const cotizacion = {
  lineas: [
    {
      id: "7",
      code: "LAM-1",
      name: "Lámpara",
      brand: null,
      qty: 2,
      precioUnitario: 100,
      total: 200,
    },
  ],
  hayProblemas: false,
  subtotal: 165.29,
  iva: 34.71,
  costoEnvio: 0,
  total: 200,
} as unknown as Cotizacion;

const datos: DatosPedido = {
  contactoNombre: "Ana",
  contactoTelefono: "123",
  entregaTipo: "retiro",
  pagoMetodo: "efectivo",
  idempotencyKey: "clave-1",
};

beforeEach(() => {
  grabadora = dbGrabadora();
  vi.stubEnv("SHOP_TENANT_ID", "tenant-a");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("lecturas de Mis compras: dueño + tenant", () => {
  it("listarPedidos", async () => {
    await listarPedidos(DUENO);
    esperaTenant(grabadora.consultas[0]);
    expect(grabadora.consultas[0].sql).toContain('"orders"."clerk_user_id" =');
  });

  it("getPedido (detalle)", async () => {
    expect(await getPedido(ID, DUENO)).toBeNull();
    esperaTenant(grabadora.consultas[0]);
  });

  it("getPedidoPorClave (atajo de idempotencia)", async () => {
    await getPedidoPorClave("clave-1", DUENO);
    esperaTenant(grabadora.consultas[0]);
    expect(grabadora.consultas[0].sql).toContain('"orders"."idempotency_key" =');
  });

  it("resumenPedidos (tarjeta de Mi cuenta)", async () => {
    await resumenPedidos(DUENO);
    esperaTenant(grabadora.consultas[0]);
  });

  it("getPedidoParaPago", async () => {
    await getPedidoParaPago(ID, DUENO);
    esperaTenant(grabadora.consultas[0]);
  });

  it("pedidoPendienteMasReciente (rescate del checkout)", async () => {
    await pedidoPendienteMasReciente(DUENO);
    esperaTenant(grabadora.consultas[0]);
  });

  it("el tenant sale del entorno en cada consulta", async () => {
    vi.stubEnv("SHOP_TENANT_ID", "tenant-b");
    await listarPedidos(DUENO);
    esperaTenant(grabadora.consultas[0], "tenant-b");
  });

  it("un dueño vacío sigue sin ver nada, con o sin tenant", async () => {
    await listarPedidos({ clerkUserId: null });
    esperaTenant(grabadora.consultas[0]);
    expect(grabadora.consultas[0].sql).toMatch(/and false/);
  });

  it("sin SHOP_TENANT_ID no se consulta nada", async () => {
    vi.stubEnv("SHOP_TENANT_ID", "  ");
    await expect(listarPedidos(DUENO)).rejects.toThrow(/SHOP_TENANT_ID/);
    expect(grabadora.consultas).toHaveLength(0);
  });
});

describe("el motivo interno de cancelación no llega al cliente", () => {
  it("armarOrder no lo serializa aunque la fila lo traiga", async () => {
    const MOTIVO = "Sin stock del proveedor";
    // Una fila completa de `orders`, en el orden de columnas del schema.
    const fila = Object.entries(getTableColumns(orders)).map(([clave, col]) => {
      if (clave === "cancelacionMotivo") return MOTIVO;
      if (clave === "estado") return "cancelado";
      if (col.dataType === "date") return "2026-01-01T00:00:00.000Z";
      if (col.dataType === "number") return 1000;
      if (col.dataType === "boolean") return false;
      if (col.dataType === "json") return null;
      return "x";
    });
    grabadora = dbGrabadora((c) =>
      c.sql.includes('from "shop"."orders"') ? [fila] : [],
    );

    const pedido = await getPedido(ID, DUENO);
    expect(pedido?.estado).toBe("cancelado");
    expect(JSON.stringify(pedido)).not.toContain(MOTIVO);

    const lista = await listarPedidos(DUENO);
    expect(lista).toHaveLength(1);
    expect(JSON.stringify(lista)).not.toContain(MOTIVO);
  });
});

/** Filas de la relectura del disponible dentro de `crearPedido`. */
const esRelecturaStock = (c: ConsultaGrabada) =>
  c.sql.startsWith("select") && c.sql.includes('"shop"."stock_reservado"');
/** Pedido nuevo (el insert devuelve fila) y disponible de sobra para el ítem 7. */
const nuevoConStock = (disponible: string | null = "10") => (c: ConsultaGrabada) => {
  if (c.sql.startsWith('insert into "shop"."orders"')) return [[ID, 1000, null]];
  if (esRelecturaStock(c)) return [["7", disponible]];
  return [];
};

describe("crearPedido", () => {
  it("sella tenant_id desde el entorno, no desde los datos recibidos", async () => {
    grabadora = dbGrabadora(nuevoConStock());
    // Un body malicioso podría traer `tenantId`: aunque llegara hasta acá, no
    // tiene que influir en lo que se guarda.
    const conTenantAjeno = { ...datos, tenantId: "tenant-b" } as DatosPedido;

    await crearPedido({ clerkUserId: "user_1" }, conTenantAjeno, cotizacion);

    const insert = grabadora.consultas[0];
    const valores = valoresInsertados(insert);
    expect(valores.tenant_id).toBe("tenant-a");
    expect(insert.params).not.toContain("tenant-b");
  });

  it("un pedido nuevo nace sin auditoría ni motivo de cancelación", async () => {
    grabadora = dbGrabadora(nuevoConStock());
    await crearPedido({ clerkUserId: "user_1" }, datos, cotizacion);

    const valores = valoresInsertados(grabadora.consultas[0]);
    // "default" sobre columnas sin default declarado = NULL en la base.
    expect(valores.cancelacion_motivo).toBe("default");
    expect(valores.estado_actualizado_en).toBe("default");
    expect(valores.estado_actualizado_por).toBe("default");
    expect(valores.estado_actualizado_por_nombre).toBe("default");
    expect(valores.estado).toBe("default");
  });

  it("persiste requiere_revision y motivo_revision (0010); sin revisión, false y NULL", async () => {
    grabadora = dbGrabadora(nuevoConStock());
    await crearPedido(
      { clerkUserId: "user_1" },
      { ...datos, requiereRevision: true, motivoRevision: "otra_lista_precios" },
      cotizacion,
    );
    const conMotivo = valoresInsertados(grabadora.consultas[0]);
    expect(conMotivo.requiere_revision).toBe(true);
    expect(conMotivo.motivo_revision).toBe("otra_lista_precios");

    grabadora = dbGrabadora(nuevoConStock());
    await crearPedido({ clerkUserId: "user_1" }, datos, cotizacion);
    const sinMotivo = valoresInsertados(grabadora.consultas[0]);
    expect(sinMotivo.requiere_revision).toBe(false);
    expect(sinMotivo.motivo_revision).toBeNull();
  });

  it("el re-select del reintento idempotente también filtra por tenant", async () => {
    // El insert no devuelve fila (chocó la clave) y el select tampoco encuentra
    // nada: así se llega al re-select sin fabricar un pedido.
    await expect(
      crearPedido({ clerkUserId: "user_1" }, datos, cotizacion),
    ).rejects.toThrow("Conflicto de idempotencia");

    const reselect = grabadora.consultas[1];
    expect(reselect.sql).toMatch(/^select/);
    esperaTenant(reselect);
  });

  it("sin SHOP_TENANT_ID no inserta nada", async () => {
    vi.stubEnv("SHOP_TENANT_ID", undefined as unknown as string);
    await expect(
      crearPedido({ clerkUserId: "user_1" }, datos, cotizacion),
    ).rejects.toThrow(/SHOP_TENANT_ID/);
    expect(grabadora.consultas).toHaveLength(0);
  });
});

describe("crearPedido vacía el carrito del servidor", () => {
  const nuevo = nuevoConStock();
  const vaciados = () =>
    grabadora.consultas.filter((c) => c.sql.startsWith('update "shop"."carts"'));

  it("pedido nuevo con Clerk: vacía su carrito en la misma transacción, después de las líneas", async () => {
    grabadora = dbGrabadora(nuevo);
    await crearPedido({ clerkUserId: "user_1" }, datos, cotizacion);

    const tablas = grabadora.consultas.map((c) => c.sql.split(" ").slice(0, 3).join(" "));
    expect(tablas).toEqual([
      'insert into "shop"."orders"',
      "select pg_advisory_xact_lock(k) from",
      'select "catalog_products_shop_cuenta"."alegra_id", (case',
      'insert into "shop"."order_items"',
      'update "shop"."carts" set',
    ]);
    const [u] = vaciados();
    expect(u.params).toContain("[]");
    expect(u.sql).toMatch(/"version" = "shop"\."carts"\."version" \+ 1/);
    const param = (col: string) =>
      u.params[Number(u.sql.match(new RegExp(`"carts"\\."${col}" = \\$(\\d+)`))![1]) - 1];
    expect(param("tenant_id")).toBe("tenant-a");
    expect(param("clerk_user_id")).toBe("user_1");
  });

  it("reintento idempotente (la clave ya existía): NO toca el carrito", async () => {
    grabadora = dbGrabadora((c) =>
      c.sql.startsWith("select") && c.sql.includes('"shop"."orders"') ? [[ID, 1000, null]] : [],
    );
    const r = await crearPedido({ clerkUserId: "user_1" }, datos, cotizacion);
    expect(r.repetido).toBe(true);
    expect(vaciados()).toEqual([]);
  });

  it("pago en línea: NO lo vacía (se vacía al cobrarse)", async () => {
    grabadora = dbGrabadora(nuevo);
    await crearPedido({ clerkUserId: "user_1" }, { ...datos, pagoMetodo: "mercadopago" }, cotizacion);
    expect(vaciados()).toEqual([]);
  });

  it("cookie del CRM sin Clerk: no hay carrito del servidor que vaciar", async () => {
    grabadora = dbGrabadora(nuevo);
    await crearPedido({ clerkUserId: null }, datos, cotizacion);
    expect(vaciados()).toEqual([]);
  });

  it("si fallan las líneas, el carrito no se toca", async () => {
    grabadora = dbGrabadora((c) => {
      if (c.sql.startsWith('insert into "shop"."order_items"')) throw new Error("falla");
      return nuevo(c);
    });
    await expect(crearPedido({ clerkUserId: "user_1" }, datos, cotizacion)).rejects.toThrow();
    expect(vaciados()).toEqual([]);
  });
});

describe("crearPedido no vende más de lo disponible", () => {
  /** Dos líneas, en orden inverso al de los ids, para ver que los locks se ordenan. */
  const dosLineas = {
    ...cotizacion,
    lineas: [
      { ...cotizacion.lineas[0], id: "9", qty: 1 },
      { ...cotizacion.lineas[0], id: "10", qty: 3 },
    ],
  } as unknown as Cotizacion;
  const locks = () => grabadora.consultas.filter((c) => c.sql.startsWith("select pg_advisory_xact_lock"));
  const lineasEscritas = () =>
    grabadora.consultas.filter((c) => c.sql.startsWith('insert into "shop"."order_items"'));

  it("toma un lock de transacción por ítem, con el tenant, ordenado por clave, antes de releer", async () => {
    grabadora = dbGrabadora((c) => {
      if (c.sql.startsWith('insert into "shop"."orders"')) return [[ID, 1000, null]];
      if (esRelecturaStock(c)) return [["9", "1"], ["10", "3"]];
      return [];
    });
    await crearPedido({ clerkUserId: "user_1" }, datos, dosLineas);

    expect(locks()).toHaveLength(1);
    const [l] = locks();
    // Un solo statement: claves distintas, ordenadas, y el lock se evalúa
    // DESPUÉS del sort (Postgres posterga las funciones volátiles de la salida).
    expect(l.sql).toMatch(
      /^select pg_advisory_xact_lock\(k\) from \(select distinct hashtextextended\('shop-stock:' \|\| \$1 \|\| ':' \|\| t\.id, 0\) as k from unnest\(array\[\$2, \$3\]::text\[\]\) as t\(id\)\) as claves order by k$/,
    );
    expect(l.params).toEqual(["tenant-a", "10", "9"]);

    // Orden: pedido → locks → relectura → líneas.
    const i = (c: ConsultaGrabada) => grabadora.consultas.indexOf(c);
    const relectura = grabadora.consultas.find(esRelecturaStock)!;
    expect(i(l)).toBeLessThan(i(relectura));
    expect(i(relectura)).toBeLessThan(i(lineasEscritas()[0]));
  });

  it("si otro checkout se llevó las unidades: StockInsuficienteError y no escribe líneas", async () => {
    grabadora = dbGrabadora((c) => {
      if (c.sql.startsWith('insert into "shop"."orders"')) return [[ID, 1000, null]];
      if (esRelecturaStock(c)) return [["9", "1"], ["10", "2"]];
      return [];
    });
    const err = await crearPedido({ clerkUserId: "user_1" }, datos, dosLineas).catch((e) => e);
    expect(err).toBeInstanceOf(StockInsuficienteError);
    expect((err as StockInsuficienteError).ids).toEqual(["10"]);
    expect(lineasEscritas()).toEqual([]);
    expect(grabadora.consultas.some((c) => c.sql.startsWith('update "shop"."carts"'))).toBe(false);
  });

  it("un ítem que ya no está en el espejo cuenta como sin stock", async () => {
    grabadora = dbGrabadora((c) => {
      if (c.sql.startsWith('insert into "shop"."orders"')) return [[ID, 1000, null]];
      if (esRelecturaStock(c)) return [["10", "5"]];
      return [];
    });
    const err = await crearPedido({ clerkUserId: "user_1" }, datos, dosLineas).catch((e) => e);
    expect((err as StockInsuficienteError).ids).toEqual(["9"]);
  });

  it("disponible null (no inventariable) no limita", async () => {
    grabadora = dbGrabadora(nuevoConStock(null));
    const r = await crearPedido({ clerkUserId: "user_1" }, datos, cotizacion);
    expect(r.repetido).toBe(false);
    expect(lineasEscritas()).toHaveLength(1);
  });

  it("disponible justo igual a lo pedido alcanza", async () => {
    grabadora = dbGrabadora(nuevoConStock("2"));
    await crearPedido({ clerkUserId: "user_1" }, datos, cotizacion);
    expect(lineasEscritas()).toHaveLength(1);
  });

  it("la misma línea repetida suma sus cantidades", async () => {
    const repetida = {
      ...cotizacion,
      lineas: [cotizacion.lineas[0], cotizacion.lineas[0]],
    } as unknown as Cotizacion;
    grabadora = dbGrabadora(nuevoConStock("3"));
    await expect(crearPedido({ clerkUserId: "user_1" }, datos, repetida)).rejects.toBeInstanceOf(
      StockInsuficienteError,
    );
    const [l] = locks();
    expect(l.params).toEqual(["tenant-a", "7"]);
  });

  it("reintento idempotente: devuelve el pedido original sin locks ni relectura (su reserva ya cuenta)", async () => {
    grabadora = dbGrabadora((c) =>
      c.sql.startsWith("select") && c.sql.includes('"shop"."orders"') ? [[ID, 1000, null]] : [],
    );
    const r = await crearPedido({ clerkUserId: "user_1" }, datos, cotizacion);
    expect(r).toMatchObject({ id: ID, repetido: true });
    expect(locks()).toEqual([]);
    expect(grabadora.consultas.some(esRelecturaStock)).toBe(false);
  });
});

describe("escrituras del flujo de pago", () => {
  const cobro = {
    proveedor: "mercadopago",
    referencia: "ref-1",
    estado: "pagado" as const,
    detalle: "accredited",
  };

  /** Responde según a qué tabla y con qué forma le pega cada consulta. */
  const responder =
    (r: {
      lock?: string;
      pedido?: string;
      clerk?: string;
      porReferencia?: unknown[];
      reserva?: unknown[];
      todos?: unknown[][];
    }) =>
    (c: ConsultaGrabada) => {
      if (c.sql.includes("for update"))
        return r.lock ? [[r.lock, r.pedido ?? "pendiente", null, "1000.00", r.clerk ?? null]] : [];
      if (c.sql.startsWith('insert into "shop"."pago_intentos"')) return [["nuevo", "ref-1", "pendiente"]];
      if (!c.sql.startsWith('select') || !c.sql.includes('from "shop"."pago_intentos"')) return [];
      if (c.sql.includes('"pago_intentos"."referencia" = ')) return r.porReferencia ? [r.porReferencia] : [];
      if (c.sql.includes('"pago_intentos"."referencia" is null')) return r.reserva ? [r.reserva] : [];
      return r.todos ?? [];
    };

  const updateDe = (tabla: string) =>
    grabadora.consultas.find((c) => c.sql.startsWith(`update "shop"."${tabla}"`))!;

  it("registrarCobro: el lock y el update del pedido llevan tenant", async () => {
    grabadora = dbGrabadora(
      responder({
        lock: "pendiente",
        todos: [["nuevo", "ref-1", "pagado", "mercadopago", "accredited", null, null, null]],
      }),
    );
    expect(await registrarCobro(ID, cobro)).toBe(true);

    const lock = grabadora.consultas[0];
    expect(lock.sql).toContain("for update");
    esperaTenant(lock);
    esperaTenant(updateDe("orders"));
    // Pago que la base no conocía: se anota como intento nuevo, con tenant.
    const insert = grabadora.consultas.find((c) => c.sql.startsWith('insert into "shop"."pago_intentos"'))!;
    expect(valoresInsertados(insert).tenant_id).toBe("tenant-a");
  });

  it("registrarCobro: al pasar a pagado vacía el carrito del comprador (pago en línea)", async () => {
    grabadora = dbGrabadora(
      responder({
        lock: "pendiente",
        clerk: "user_1",
        todos: [["nuevo", "ref-1", "pagado", "mercadopago", "accredited", null, null, null]],
      }),
    );
    await registrarCobro(ID, cobro);
    const u = updateDe("carts");
    expect(u).toBeDefined();
    expect(u.params).toContain("user_1");
  });

  it("registrarCobro: un rechazo o un pedido ya pagado no tocan el carrito", async () => {
    grabadora = dbGrabadora(
      responder({
        lock: "pendiente",
        clerk: "user_1",
        todos: [["nuevo", "ref-1", "fallido", "mercadopago", "cc_rejected", null, null, null]],
      }),
    );
    await registrarCobro(ID, { ...cobro, estado: "fallido" });
    expect(updateDe("carts")).toBeUndefined();

    grabadora = dbGrabadora(
      responder({
        lock: "pagado",
        clerk: "user_1",
        todos: [["nuevo", "ref-1", "pagado", "mercadopago", "accredited", null, null, null]],
      }),
    );
    await registrarCobro(ID, cobro);
    expect(updateDe("carts")).toBeUndefined();
  });

  it("registrarCobro: un intento viejo que se aprueba después del reintento deja el pedido pagado", async () => {
    // El caso que perdía la plata: el pedido ya apuntaba al segundo intento
    // (rechazado) y llega la aprobación del primero.
    grabadora = dbGrabadora(
      responder({
        lock: "fallido",
        porReferencia: ["viejo", "ref-viejo", "pendiente"],
        todos: [
          ["viejo", "ref-viejo", "pagado", "mercadopago", "accredited", "tarjeta", 1, "1000.00"],
          ["segundo", "ref-2", "fallido", "mercadopago", "cc_rejected_other_reason", "tarjeta", null, null],
        ],
      }),
    );
    expect(
      await registrarCobro(ID, { ...cobro, referencia: "ref-viejo" }),
    ).toBe(true);

    // No se inserta nada: el intento ya existía.
    expect(grabadora.consultas.some((c) => c.sql.startsWith("insert"))).toBe(false);
    const pedido = updateDe("orders");
    expect(pedido.params).toContain("pagado");
    expect(pedido.params).toContain("ref-viejo");
  });

  it("registrarCobro: un rechazo reintentable (Nave) no reabre un intento ya cerrado; una aprobación sí lo registra", async () => {
    const cerrado = { lock: "fallido", porReferencia: ["i1", "ref-1", "fallido"] };
    const nave = { ...cobro, proveedor: "nave" };
    grabadora = dbGrabadora(
      responder({ ...cerrado, todos: [["i1", "ref-1", "fallido", "nave", "nave:FAILURE_PROCESSED", null, null, null]] }),
    );
    await registrarCobro(ID, { ...nave, estado: "pendiente", detalle: "nave:FAILURE_PROCESSED", rechazoReintentable: true });
    expect(updateDe("pago_intentos").sql).not.toContain('"estado" =');

    grabadora = dbGrabadora(
      responder({ ...cerrado, todos: [["i1", "ref-1", "pagado", "nave", "nave:APPROVED", null, null, null]] }),
    );
    expect(await registrarCobro(ID, { ...nave, detalle: "nave:APPROVED" })).toBe(true);
    expect(updateDe("orders").params).toContain("pagado");
  });

  it("registrarCobro: el resultado de la ruta completa su propia reserva", async () => {
    grabadora = dbGrabadora(
      responder({
        lock: "pendiente",
        reserva: ["reserva-1", null, "pendiente"],
        todos: [["reserva-1", "ref-1", "pagado", "mercadopago", "accredited", null, null, null]],
      }),
    );
    await registrarCobro(ID, cobro, { intentoId: "reserva-1" });

    expect(grabadora.consultas.some((c) => c.sql.startsWith("insert"))).toBe(false);
    const intento = updateDe("pago_intentos");
    expect(intento.params).toContain("ref-1");
    expect(intento.params).toContain("reserva-1");
  });

  it("registrarCobro: un evento viejo no baja un intento ya cobrado", async () => {
    grabadora = dbGrabadora(
      responder({
        lock: "pagado",
        porReferencia: ["i1", "ref-1", "pagado"],
        todos: [["i1", "ref-1", "pagado", "mercadopago", "accredited", null, null, null]],
      }),
    );
    expect(await registrarCobro(ID, { ...cobro, estado: "pendiente" })).toBe(false);
    expect(updateDe("pago_intentos").sql).not.toContain('"estado" =');
    expect(updateDe("orders").sql).not.toContain('"pago_estado" =');
  });

  /** Valor que el UPDATE del pedido le pone a `pago_revision` (null si va literal). */
  const revisionEscrita = () => {
    const { sql, params } = updateDe("orders");
    const m = sql.match(/"pago_revision" = (\$(\d+)|null)/);
    expect(m, "el update no escribe pago_revision").not.toBeNull();
    return m![2] ? params[Number(m![2]) - 1] : null;
  };

  it("registrarCobro: dos intentos aprobados marcan cobro_duplicado para el CRM", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    grabadora = dbGrabadora(
      responder({
        lock: "pagado",
        porReferencia: ["segundo", "ref-2", "pendiente"],
        todos: [
          ["primero", "ref-1", "pagado", "mercadopago", "accredited", null, null, null],
          ["segundo", "ref-2", "pagado", "mercadopago", "accredited", null, null, null],
        ],
      }),
    );
    await registrarCobro(ID, { ...cobro, referencia: "ref-2" });
    expect(revisionEscrita()).toBe("cobro_duplicado");
  });

  it("registrarCobro: un pago aprobado sobre un pedido cancelado marca pagado_cancelado", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    grabadora = dbGrabadora(
      responder({
        lock: "pendiente",
        pedido: "cancelado",
        porReferencia: ["i1", "ref-1", "pendiente"],
        todos: [["i1", "ref-1", "pagado", "mercadopago", "accredited", null, null, null]],
      }),
    );
    await registrarCobro(ID, cobro);
    expect(revisionEscrita()).toBe("pagado_cancelado");
  });

  it("registrarCobro: con la devolución procesada, la marca se limpia sola", async () => {
    grabadora = dbGrabadora(
      responder({
        lock: "pagado",
        porReferencia: ["segundo", "ref-2", "pagado"],
        todos: [
          ["primero", "ref-1", "pagado", "mercadopago", "accredited", null, null, null],
          ["segundo", "ref-2", "fallido", "mercadopago", "refunded", null, null, null],
        ],
      }),
    );
    await registrarCobro(ID, { ...cobro, referencia: "ref-2", estado: "fallido", reversion: true });
    expect(revisionEscrita()).toBeNull();
  });

  /**
   * Red de seguridad del monto: el pedido del lock vale 1000.00. Un pago aprobado por menos (o en
   * otra moneda) queda anotado en su intento como lo informó el procesador, pero el pedido NO pasa a
   * `pagado`: queda como estaba, marcado `monto_distinto`, sin vaciar el carrito ni avisar.
   */
  describe("registrarCobro: un pago aprobado tiene que cubrir el total del pedido", () => {
    const aprobado = (totalPagado: number, cuotas: number | null = null) =>
      responder({
        lock: "pendiente",
        clerk: "user_1",
        porReferencia: ["i1", "ref-1", "pendiente"],
        todos: [["i1", "ref-1", "pagado", "mercadopago", "accredited", "tarjeta", cuotas, totalPagado.toFixed(2)]],
      });

    it("MENOR que el total: el intento queda pagado pero el pedido no, y se marca monto_distinto", async () => {
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      grabadora = dbGrabadora(aprobado(600));
      expect(await registrarCobro(ID, { ...cobro, totalPagado: 600 })).toBe(true);

      // El intento refleja al procesador: el pago existe y está aprobado.
      const intento = updateDe("pago_intentos");
      expect(intento.sql).toContain('"estado" =');
      expect(intento.params).toContain("pagado");
      // El pedido no se acredita, pero apunta al pago para que el operador lo encuentre.
      const pedido = updateDe("orders");
      expect(pedido.sql).not.toContain('"pago_estado" =');
      expect(pedido.params).toContain("ref-1");
      expect(revisionEscrita()).toBe("monto_distinto");
      expect(updateDe("carts")).toBeUndefined();
      expect(error).toHaveBeenCalledWith(expect.stringContaining("monto_distinto"));
    });

    it("IGUAL al total: acredita como siempre", async () => {
      grabadora = dbGrabadora(aprobado(1000));
      await registrarCobro(ID, { ...cobro, totalPagado: 1000 });
      const pedido = updateDe("orders");
      expect(pedido.sql).toContain('"pago_estado" =');
      expect(pedido.params).toContain("pagado");
      expect(revisionEscrita()).toBeNull();
      expect(updateDe("carts")).toBeDefined();
    });

    it("MAYOR que el total (cuotas con interés del procesador): acredita", async () => {
      grabadora = dbGrabadora(aprobado(1290, 6));
      await registrarCobro(ID, { ...cobro, totalPagado: 1290, cuotas: 6 });
      const pedido = updateDe("orders");
      expect(pedido.sql).toContain('"pago_estado" =');
      expect(pedido.params).toContain("pagado");
      expect(revisionEscrita()).toBeNull();
    });

    it("mismo número en otra moneda: no acredita y se marca monto_distinto", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      grabadora = dbGrabadora(aprobado(1000));
      await registrarCobro(ID, { ...cobro, totalPagado: 1000, moneda: "USD" });
      expect(updateDe("orders").sql).not.toContain('"pago_estado" =');
      expect(revisionEscrita()).toBe("monto_distinto");
      expect(updateDe("carts")).toBeUndefined();
    });

    it("en pesos y sin total informado: acredita (no se acusa lo que no vino)", async () => {
      grabadora = dbGrabadora(
        responder({
          lock: "pendiente",
          porReferencia: ["i1", "ref-1", "pendiente"],
          todos: [["i1", "ref-1", "pagado", "mercadopago", "accredited", null, null, null]],
        }),
      );
      await registrarCobro(ID, { ...cobro, moneda: "ARS" });
      expect(updateDe("orders").params).toContain("pagado");
      expect(revisionEscrita()).toBeNull();
    });
  });

  const CUENTAS = { cuenta: "igz", cuentaPrevista: "mdp" };

  it("reservarIntento: bloquea el pedido y no abre otro si hay uno abierto", async () => {
    const creado = new Date("2026-09-23T12:00:00Z");
    grabadora = dbGrabadora((c) => {
      if (c.sql.includes("for update")) return [[ID, "pendiente"]];
      if (c.sql.startsWith("select")) return [["i1", "mercadopago", "ref-1", creado.toISOString()]];
      return [];
    });
    const r = await reservarIntento(ID, "mercadopago", "tarjeta", undefined, CUENTAS);
    expect(r).toMatchObject({ abierto: { id: "i1", referencia: "ref-1" } });
    expect(grabadora.consultas[0].sql).toContain("for update");
    esperaTenant(grabadora.consultas[0]);
    expect(grabadora.consultas[1].sql).toContain('"pago_intentos"."tenant_id" =');
    expect(grabadora.consultas.some((c) => c.sql.startsWith("insert"))).toBe(false);
  });

  it("reservarIntento: re-chequea el estado con el lock; un pedido cancelado no abre intento", async () => {
    grabadora = dbGrabadora((c) => (c.sql.includes("for update") ? [[ID, "cancelado"]] : []));
    expect(await reservarIntento(ID, "mercadopago", "tarjeta", undefined, CUENTAS)).toEqual({ noCobrable: true });
    expect(grabadora.consultas.some((c) => c.sql.startsWith("insert"))).toBe(false);
  });

  it("reservarIntento: sin intentos abiertos, inserta la reserva con tenant", async () => {
    grabadora = dbGrabadora((c) => {
      if (c.sql.includes("for update")) return [[ID, "pendiente"]];
      if (c.sql.startsWith("insert")) return [["nuevo"]];
      return [];
    });
    expect(await reservarIntento(ID, "mercadopago", "tarjeta", undefined, CUENTAS)).toEqual({ intentoId: "nuevo" });
    const insert = grabadora.consultas.find((c) => c.sql.startsWith("insert"))!;
    // La cuenta de cobro y la prevista quedan congeladas en el intento.
    expect(valoresInsertados(insert)).toMatchObject({
      tenant_id: "tenant-a",
      order_id: ID,
      medio: "tarjeta",
      cuenta: "igz",
      cuenta_prevista: "mdp",
    });
  });

  it("registrarIntentoFallido", async () => {
    await registrarIntentoFallido(ID, "timeout");
    expect(grabadora.consultas[0].sql).toMatch(/^update "shop"\."orders"/);
    esperaTenant(grabadora.consultas[0]);
  });

  it("registrarIntentoFallido con reserva: la cierra solo si no tiene referencia", async () => {
    await registrarIntentoFallido(ID, "400", "reserva-1");
    const reserva = grabadora.consultas[0];
    expect(reserva.sql).toMatch(/^update "shop"\."pago_intentos"/);
    expect(reserva.sql).toContain('"pago_intentos"."referencia" is null');
  });

  it("pedidoDelPago (webhook): busca por intento, después por pedido, con tenant", async () => {
    expect(await pedidoDelPago("mercadopago", "ref-1")).toBeNull();
    const [porIntento, porPedido] = grabadora.consultas;
    expect(porIntento.sql).toContain('from "shop"."pago_intentos"');
    expect(porIntento.sql).toContain('"pago_intentos"."tenant_id" =');
    esperaTenant(porIntento);
    expect(porPedido.sql).toContain('"orders"."pago_referencia" =');
    esperaTenant(porPedido);
    // Sin external_reference no hay tercera búsqueda.
    expect(grabadora.consultas).toHaveLength(2);
  });

  it("pedidoDelPago: el respaldo por external_reference exige un uuid y el tenant", async () => {
    await pedidoDelPago("mercadopago", "ref-1", "../otra-cosa");
    expect(grabadora.consultas).toHaveLength(2);

    grabadora = dbGrabadora();
    await pedidoDelPago("mercadopago", "ref-1", ID);
    const porExterno = grabadora.consultas[2];
    expect(porExterno.sql).toContain('"orders"."id" =');
    expect(porExterno.sql).toContain('"orders"."pago_metodo" =');
    esperaTenant(porExterno);
  });
});

describe("estadoDelPedido", () => {
  it("un intento cobrado alcanza, aunque haya otros caídos o abiertos", () => {
    expect(estadoDelPedido(["fallido", "pagado", "pendiente"])).toBe("pagado");
  });
  it("sin cobrados, uno abierto lo deja pendiente", () => {
    expect(estadoDelPedido(["fallido", "pendiente"])).toBe("pendiente");
  });
  it("todos caídos: fallido", () => {
    expect(estadoDelPedido(["fallido", "fallido"])).toBe("fallido");
  });
  it("sin intentos no opina", () => {
    expect(estadoDelPedido([])).toBeNull();
  });
});

describe("motivoNoCobrable", () => {
  const AHORA = Date.parse("2026-09-23T12:00:00Z");
  const hace = (h: number) => new Date(AHORA - h * 60 * 60_000);

  it("pendiente y reciente: se cobra", () => {
    expect(motivoNoCobrable({ estado: "pendiente", creadoEn: hace(1) }, AHORA)).toBeNull();
  });
  it("cancelado", () => {
    expect(motivoNoCobrable({ estado: "cancelado", creadoEn: hace(1) }, AHORA)).toBe("cancelado");
  });
  it("ya tomado por un operador", () => {
    expect(motivoNoCobrable({ estado: "confirmado", creadoEn: hace(1) }, AHORA)).toBe("en_curso");
  });
  it("más viejo que la ventana de pago", () => {
    expect(motivoNoCobrable({ estado: "pendiente", creadoEn: hace(25) }, AHORA)).toBe("vencido");
  });
});

describe("cancelarPedidoPendiente (lo dispara el cliente)", () => {
  /** Lock del pedido → intentos abiertos → update. */
  const conPedido = (intentoAbierto = false) =>
    dbGrabadora((c) => {
      if (c.sql.includes("for update")) return [[ID]];
      if (c.sql.includes('from "shop"."pago_intentos"')) return intentoAbierto ? [["i1"]] : [];
      return [];
    });

  it("solo cancela desde estado pendiente, del dueño y del tenant actual", async () => {
    grabadora = conPedido();
    await cancelarPedidoPendiente(ID, DUENO);
    const { sql, params } = grabadora.consultas[0];
    const where = sql.slice(sql.indexOf(" where "));

    expect(sql).toContain("for update");
    esperaTenant(grabadora.consultas[0]);
    expect(sql).toContain('"orders"."clerk_user_id" =');

    const estado = where.match(/"orders"\."estado" = \$(\d+)/);
    const pago = where.match(/"orders"\."pago_estado" in \(\$(\d+), \$(\d+)\)/);
    expect(estado, "falta el filtro por estado").not.toBeNull();
    expect(pago, "falta el filtro por pago_estado").not.toBeNull();
    expect(params[Number(estado![1]) - 1]).toBe("pendiente");
    expect([params[Number(pago![1]) - 1], params[Number(pago![2]) - 1]]).toEqual(["pendiente", "fallido"]);
    expect(where).toContain('"orders"."factura_alegra_id" is null');

    const update = grabadora.consultas[3];
    expect(update.sql).toMatch(/^update "shop"\."orders"/);
    esperaTenant(update);
  });

  it("deja el motivo de sistema y la auditoría, sin usuario del admin", async () => {
    grabadora = conPedido();
    const antes = Date.now();
    await cancelarPedidoPendiente(ID, DUENO);
    const { sql, params } = grabadora.consultas[3];
    const set = sql.slice(0, sql.indexOf(" where "));

    const valorDe = (columna: string) => {
      const m = set.match(new RegExp(`"${columna}" = (\\$(\\d+)|null)`));
      expect(m, `el SET no toca ${columna}`).not.toBeNull();
      return m![2] ? params[Number(m![2]) - 1] : null;
    };

    expect(valorDe("estado")).toBe("cancelado");
    expect(valorDe("cancelacion_motivo")).toBe("Cancelado por el cliente.");
    expect(valorDe("estado_actualizado_por_nombre")).toBe("Cliente");
    expect(valorDe("estado_actualizado_por")).toBeNull();
    const en = new Date(valorDe("estado_actualizado_en") as string).getTime();
    expect(en).toBeGreaterThanOrEqual(antes - 1000);
    expect(en).toBeLessThanOrEqual(Date.now() + 1000);
  });

  it("si el pedido no califica devuelve null y no escribe (la ruta contesta el 404 de siempre)", async () => {
    expect(await cancelarPedidoPendiente(ID, DUENO)).toBeNull();
    expect(grabadora.consultas.some((c) => c.sql.startsWith("update"))).toBe(false);
  });

  it("con un intento de cobro abierto no cancela: pago_en_curso", async () => {
    grabadora = conPedido(true);
    expect(await cancelarPedidoPendiente(ID, DUENO)).toBe("pago_en_curso");
    expect(grabadora.consultas[1].sql).toContain('"pago_intentos"."tenant_id" =');
    expect(grabadora.consultas.some((c) => c.sql.startsWith("update"))).toBe(false);
  });

  it("con un comprobante informado no cancela: pago_informado", async () => {
    grabadora = dbGrabadora((c) => {
      if (c.sql.includes("for update")) return [[ID]];
      if (c.sql.includes('"payment_receipts"') || c.sql.includes("comprobante")) return [[ID]];
      return [];
    });
    expect(await cancelarPedidoPendiente(ID, DUENO)).toBe("pago_informado");
    expect(grabadora.consultas.some((c) => c.sql.startsWith("update"))).toBe(false);
  });

  it("si cambió, cancelado", async () => {
    grabadora = conPedido();
    expect(await cancelarPedidoPendiente(ID, DUENO)).toBe("cancelado");
  });

  it("intentoAbiertoDelPedido filtra por dueño y tenant", async () => {
    expect(await intentoAbiertoDelPedido(ID, DUENO)).toBeNull();
    const { sql } = grabadora.consultas[0];
    expect(sql).toContain('from "shop"."pago_intentos"');
    expect(sql).toContain('"pago_intentos"."tenant_id" =');
    expect(sql).toContain('"orders"."clerk_user_id" =');
    esperaTenant(grabadora.consultas[0]);
  });
});


describe("cancelarPedidoInvitadoPendiente (link «Pagar su pedido» del invitado)", () => {
  it("sólo un pedido de invitado sin dueño, del tenant, pendiente y sin pagar ni facturar", async () => {
    grabadora = dbGrabadora((c) => (c.sql.includes("for update") ? [[ID]] : []));
    expect(await cancelarPedidoInvitadoPendiente(ID)).toBe("cancelado");
    const { sql, params } = grabadora.consultas[0];
    const where = sql.slice(sql.indexOf(" where "));
    expect(sql).toContain("for update");
    esperaTenant(grabadora.consultas[0]);
    expect(where).toMatch(/"orders"\."compra_invitado" = \$\d+/);
    expect(params).toContain(true);
    expect(where).toContain('"orders"."clerk_user_id" is null');
    expect(where).toContain('"orders"."cliente_codigo" is null');
    expect(where).toMatch(/"orders"\."pago_estado" in \(\$\d+, \$\d+\)/);
    expect(where).toContain('"orders"."factura_alegra_id" is null');
    expect(grabadora.consultas.at(-1)!.sql).toMatch(/^update "shop"\."orders"/);
  });

  it("con un pago abierto no cancela (pago_en_curso)", async () => {
    grabadora = dbGrabadora((c) => {
      if (c.sql.includes("for update")) return [[ID]];
      if (c.sql.includes('from "shop"."pago_intentos"')) return [["i1"]];
      return [];
    });
    expect(await cancelarPedidoInvitadoPendiente(ID)).toBe("pago_en_curso");
    expect(grabadora.consultas.some((c) => c.sql.startsWith("update"))).toBe(false);
  });

  it("la cancelación desde la cuenta descarta la llave del invitado", async () => {
    await cancelarPedidoPendiente(ID, { clerkUserId: "user_1", invitadoOrderId: ID });
    expect(grabadora.consultas[0].sql).not.toContain('"orders"."compra_invitado"');
  });
});

describe("contarPendientesInvitado (tope de pendientes por email)", () => {
  it("cuenta los medios manuales y, de los en línea, sólo los que tienen un cobro en curso", async () => {
    grabadora = dbGrabadora(() => [[2]]);
    expect(await contarPendientesInvitado("comprador@cliente.example", new Date(0), ["mercadopago", "nave"])).toBe(2);
    const { sql, params } = grabadora.consultas[0];
    esperaTenant(grabadora.consultas[0]);
    // Un medio que no es en línea (transferencia, efectivo…) cuenta siempre…
    const noEnLinea = sql.match(/"orders"\."pago_metodo" not in \(\$(\d+), \$(\d+)\)/);
    expect(noEnLinea, "falta excluir los medios en línea").not.toBeNull();
    expect([params[Number(noEnLinea![1]) - 1], params[Number(noEnLinea![2]) - 1]]).toEqual(["mercadopago", "nave"]);
    // …y uno en línea sólo con un intento abierto, del tenant (el cobro fallido o sin abrir no cuenta).
    const sub = sql.slice(sql.indexOf(" or exists ("));
    expect(sub).toContain('from "shop"."pago_intentos"');
    expect(sub).toContain('"pago_intentos"."order_id" = "shop"."orders"."id"');
    expect(sub).toMatch(/"pago_intentos"\."estado" = \$\d+/);
    expect(sub).toMatch(/"pago_intentos"\."tenant_id" = \$\d+/);
    // Siguen los filtros de siempre: invitado, pendiente, sin pagar, ese email.
    expect(sql).toMatch(/"orders"\."compra_invitado" = \$\d+/);
    expect(sql).toMatch(/"orders"\."pago_estado" = \$\d+/);
    expect(params).toContain("comprador@cliente.example");
  });

  it("por defecto excluye todos los medios con procesador (Mercado Pago, Payway, Nave)", async () => {
    grabadora = dbGrabadora(() => [[0]]);
    await contarPendientesInvitado("comprador@cliente.example");
    expect(grabadora.consultas[0].params).toEqual(expect.arrayContaining(["mercadopago", "payway", "nave"]));
  });
});

describe("getPedidoParaLink", () => {
  const fila = (estado: string, pagoEstado: string, pagoMetodo = "nave") => [
    [estado, pagoEstado, pagoMetodo, null, new Date().toISOString()],
  ];
  it("pendiente en línea => disponible; cancelado => cancelado; pagado => pagado", async () => {
    grabadora = dbGrabadora(() => fila("pendiente", "pendiente"));
    expect(await getPedidoParaLink(ID)).toBe("disponible");
    grabadora = dbGrabadora(() => fila("cancelado", "pendiente"));
    expect(await getPedidoParaLink(ID)).toBe("cancelado");
    grabadora = dbGrabadora(() => fila("pendiente", "pagado"));
    expect(await getPedidoParaLink(ID)).toBe("pagado");
  });
  it("otro medio o inexistente => no_disponible", async () => {
    grabadora = dbGrabadora(() => fila("cancelado", "pendiente", "transferencia"));
    expect(await getPedidoParaLink(ID)).toBe("no_disponible");
    grabadora = dbGrabadora(() => []);
    expect(await getPedidoParaLink(ID)).toBe("no_disponible");
  });
});

/**
 * Fila cruda de una tabla en el orden de columnas del schema (así las devuelve
 * `pg-proxy`), con valores de relleno salvo los que el test fija.
 */
function filaDe(
  tabla: typeof orders | typeof orderItems,
  valores: Record<string, unknown>,
): unknown[] {
  return Object.entries(getTableColumns(tabla)).map(([clave, col]) => {
    if (clave in valores) return valores[clave];
    if (col.dataType === "date") return "2026-01-01T00:00:00.000Z";
    if (col.dataType === "number") return 1000;
    if (col.dataType === "boolean") return false;
    if (col.dataType === "json") return null;
    return "x";
  });
}

/** Ids del `in (...)` de la consulta a la vista del catálogo del CRM, en orden. */
function idsConsultados(c: ConsultaGrabada): unknown[] {
  const m = c.sql.match(/"catalog_products_shop_cuenta"\."alegra_id" in \(([^)]*)\)/);
  expect(m, c.sql).not.toBeNull();
  return m![1].split(", ").map((t) => c.params[Number(t.slice(1)) - 1]);
}

describe("líneas con el nombre real del espejo, sin N+1", () => {
  const PEDIDOS = ["p-1", "p-2", "p-3"];

  function responder(lineas: unknown[][]) {
    return (c: ConsultaGrabada) => {
      if (c.sql.includes('from "shop"."order_items"')) return lineas;
      if (c.sql.includes('from "shop"."orders"')) {
        return PEDIDOS.map((id) => filaDe(orders, { id }));
      }
      return [];
    };
  }

  it("listarPedidos: pedidos, líneas y UNA consulta de productos con ids sin repetir", async () => {
    // 40 líneas repartidas en 3 pedidos, sobre 5 productos distintos.
    const lineas = Array.from({ length: 40 }, (_, i) =>
      filaDe(orderItems, { orderId: PEDIDOS[i % 3], alegraItemId: String(i % 5) }),
    );
    grabadora = dbGrabadora(responder(lineas));

    const pedidos = await listarPedidos(DUENO, 3);

    expect(pedidos).toHaveLength(3);
    expect(grabadora.consultas).toHaveLength(3);
    const [cabeceras, detalle, productos] = grabadora.consultas;
    esperaTenant(cabeceras);
    expect(cabeceras.sql).toContain('"orders"."clerk_user_id" =');
    expect(detalle.sql).toContain('"shop"."order_items"');
    expect(productos.sql).toContain('from "public"."catalog_products_shop_cuenta"');
    expect(idsConsultados(productos)).toEqual(["0", "1", "2", "3", "4"]);
  });

  it("sin líneas no consulta productos", async () => {
    grabadora = dbGrabadora(responder([]));
    await listarPedidos(DUENO, 3);
    expect(grabadora.consultas).toHaveLength(2);
  });

  it("getPedido: tres consultas y la de productos no filtra por visible", async () => {
    setFlag("catalogo-solo-visibles", true);
    grabadora = dbGrabadora((c) => {
      if (c.sql.includes('from "shop"."order_items"')) {
        return [filaDe(orderItems, { orderId: ID, alegraItemId: "42" })];
      }
      if (c.sql.includes('from "shop"."orders"')) return [filaDe(orders, { id: ID })];
      return [];
    });

    expect(await getPedido(ID, DUENO)).not.toBeNull();
    expect(grabadora.consultas).toHaveLength(3);
    esperaTenant(grabadora.consultas[0]);
    expect(idsConsultados(grabadora.consultas[2])).toEqual(["42"]);
    expect(grabadora.consultas[2].sql).not.toContain('"visible"');
    expect(grabadora.consultas[2].sql).not.toContain('"status"');
  });
});

describe("resumenPedidos: en curso sin importar el año", () => {
  it("el año sólo limita los agregados anuales, no el WHERE ni el conteo en curso", async () => {
    await resumenPedidos(DUENO);
    const { sql } = grabadora.consultas[0];
    esperaTenant(grabadora.consultas[0]);
    expect(sql).toContain('"orders"."clerk_user_id" =');

    const where = sql.slice(sql.indexOf(" where "));
    expect(where).not.toContain('"created_at"');

    // Tres agregados: pedidos del año, en curso (estado, SIN fecha) y
    // comprado del año (sin cancelados).
    const filtros = [...sql.matchAll(/filter \(where (.*?)\)::(int|float8)/g)].map((m) => m[1]);
    expect(filtros).toHaveLength(3);
    const [pedidosDelAnio, enCursoFiltro, comprado] = filtros;
    expect(pedidosDelAnio).toContain('"orders"."created_at" >=');
    expect(enCursoFiltro).toContain('"orders"."estado" in');
    expect(enCursoFiltro).not.toContain('"created_at"');
    expect(comprado).toContain('"orders"."created_at" >=');
    expect(comprado).toContain("<> 'cancelado'");
  });
});
