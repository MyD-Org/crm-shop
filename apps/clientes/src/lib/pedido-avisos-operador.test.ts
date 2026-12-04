import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Aviso al local por pedido nuevo (`avisarOperadorPedidoNuevo`). La base se simula con una cola
 * de resultados de `select()` en el orden en que la función consulta: pedido, sucursal, tenant,
 * líneas. Datos ficticios, dominios .example.
 */

const colas: unknown[][] = [];
vi.mock("@/db", () => ({
  getDb: () => ({
    select: () => {
      const chain: Record<string, unknown> = {};
      const fila = () => colas.shift() ?? [];
      for (const m of ["from", "where", "orderBy"]) chain[m] = () => chain;
      chain.limit = () => Promise.resolve(fila());
      chain.then = (res: (v: unknown) => unknown) => Promise.resolve(fila()).then(res);
      return chain;
    },
  }),
}));
vi.mock("./tenant", () => ({ shopTenantId: () => "tenant-a" }));
vi.mock("./cuenta-corriente/tenant-cc", () => ({ datosTenant: async () => ({ nombre: "Tienda Demo" }) }));
vi.mock("./medios-pago-repo", () => ({ leerMediosPagoTolerante: async () => [] }));
vi.mock("./contacto-pedido-repo", () => ({ contactoDeSucursal: async () => null }));
const enviarEmail = vi.fn();
// Los colores del mail (tema del sitio) no pasan por la cola de la base simulada.
vi.mock("./tema-tenant-datos", async () => ({ getColoresMail: async () => (await import("./mail-layout")).COLORES_MAIL_DEFAULT }));
vi.mock("./email", () => ({ enviarEmail: (o: unknown) => enviarEmail(o) }));

import { avisarCobro, avisarOperadorPedidoNuevo, avisarPedidoRecibido, avisoOperadorAlCrear } from "./pedido-avisos";

const PEDIDO = {
  id: "p1",
  numero: 42,
  sucursal: "centro",
  contactoNombre: "Ana",
  contactoTelefono: "3757 400000",
  clienteEmail: "ana@cliente.example",
  entregaTipo: "retiro",
  entregaCiudad: null,
  entregaDireccion: null,
  pagoMetodo: "transferencia",
  total: "12100",
};

function cargar(opts: { sucursalEmail: string | null; receipts: string }) {
  colas.length = 0;
  colas.push(
    [PEDIDO],
    [{ nombre: "Centro", emailPedidos: opts.sucursalEmail }],
    [{ receiptsEmail: opts.receipts }],
    [{ nombre: "Lámpara", cantidad: "2" }],
  );
}

