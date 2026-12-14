import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PedidoParaPago } from "@/lib/pedidos";
import { ErrorProveedor, type ProveedorPago } from "./tipos";

// Los textos de siempre son los de usted: la marca de estos tests trata de usted (el trato de vos se
// prueba en los módulos de textos). Pisa la marca por defecto de `test/setup-flags.ts` (Central, vos).
vi.mock("@/lib/marca", async () => {
  const base = await import("@/lib/marca-base");
  return { ...base, getMarca: vi.fn(async () => ({ ...base.MARCA_POR_DEFECTO, registro: "usted" as const })) };
});


/**
 * `cobrarPedido` es genérica: el procesador sale del medio del pedido. Acá se fija lo que MP no
 * puede probar: un pedido de OTRO procesador no se cobra por éste, y el motivo del 409 sin
 * credenciales no menciona a MP.
 */

const registrarCobro = vi.fn();
const reservarIntento = vi.fn(async (..._a: unknown[]) => ({ intentoId: "i1" }));
const getPedidoParaPago = vi.fn();
const getItemsParaAntifraude = vi.fn();
const crearPago = vi.fn();
const fijarReferenciaIntento = vi.fn();
const cerrarIntentoSinPago = vi.fn();
const registrarIntentoFallido = vi.fn();
const registrarErrorIntento = vi.fn();
const orden: string[] = [];

// Formas de pago del medio (migración 0073 del CRM). Por defecto, sin dato = todas las del procesador.
const medios = vi.hoisted(() => ({
  lista: null as null | { slug: string; opcionesCobro?: string[]; condicionesCuotas?: { cuotas: number; marcas?: string[] | null }[] }[],
}));
vi.mock("@/lib/medios-pago-repo", () => ({
  leerMediosPagoTolerante: async () => medios.lista ?? [{ slug: "mercadopago" }, { slug: "payway" }],
}));
vi.mock("@/lib/auth", () => ({
  identidadActual: async () => ({ clerkUserId: "user_1", cliente: null, email: "a@cliente.example" }),
}));
vi.mock("@/lib/rate-limit", () => ({ permitirAsync: async () => true }));
vi.mock("@/lib/pedidos", async (original) => ({
  motivoNoCobrable: (await original<typeof import("@/lib/pedidos")>()).motivoNoCobrable,
  reservarIntento: (...a: unknown[]) => reservarIntento(...a),
  getPedidoParaPago: (...a: unknown[]) => getPedidoParaPago(...a),
  getItemsParaAntifraude: (...a: unknown[]) => getItemsParaAntifraude(...a),
  registrarCobro: (...a: unknown[]) => registrarCobro(...a),
  registrarIntentoFallido: (...a: unknown[]) => registrarIntentoFallido(...a),
  registrarErrorIntento: (...a: unknown[]) => registrarErrorIntento(...a),
  fijarReferenciaIntento: (...a: unknown[]) => fijarReferenciaIntento(...a),
  cerrarIntentoSinPago: (...a: unknown[]) => cerrarIntentoSinPago(...a),
}));
vi.mock("./intento-abierto", () => ({ resolverIntentoAbierto: async () => "en_curso" }));

/**
 * Procesadores de prueba: `cobrarPedido` recibe el id y arma el proveedor ligado a la cuenta del pedido
 * con `proveedorPago(id, cuenta)`. Acá esa fábrica devuelve el doble registrado con ese id. La elección
 * de la cuenta se prueba aparte (cobrar.cuenta.test.ts): acá toda cuenta es "igz" y está configurada
 * mientras `configurado` sea true.
 */
const falsos = vi.hoisted(() => new Map<string, import("./tipos").ProveedorPago>());
const cuentas = vi.hoisted(() => ({ configurado: true }));
vi.mock("@/lib/pagos", async (orig) => ({
  ...(await orig<typeof import("@/lib/pagos")>()),
  proveedorPago: (id: string, cuenta: string) => {
    const p = falsos.get(id);
    return p ? { ...p, cuenta } : null;
  },
  rasgosProcesador: (id: string) => {
    const p = falsos.get(id);
    return p
      ? { requiereBin: Boolean(p.requiereBin), requiereAntifraude: Boolean(p.requiereAntifraude), conWebhook: false }
      : null;
  },
}));
vi.mock("./credenciales", async (orig) => ({
  ...(await orig<typeof import("./credenciales")>()),
  hayCuentaConfigurada: () => cuentas.configurado,
}));
vi.mock("./cuentas-sucursales", () => ({
  cuentaParaCobrar: async () =>
    cuentas.configurado ? { ok: true, cuenta: "igz", prevista: "igz", fallback: false } : { ok: false, motivo: "sin_cuenta" },
  proveedorDeIntento: async () => null,
}));

import { cobrarPedido } from "./cobrar";

let configurado = true;
const otro: ProveedorPago = {
  id: "otroprocesador",
  cuenta: "igz",
  configurado: () => configurado,
  crearPago: (...a: unknown[]) => crearPago(...a),
  consultarPago: async () => {
    throw new Error("no se usa");
  },
  cancelarPago: async () => {
    throw new Error("no se usa");
  },
};

/** Registra el doble con su id y cobra con ese procesador (la ruta pasa el id, no el proveedor). */
function procesador(p: ProveedorPago): string {
  falsos.set(p.id, p);
  return p.id;
}

const pagar = () =>
  cobrarPedido(
    procesador(otro),
    new Request("https://tienda.example/api/pagos/otroprocesador", {
      method: "POST",
      body: JSON.stringify({ pedidoId: "p1", token: "tok", cuotas: 1 }),
    }),
  );

const pedido = (pagoMetodo: string): PedidoParaPago => ({
  id: "p1", numero: "PED-1", total: 100, pagoEstado: "pendiente", pagoMetodo,
  clienteEmail: null, facturacionTipoDoc: null, facturacionNroDoc: null,
  cuotas: 1, estado: "pendiente", creadoEn: new Date(),
  contactoNombre: "Ana Gomez", contactoTelefono: "2235550100", entregaTipo: "retiro",
  entregaCiudad: null, entregaDireccion: null, facturacionDomicilio: null,
});