beforeEach(() => {
  enviarEmail.mockReset();
  enviarEmail.mockResolvedValue({ ok: true });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("avisarOperadorPedidoNuevo", () => {
  it("manda al email de la sucursal, con idempotencyKey por pedido y reply-to del comprador", async () => {
    cargar({ sucursalEmail: "centro@tienda.cliente.example", receipts: "pagos@tienda.cliente.example" });
    await avisarOperadorPedidoNuevo("p1");
    expect(enviarEmail).toHaveBeenCalledTimes(1);
    const o = enviarEmail.mock.calls[0][0];
    expect(o.to).toBe("centro@tienda.cliente.example");
    expect(o.idempotencyKey).toBe("pedido/p1/operador");
    expect(o.replyTo).toBe("ana@cliente.example");
    expect(o.subject).toContain("PED-00000042");
  });

  it("sin email de sucursal usa el de comprobantes de la empresa", async () => {
    cargar({ sucursalEmail: null, receipts: "pagos@tienda.cliente.example" });
    await avisarOperadorPedidoNuevo("p1");
    expect(enviarEmail.mock.calls[0][0].to).toBe("pagos@tienda.cliente.example");
  });

  it("sin ningún destino no envía y registra el motivo", async () => {
    cargar({ sucursalEmail: null, receipts: "" });
    await avisarOperadorPedidoNuevo("p1");
    expect(enviarEmail).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalled();
  });

  it("nunca lanza, aunque falle el envío o la lectura", async () => {
    cargar({ sucursalEmail: "centro@tienda.cliente.example", receipts: "" });
    enviarEmail.mockRejectedValue(new Error("red"));
    await expect(avisarOperadorPedidoNuevo("p1")).resolves.toBeUndefined();
    colas.length = 0;
    await expect(avisarOperadorPedidoNuevo("p1")).resolves.toBeUndefined();
  });
});

describe("aviso al local con pago en línea", () => {
  it("al crear el pedido se avisa salvo con pago en línea", () => {
    expect(avisoOperadorAlCrear("transferencia")).toBe(true);
    expect(avisoOperadorAlCrear("efectivo")).toBe(true);
    expect(avisoOperadorAlCrear("mercadopago")).toBe(false);
  });

  it("cuando se aprueba el cobro sale el mail al comprador y después el del local", async () => {
    const enLinea = { ...PEDIDO, pagoMetodo: "mercadopago", pagoEstado: "pagado" };
    colas.length = 0;
    colas.push(
      [enLinea], // mail al comprador: pedido
      [{ nombre: "Lámpara", cantidad: "2" }], // sus líneas
      [enLinea], // mail al local: pedido
      [{ nombre: "Centro", emailPedidos: "centro@tienda.cliente.example" }],
      [{ receiptsEmail: "" }],
      [{ nombre: "Lámpara", cantidad: "2" }],
    );
    await avisarCobro("p1", { antes: "pendiente", despues: "pagado", reversion: false, referencia: "r1" });
    expect(enviarEmail).toHaveBeenCalledTimes(2);
    expect(enviarEmail.mock.calls[0][0].to).toBe("ana@cliente.example");
    expect(enviarEmail.mock.calls[0][0].subject).toContain("con pago aprobado");
    expect(enviarEmail.mock.calls[0][0].text).toContain("Lámpara");
    expect(enviarEmail.mock.calls[0][0].idempotencyKey).toBe("pedido/p1/pago_recibido");
    expect(enviarEmail.mock.calls[1][0].to).toBe("centro@tienda.cliente.example");
    expect(enviarEmail.mock.calls[1][0].idempotencyKey).toBe("pedido/p1/operador");
  });

  it("un cobro rechazado no avisa al local", async () => {
    colas.length = 0;
    colas.push([{ ...PEDIDO, pagoMetodo: "mercadopago", pagoEstado: "fallido" }]);
    await avisarCobro("p1", { antes: "pendiente", despues: "fallido", reversion: false, referencia: "r1" });
    expect(enviarEmail).toHaveBeenCalledTimes(1);
    expect(enviarEmail.mock.calls[0][0].to).toBe("ana@cliente.example");
  });

  it("dos aprobaciones con otra referencia usan la misma clave: un solo mail de confirmación", async () => {
    for (const referencia of ["r1", "r2"]) {
      colas.length = 0;
      colas.push([{ ...PEDIDO, pagoMetodo: "mercadopago" }], [], [{ ...PEDIDO, pagoMetodo: "mercadopago" }], [], [], []);
      await avisarCobro("p1", { antes: "pendiente", despues: "pagado", reversion: false, referencia });
    }
    const claves = enviarEmail.mock.calls.map((c) => c[0].idempotencyKey).filter((k: string) => k.includes("pago_recibido"));
    expect(new Set(claves).size).toBe(1);
  });

  it("el pago rechazado lleva el enlace para reintentar", async () => {
    process.env.NEXT_PUBLIC_SITE_URL = "https://tienda.cliente.example";
    colas.length = 0;
    colas.push([{ ...PEDIDO, pagoMetodo: "mercadopago", pagoEstado: "fallido" }]);
    await avisarCobro("p1", { antes: "pendiente", despues: "fallido", reversion: false, referencia: "r1" });
    expect(enviarEmail.mock.calls[0][0].html).toContain("https://tienda.cliente.example/checkout?pedido=p1");
  });

  it("al crear un pedido con cobro en línea no sale el mail de pedido recibido", async () => {
    colas.length = 0;
    colas.push([{ ...PEDIDO, pagoMetodo: "mercadopago" }]);
    await avisarPedidoRecibido("p1");
    expect(enviarEmail).not.toHaveBeenCalled();
  });

  it("sin cobro en línea sí sale al crear", async () => {
    colas.length = 0;
    colas.push([PEDIDO], [{ nombre: "Lámpara", cantidad: "2" }]);
    await avisarPedidoRecibido("p1");
    expect(enviarEmail).toHaveBeenCalledTimes(1);
    expect(enviarEmail.mock.calls[0][0].idempotencyKey).toBe("pedido/p1/recibido");
  });
});

describe("venta sin stock en los avisos", () => {
  const SNAPSHOT = { modalidadId: "m1", nombre: "Modalidad 48 h", texto: "A pedido", plazoDias: 2, flujo: "a_confirmar" };

  it("recibido a confirmar: bajada sin cobro y el texto de la línea (del snapshot)", async () => {
    colas.length = 0;
    colas.push(
      [{ ...PEDIDO, pagoMetodo: "a_coordinar" }],
      [
        { nombre: "Panel", cantidad: "2", ventaSinStock: SNAPSHOT },
        { nombre: "Lámpara", cantidad: "1", ventaSinStock: null },
      ],
    );
    await avisarPedidoRecibido("p1");
    const { text } = enviarEmail.mock.calls[0][0];
    expect(text).toContain("no se realizó ningún cobro");
    expect(text).toContain("- Panel × 2 (A pedido)");
    expect(text).toContain("- Lámpara × 1\n");
  });

  it("un jsonb roto no rompe el mail: la línea sale sin texto y el pedido no queda a confirmar", async () => {
    colas.length = 0;
    colas.push([{ ...PEDIDO, pagoMetodo: "a_coordinar" }], [{ nombre: "Panel", cantidad: "2", ventaSinStock: { roto: true } }]);
    await avisarPedidoRecibido("p1");
    const { text } = enviarEmail.mock.calls[0][0];
    expect(text).toContain("- Panel × 2\n");
    expect(text).not.toContain("ningún cobro");
  });

  it("al local: la línea a pedido lleva su texto", async () => {
    cargar({ sucursalEmail: "centro@tienda.cliente.example", receipts: "" });
    colas[3] = [{ nombre: "Panel", cantidad: "2", ventaSinStock: SNAPSHOT }];
    await avisarOperadorPedidoNuevo("p1");
    expect(enviarEmail.mock.calls[0][0].text).toContain("- Panel × 2 (A pedido)");
  });
});

describe("links al sitio de origen del pedido", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("con sitio guardado, el mail al comprador linkea a ese host", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://cliente.example");
    colas.length = 0;
    colas.push([{ ...PEDIDO, pagoMetodo: "mercadopago", sitioOrigen: "https://tienda-b.example" }], [{ nombre: "Lámpara", cantidad: "1" }]);
    await avisarCobro("p1", { antes: "pendiente", despues: "fallido", reversion: false, referencia: "r1" });
    const o = enviarEmail.mock.calls[0][0];
    expect(o.text).toContain("https://tienda-b.example/mi-cuenta/pedidos");
    expect(o.text).toContain("https://tienda-b.example/checkout?pedido=p1");
    expect(o.text).not.toContain("cliente.example/mi-cuenta");
  });

  it("sin sitio guardado usa NEXT_PUBLIC_SITE_URL", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://cliente.example");
    colas.length = 0;
    colas.push([{ ...PEDIDO, pagoMetodo: "mercadopago", sitioOrigen: null }], [{ nombre: "Lámpara", cantidad: "1" }]);
    await avisarCobro("p1", { antes: "pendiente", despues: "fallido", reversion: false, referencia: "r1" });
    const o = enviarEmail.mock.calls[0][0];
    expect(o.text).toContain("https://cliente.example/checkout?pedido=p1");
  });

  it("el aviso al local también usa el sitio guardado en el pie", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://cliente.example");
    cargar({ sucursalEmail: "centro@tienda.cliente.example", receipts: "" });
    colas[0] = [{ ...PEDIDO, sitioOrigen: "https://tienda-b.example" }];
    await avisarOperadorPedidoNuevo("p1");
    const o = enviarEmail.mock.calls[0][0];
    expect(`${o.html}${o.text}`).toContain("https://tienda-b.example");
    expect(`${o.html}${o.text}`).not.toContain("https://cliente.example");
  });
});