beforeEach(() => {
  configurado = true;
  cuentas.configurado = true;
  falsos.clear();
  for (const f of [registrarCobro, getPedidoParaPago, getItemsParaAntifraude, crearPago, fijarReferenciaIntento, cerrarIntentoSinPago, registrarIntentoFallido, registrarErrorIntento]) f.mockReset();
  orden.length = 0;
  medios.lista = null;
  for (const f of [fijarReferenciaIntento, cerrarIntentoSinPago, registrarIntentoFallido, registrarErrorIntento]) f.mockResolvedValue(undefined);
  crearPago.mockResolvedValue({ estado: "pagado", referencia: "r1", detalle: "ok" });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("cobrarPedido — procesador genérico", () => {
  it("un pedido cuyo medio lo cobra OTRO procesador no se cobra por éste (mismo 404 que uno ajeno)", async () => {
    getPedidoParaPago.mockResolvedValue(pedido("mercadopago")); // procesadorDeMedio = mercadopago ≠ otroprocesador
    const r = await pagar();
    expect(r.status).toBe(404);
    expect(crearPago).not.toHaveBeenCalled();
    expect(registrarCobro).not.toHaveBeenCalled();
  });

  it("sin ninguna cuenta configurada → 409 con motivo genérico (no mp_no_configurado)", async () => {
    configurado = false;
    cuentas.configurado = false;
    const r = await pagar();
    expect(r.status).toBe(409);
    expect((await r.json()).motivo).toBe("procesador_no_configurado");
    expect(getPedidoParaPago).not.toHaveBeenCalled();
  });
});

/** Un procesador que conoce la referencia ANTES de cobrar y exige el BIN (Payway). */
const conReferencia = (): ProveedorPago & { requiereBin: boolean } => ({
  ...otro,
  id: "payway",
  requiereBin: true,
  referenciaDeIntento: (id: string) => `ref-${id}`,
});

const sinReferencia: ProveedorPago = { ...otro, id: "payway" };

const pagarCon = (p: ProveedorPago, body: Record<string, unknown> = {}) =>
  cobrarPedido(
    procesador(p),
    new Request("https://tienda.example/api/pagos/otroprocesador", {
      method: "POST",
      body: JSON.stringify({ pedidoId: "p1", token: "tok", cuotas: 1, bin: "450799", ...body }),
    }),
  );

describe("cobrarPedido — referencia del intento antes de cobrar", () => {
  beforeEach(() => {
    getPedidoParaPago.mockResolvedValue(pedido("payway"));
  });

  it("graba la referencia en el intento ANTES de llamar al procesador y le pasa intentoId y bin", async () => {
    fijarReferenciaIntento.mockImplementation(async () => void orden.push("fijar"));
    crearPago.mockImplementation(async () => {
      orden.push("crear");
      return { estado: "pagado", referencia: "ref-i1", detalle: "ok" };
    });
    const r = await pagarCon(conReferencia());
    expect(r.status).toBe(200);
    expect(orden).toEqual(["fijar", "crear"]);
    expect(fijarReferenciaIntento).toHaveBeenCalledWith("i1", "ref-i1");
    expect(crearPago).toHaveBeenCalledWith(expect.objectContaining({ intentoId: "i1", bin: "450799" }));
  });

  it("cobro aprobado pero falla registrarlo en la base: responde 'pagado' igual (no 'no pudimos procesar')", async () => {
    crearPago.mockResolvedValue({ estado: "pagado", referencia: "ref-i1", detalle: "ok" });
    registrarCobro.mockRejectedValue(new Error("DB caída"));
    const r = await pagarCon(conReferencia());
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ estado: "pagado" });
    expect(registrarIntentoFallido).not.toHaveBeenCalled();
  });

  it("timeout o 5xx del procesador: el intento queda abierto CON referencia (no se descarta) para consultarlo", async () => {
    crearPago.mockRejectedValue(new ErrorProveedor("Payway respondió 503", 503));
    const r = await pagarCon(conReferencia());
    expect(r.status).toBe(502);
    expect(fijarReferenciaIntento).toHaveBeenCalledTimes(1);
    expect(cerrarIntentoSinPago).not.toHaveBeenCalled();
    expect(registrarIntentoFallido).toHaveBeenCalledWith("p1", expect.any(String), undefined);
  });

  it("rechazo del request (4xx): seguro que no hay pago, el intento se cierra aunque ya tenga referencia", async () => {
    crearPago.mockRejectedValue(new ErrorProveedor("Payway respondió 400", 400));
    const r = await pagarCon(conReferencia());
    expect(r.status).toBe(502);
    expect(cerrarIntentoSinPago).toHaveBeenCalledWith("i1", expect.any(String));
  });

  it("si no se puede grabar la referencia NO se cobra (sin ella un timeout podría duplicar el cobro)", async () => {
    fijarReferenciaIntento.mockRejectedValue(new Error("db caída"));
    const r = await pagarCon(conReferencia());
    expect(r.status).toBe(502);
    expect(crearPago).not.toHaveBeenCalled();
  });

  it("5xx: guarda el diagnóstico saneado y su HTTP en el intento ANTES de registrar el fallo", async () => {
    registrarErrorIntento.mockImplementation(async () => void orden.push("error"));
    registrarIntentoFallido.mockImplementation(async () => void orden.push("fallido"));
    crearPago.mockRejectedValue(new ErrorProveedor("Payway respondió 503", 503, "message: internal_error"));
    await pagarCon(conReferencia());
    expect(registrarErrorIntento).toHaveBeenCalledWith("i1", { detalle: "message: internal_error", status: 503 });
    expect(orden.indexOf("error")).toBeLessThan(orden.indexOf("fallido"));
  });

  it("si guardar el diagnóstico falla, la respuesta al comprador no cambia", async () => {
    registrarErrorIntento.mockRejectedValue(new Error("db caída"));
    crearPago.mockRejectedValue(new ErrorProveedor("Payway respondió 400", 400, "message: x"));
    const r = await pagarCon(conReferencia());
    expect(r.status).toBe(502);
    expect(cerrarIntentoSinPago).toHaveBeenCalledWith("i1", expect.any(String));
  });

  it("estado pendiente recuperado con errorProveedor (Payway 5xx): lo guarda en el intento", async () => {
    crearPago.mockResolvedValue({
      estado: "pendiente",
      referencia: "ref-i1",
      detalle: "sin_respuesta_de_payway",
      errorProveedor: { detalle: "message: boom", status: 503 },
    });
    await pagarCon(conReferencia());
    expect(registrarErrorIntento).toHaveBeenCalledWith("i1", { detalle: "message: boom", status: 503 });
  });

  it("sin errorProveedor en el estado no se guarda nada", async () => {
    await pagarCon(conReferencia());
    expect(registrarErrorIntento).not.toHaveBeenCalled();
  });

  it("timeout: texto fijo y sin status", async () => {
    crearPago.mockRejectedValue(Object.assign(new Error("agotado"), { name: "TimeoutError" }));
    await pagarCon(conReferencia());
    expect(registrarErrorIntento).toHaveBeenCalledWith("i1", { detalle: "tiempo de espera agotado", status: null });
  });

  it("no se pudo anotar la referencia: queda 'no_se_pudo_anotar_referencia'", async () => {
    fijarReferenciaIntento.mockRejectedValue(new Error("db caída"));
    await pagarCon(conReferencia());
    expect(registrarErrorIntento).toHaveBeenCalledWith("i1", { detalle: "no_se_pudo_anotar_referencia", status: null });
  });

  it("un procesador sin referenciaDeIntento (Mercado Pago) no toca la referencia del intento", async () => {
    await pagarCon(sinReferencia);
    expect(fijarReferenciaIntento).not.toHaveBeenCalled();
    expect(crearPago).toHaveBeenCalledWith(expect.not.objectContaining({ bin: expect.anything() }));
  });
});

describe("cobrarPedido — bin", () => {
  beforeEach(() => {
    getPedidoParaPago.mockResolvedValue(pedido("payway"));
  });

  it.each([[undefined], [""], ["12345"], ["1234567"], ["45079a"], [450799]])(
    "si el procesador lo requiere, un bin inválido (%j) corta con 400 antes de reservar o cobrar",
    async (bin) => {
      const r = await pagarCon(conReferencia(), { bin });
      expect(r.status).toBe(400);
      expect(crearPago).not.toHaveBeenCalled();
      expect(fijarReferenciaIntento).not.toHaveBeenCalled();
    },
  );

  it("si el procesador no lo requiere, el bin del body se ignora", async () => {
    await pagarCon(sinReferencia, { bin: "no-importa" });
    expect(crearPago).toHaveBeenCalledWith(expect.not.objectContaining({ bin: expect.anything() }));
  });
});

describe("cobrarPedido — datos del control de fraude", () => {
  const conAntifraude = (): ProveedorPago => ({ ...conReferencia(), requiereAntifraude: true });
  const items = [{ sku: "LED-9W", nombre: "Lampara LED", cantidad: 2, total: 100 }];

  beforeEach(() => {
    getPedidoParaPago.mockResolvedValue({
      ...pedido("payway"),
      clienteEmail: "comprador@cliente.example",
      entregaTipo: "envio",
      entregaCiudad: "Mar del Plata",
      entregaDireccion: "Calle Falsa 123",
    });
    getItemsParaAntifraude.mockResolvedValue(items);
  });

  it("arma los datos desde el pedido y la sesión (nunca del body) y se los pasa al procesador", async () => {
    const r = await pagarCon(conAntifraude(), { antifraude: { email: "intruso@cliente.example" }, monto: 1 });
    expect(r.status).toBe(200);
    expect(getItemsParaAntifraude).toHaveBeenCalledWith("p1");
    expect(crearPago).toHaveBeenCalledWith(
      expect.objectContaining({
        monto: 100,
        antifraude: expect.objectContaining({
          clienteId: "user_1",
          email: "comprador@cliente.example",
          nombre: "Ana Gomez",
          telefono: "2235550100",
          entrega: { tipo: "envio", ciudad: "Mar del Plata", direccion: "Calle Falsa 123" },
          items,
        }),
      }),
    );
  });

  it("sin productos o sin correo corta antes de reservar y de cobrar, con un mensaje en usted", async () => {
    getItemsParaAntifraude.mockResolvedValue([]);
    const r = await pagarCon(conAntifraude());
    expect(r.status).toBe(422);
    expect((await r.json()).error).toMatch(/Revise su correo/);
    expect(fijarReferenciaIntento).not.toHaveBeenCalled();
    expect(crearPago).not.toHaveBeenCalled();
  });

  it("un procesador que no lo pide (Mercado Pago) no lee los productos ni recibe el bloque", async () => {
    await pagarCon(conReferencia());
    expect(getItemsParaAntifraude).not.toHaveBeenCalled();
    expect(crearPago.mock.calls[0][0]).not.toHaveProperty("antifraude");
  });
});

describe("cobrarPedido — forma de pago habilitada (migración 0073 del CRM)", () => {
  const mp = { ...otro, id: "mercadopago" };
  beforeEach(() => {
    getPedidoParaPago.mockResolvedValue(pedido("mercadopago"));
    reservarIntento.mockClear();
  });

  it("crédito deshabilitado: 422 en usted, sin reservar intento ni llamar al procesador", async () => {
    medios.lista = [{ slug: "mercadopago", opcionesCobro: ["debito", "cuenta_mp"] }];
    const r = await pagarCon(mp, { metodoPagoId: "visa" });
    expect(r.status).toBe(422);
    expect(await r.json()).toEqual({
      error: "Esa forma de pago no está disponible para este medio. Elija otra forma de pago u otro medio de pago.",
      motivo: "opcion_no_habilitada",
    });
    expect(crearPago).not.toHaveBeenCalled();
    expect(reservarIntento).not.toHaveBeenCalled();
  });

  it("en una marca que trata de vos, el mismo rechazo le habla de vos", async () => {
    const { getMarca } = await import("@/lib/marca");
    const { MARCA_POR_DEFECTO } = await import("@/lib/marca-base");
    vi.mocked(getMarca).mockResolvedValue({ ...MARCA_POR_DEFECTO, registro: "vos" });
    try {
      medios.lista = [{ slug: "mercadopago", opcionesCobro: ["debito", "cuenta_mp"] }];
      const r = await pagarCon(mp, { metodoPagoId: "visa" });
      expect(r.status).toBe(422);
      expect((await r.json()).error).toBe(
        "Esa forma de pago no está disponible para este medio. Elegí otra forma de pago u otro medio de pago.",
      );
    } finally {
      vi.mocked(getMarca).mockResolvedValue({ ...MARCA_POR_DEFECTO, registro: "usted" });
    }
  });

  it("débito habilitado: se cobra normal", async () => {
    medios.lista = [{ slug: "mercadopago", opcionesCobro: ["debito"] }];
    const r = await pagarCon(mp, { metodoPagoId: "debvisa" });
    expect(r.status).toBe(200);
    expect(crearPago).toHaveBeenCalledTimes(1);
  });

  it("un id desconocido cuenta como crédito: con crédito deshabilitado se rechaza", async () => {
    medios.lista = [{ slug: "mercadopago", opcionesCobro: ["debito"] }];
    expect((await pagarCon(mp, { metodoPagoId: "marca-nueva" })).status).toBe(422);
    expect(crearPago).not.toHaveBeenCalled();
  });

  it("Payway: débito deshabilitado rechaza un id de débito", async () => {
    getPedidoParaPago.mockResolvedValue(pedido("payway"));
    medios.lista = [{ slug: "payway", opcionesCobro: ["credito"] }];
    expect((await pagarCon(conReferencia(), { metodoPagoId: "31" })).status).toBe(422);
    expect(crearPago).not.toHaveBeenCalled();
  });

  it("medio ausente o lectura fallida: 502, falla cerrado y no cobra", async () => {
    medios.lista = [];
    const r = await pagarCon(mp, { metodoPagoId: "visa" });
    expect(r.status).toBe(502);
    expect((await r.json()).error).toBe("No pudimos verificar el medio de pago. Inténtelo de nuevo en unos minutos.");
    expect(crearPago).not.toHaveBeenCalled();
    expect(reservarIntento).not.toHaveBeenCalled();
  });

  it("pedido ya pagado: responde pagado sin mirar las formas de pago", async () => {
    medios.lista = [{ slug: "mercadopago", opcionesCobro: [] }];
    getPedidoParaPago.mockResolvedValue({ ...pedido("mercadopago"), pagoEstado: "pagado" });
    const r = await pagarCon(mp, { metodoPagoId: "visa" });
    expect(await r.json()).toMatchObject({ estado: "pagado", yaEstaba: true });
  });
});

describe("cobrarPedido — cuotas con Payway (rebanada 5 de cuotas-en-el-formulario)", () => {
  beforeEach(() => {
    reservarIntento.mockClear();
  });

  it("9 cuotas que no son sin interés del admin (pedido en 1 pago): 422 sin reservar intento ni llamar a Payway", async () => {
    getPedidoParaPago.mockResolvedValue(pedido("payway"));
    const r = await pagarCon(conReferencia(), { metodoPagoId: "1", cuotas: 9 });
    expect(r.status).toBe(422);
    expect((await r.json()).motivo).toBe("cuotas_no_disponibles");
    expect(reservarIntento).not.toHaveBeenCalled();
    expect(crearPago).not.toHaveBeenCalled();
  });

  it("6 cuotas sólo Visa y Mastercard con una Naranja (id 24): 422 marca_no_permitida, sin cobrar", async () => {
    getPedidoParaPago.mockResolvedValue({ ...pedido("payway"), cuotas: 6 });
    medios.lista = [{ slug: "payway", condicionesCuotas: [{ cuotas: 6, marcas: ["visa", "mastercard"] }] }];
    const r = await pagarCon(conReferencia(), { metodoPagoId: "24", cuotas: 6 });
    expect(r.status).toBe(422);
    expect((await r.json()).motivo).toBe("marca_no_permitida");
    expect(reservarIntento).not.toHaveBeenCalled();
    expect(crearPago).not.toHaveBeenCalled();
  });

  it("la marca sale del id de Payway: Visa crédito (id 1) en 6 cuotas de esa condición se cobra", async () => {
    getPedidoParaPago.mockResolvedValue({ ...pedido("payway"), cuotas: 6 });
    medios.lista = [{ slug: "payway", condicionesCuotas: [{ cuotas: 6, marcas: ["visa", "mastercard"] }] }];
    const r = await pagarCon(conReferencia(), { metodoPagoId: "1", cuotas: 6 });
    expect(r.status).toBe(200);
    expect(crearPago).toHaveBeenCalledTimes(1);
    expect(crearPago.mock.calls[0][0]).toMatchObject({ cuotas: 6 });
  });
});

/**
 * Pedido que dejó de reservar (pago en línea abandonado, change `pedidos-abandonados`): al retomarlo,
 * `reservarIntento` revalida stock y cupón con lock. Si no alcanzan, 409 en el trato de la marca, sin
 * abrir intento ni llamar al procesador.
 */
describe("cobrarPedido — revalidación al retomar el cobro", () => {
  beforeEach(() => {
    getPedidoParaPago.mockResolvedValue(pedido("payway"));
    reservarIntento.mockClear();
  });

  it("sin stock: 409 sin_stock con los ids y el texto en usted; no llama al procesador", async () => {
    reservarIntento.mockResolvedValueOnce({ sinStock: ["42", "7"] } as never);
    const r = await pagarCon(conReferencia());
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({
      error: "Uno o más productos de su pedido ya no tienen stock suficiente. Vuelva al carrito para revisarlo.",
      motivo: "sin_stock",
      ids: ["42", "7"],
    });
    expect(crearPago).not.toHaveBeenCalled();
    expect(fijarReferenciaIntento).not.toHaveBeenCalled();
    expect(registrarIntentoFallido).not.toHaveBeenCalled();
  });

  it("unidades de campaña agotadas: mismo 409 sin_stock", async () => {
    reservarIntento.mockResolvedValueOnce({ sinStock: ["42"], motivo: "unidades_campania" } as never);
    const r = await pagarCon(conReferencia());
    expect(r.status).toBe(409);
    expect((await r.json()).motivo).toBe("sin_stock");
    expect(crearPago).not.toHaveBeenCalled();
  });

  it("cupón usado por otro pedido: 409 cupon_no_vigente; no llama al procesador", async () => {
    reservarIntento.mockResolvedValueOnce({ cuponNoVigente: true } as never);
    const r = await pagarCon(conReferencia());
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({
      error: "El cupón de su pedido ya no está disponible. Vuelva al carrito para revisarlo.",
      motivo: "cupon_no_vigente",
    });
    expect(crearPago).not.toHaveBeenCalled();
  });

  it("en una marca que trata de vos, el 409 le habla de vos", async () => {
    const { getMarca } = await import("@/lib/marca");
    const base = await import("@/lib/marca-base");
    vi.mocked(getMarca).mockResolvedValueOnce({ ...base.MARCA_POR_DEFECTO, registro: "vos" });
    reservarIntento.mockResolvedValueOnce({ sinStock: ["42"] } as never);
    const r = await pagarCon(conReferencia());
    expect((await r.json()).error).toBe(
      "Uno o más productos de tu pedido ya no tienen stock suficiente. Volvé al carrito para revisarlo.",
    );
  });
});
