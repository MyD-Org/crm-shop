import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Webhook de Nave por el camino genérico (`/api/pagos/nave/webhook`). El aviso trae en la URL el id de
 * NUESTRO intento (`i`) y su firma (`f`, HMAC con la clave de webhook de la cuenta); la referencia sale de
 * la base y el estado, de la API de Nave (host fijo). El payload nunca decide nada y su
 * `payment_check_url` jamás se sigue. Proveedor y firma reales; `fetch`, la base, los pedidos y el rate
 * limit son dobles. Fixtures provisorios (doc pública + plugin oficial) hasta la rebanada R6.
 */

import aviso from "./__fixtures__/nave/webhook-aviso.json";
import prPendiente from "./__fixtures__/nave/pr-pending-sin-attempts.json";
import prRechazoYAprobado from "./__fixtures__/nave/pr-processed-rechazo-y-aprobado.json";
import aprobadoGalicia3 from "./__fixtures__/nave/pago-aprobado-credito-galicia-3-sin-interes.json";
import rechazado from "./__fixtures__/nave/pago-rechazado.json";

const intentoPorId = vi.fn();
const registrarCobro = vi.fn();
vi.mock("@/lib/pedidos", () => ({
  intentoPorId: (...a: unknown[]) => intentoPorId(...a),
  registrarCobro: (...a: unknown[]) => registrarCobro(...a),
  cuentaDelIntentoPorReferencia: async () => null,
  cuentaDelPedido: async () => null,
  pedidoDelPago: async () => null,
}));
const permitirAsync = vi.fn<(clave: string, max: number, ventana: number) => Promise<boolean>>(async () => true);
vi.mock("@/lib/rate-limit", () => ({
  permitirAsync: (clave: string, max: number, ventana: number) => permitirAsync(clave, max, ventana),
}));
vi.mock("@/lib/tenant", () => ({ shopTenantId: () => "tenant-ejemplo" }));
vi.mock("@/lib/sucursales-repo", async (orig) => ({
  ...(await orig<typeof import("@/lib/sucursales-repo")>()),
  cuentaDeLaTienda: () => null,
}));
vi.mock("@/db", () => ({
  getDb: () => ({
    select: () => ({
      from: () => ({
        where: async () => [
          { slug: "igz", activa: true, predeterminada: true },
          { slug: "mdp", activa: true, predeterminada: false },
        ],
      }),
    }),
  }),
}));

import { procesarWebhook } from "./webhook";
import { limpiarMemoCuentas } from "./cuentas-sucursales";
import { firmaIntento } from "./nave-estados";
import { AUTH_NAVE, BASES_NAVE, RUTA_INTENCION, RUTA_PAGO } from "./nave-hosts";
import { _reiniciarTokensNave } from "./nave-token";

const CLAVES = { igz: "clave-webhook-igz", mdp: "clave-webhook-mdp" };
const INTENTO = aviso.external_payment_id;
const PR = prRechazoYAprobado.id;
const API = BASES_NAVE.sandbox.api;
const PAGOS = BASES_NAVE.sandbox.pagos;
const IP = "203.0.113.5";

const json = (status: number, cuerpo: unknown) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { "Content-Type": "application/json" } });

/** Intención y pagos que "tiene" Nave en cada test. */
let intencion: unknown = prRechazoYAprobado;
const pagos: Record<string, unknown> = {
  [aprobadoGalicia3.id]: aprobadoGalicia3,
  [rechazado.id]: rechazado,
};

const fetchMock = vi.fn(async (url: string | URL | Request) => {
  const u = String(url);
  if (u === AUTH_NAVE.sandbox) return json(200, { access_token: "token-de-prueba", expires_in: 3600 });
  if (u === `${API}${RUTA_INTENCION}${PR}`) return json(200, intencion);
  if (u.startsWith(`${PAGOS}${RUTA_PAGO}`)) {
    const p = pagos[u.slice(`${PAGOS}${RUTA_PAGO}`.length)];
    return p ? json(200, p) : json(404, {});
  }
  throw new Error(`fetch no previsto: ${u}`);
});

/** Aviso como lo manda Nave a la `notification_url` del intento (`f` = null: sin firma, como en el alta). */
function avisoNave(o: { i?: string; f?: string | null; cuerpo?: unknown } = {}) {
  const i = o.i ?? INTENTO;
  const f = o.f === undefined ? firmaIntento(CLAVES.mdp, i) : o.f;
  const qs = f === null ? "" : `?i=${encodeURIComponent(i)}&f=${encodeURIComponent(f)}`;
  return new Request(`https://tienda.example/api/pagos/nave/webhook${qs}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `${IP}, 10.0.0.1` },
    body: JSON.stringify(o.cuerpo ?? aviso),
  });
}

const intento = (extra: Record<string, unknown> = {}) => ({
  id: INTENTO,
  orderId: "p1",
  referencia: PR,
  estado: "pendiente",
  cuenta: "mdp",
  creadoEn: new Date(Date.now() - 60_000),
  sucursal: "mdp",
  facturaSucursal: null,
  ...extra,
});

const urls = () => fetchMock.mock.calls.map(([u]) => String(u));
const salientesANave = () => urls().filter((u) => u !== AUTH_NAVE.sandbox);

let error: ReturnType<typeof vi.spyOn>;
let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  limpiarMemoCuentas();
  _reiniciarTokensNave();
  vi.stubEnv("NAVE_ENTORNO", "sandbox");
  for (const s of ["IGZ", "MDP"] as const) {
    vi.stubEnv(`NAVE_CLIENT_ID_${s}`, `id-${s}`);
    vi.stubEnv(`NAVE_CLIENT_SECRET_${s}`, `secreto-${s}`);
    vi.stubEnv(`NAVE_POS_ID_${s}`, `pos-${s}`);
    vi.stubEnv(`NAVE_WEBHOOK_KEY_${s}`, CLAVES[s.toLowerCase() as "igz" | "mdp"]);
  }
  vi.stubGlobal("fetch", fetchMock);
  intencion = prRechazoYAprobado;
  intentoPorId.mockResolvedValue(intento());
  registrarCobro.mockResolvedValue(true);
  permitirAsync.mockResolvedValue(true);
  error = vi.spyOn(console, "error").mockImplementation(() => {});
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  fetchMock.mockClear();
  intentoPorId.mockReset();
  registrarCobro.mockReset();
  permitirAsync.mockReset();
});

describe("procesarWebhook nave — aviso firmado", () => {
  it("firma válida: consulta la intención y sus pagos en los hosts fijos y registra el aprobado", async () => {
    const r = await procesarWebhook("nave", avisoNave());
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, cambio: true });
    expect(intentoPorId).toHaveBeenCalledWith("nave", INTENTO);
    expect(salientesANave()[0]).toBe(`${API}${RUTA_INTENCION}${PR}`);
    expect(salientesANave().every((u) => u.startsWith(API) || u.startsWith(PAGOS))).toBe(true);
    expect(registrarCobro).toHaveBeenCalledWith("p1", expect.objectContaining({ proveedor: "nave", referencia: PR, estado: "pagado" }));
  });

  it("payment_check_url maliciosa: jamás se le pide nada a evil.example", async () => {
    await procesarWebhook("nave", avisoNave());
    expect(urls().some((u) => u.includes("evil.example"))).toBe(false);
    expect(JSON.stringify([...error.mock.calls, ...warn.mock.calls])).not.toContain("evil.example");
  });

  it("el payload dice aprobado pero la API dice PENDING: sigue pendiente", async () => {
    intencion = prPendiente;
    const r = await procesarWebhook("nave", avisoNave({ cuerpo: { ...aviso, status: "APPROVED" } }));
    expect(r.status).toBe(200);
    expect(registrarCobro).toHaveBeenCalledWith("p1", expect.objectContaining({ estado: "pendiente" }));
  });

  it("aviso repetido (registrarCobro no cambia nada): 200 sin error", async () => {
    registrarCobro.mockResolvedValue(false);
    const r = await procesarWebhook("nave", avisoNave());
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, cambio: false });
  });

  it("firma inválida: 401, sin llamadas salientes, sin leer el intento ni tocar el pedido", async () => {
    const r = await procesarWebhook("nave", avisoNave({ f: firmaIntento("clave-ajena", INTENTO) }));
    expect(r.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(intentoPorId).not.toHaveBeenCalled();
    expect(registrarCobro).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledTimes(1);
  });

  it("firma válida de OTRA cuenta (igz) para un intento de mdp: 401 sin llamadas salientes", async () => {
    const r = await procesarWebhook("nave", avisoNave({ f: firmaIntento(CLAVES.igz, INTENTO) }));
    expect(r.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(registrarCobro).not.toHaveBeenCalled();
  });

  it("firma presente pero inválida no cae al camino sin firma", async () => {
    const r = await procesarWebhook("nave", avisoNave({ f: "x" }));
    expect(r.status).toBe(401);
    expect(intentoPorId).not.toHaveBeenCalled();
  });

  it("intento inexistente: 200 ignorado, sin llamadas salientes", async () => {
    intentoPorId.mockResolvedValue(null);
    const r = await procesarWebhook("nave", avisoNave());
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: true, ignorado: expect.any(String) });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("intento todavía sin referencia (carrera con la creación): 500 para que Nave reintente", async () => {
    intentoPorId.mockResolvedValue(intento({ referencia: null }));
    const r = await procesarWebhook("nave", avisoNave());
    expect(r.status).toBe(500);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("intento ya terminado: se consulta igual (puede venir una reversión)", async () => {
    intentoPorId.mockResolvedValue(intento({ estado: "pagado" }));
    expect((await procesarWebhook("nave", avisoNave())).status).toBe(200);
    expect(registrarCobro).toHaveBeenCalledTimes(1);
  });

  it("external_payment_id distinto de i: aviso en el log y manda el de la URL firmada", async () => {
    const otro = "3f9d2c41-8e7b-4a65-b0c2-bbbbbbbb0009";
    expect((await procesarWebhook("nave", avisoNave({ cuerpo: { ...aviso, external_payment_id: otro } }))).status).toBe(200);
    expect(intentoPorId).toHaveBeenCalledWith("nave", INTENTO);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("external_payment_id"));
  });

  it("error de Nave al consultar: 500 (Nave reintenta)", async () => {
    intencion = undefined;
    fetchMock.mockImplementationOnce(async () => json(200, { access_token: "t", expires_in: 3600 }));
    fetchMock.mockImplementationOnce(async () => json(503, {}));
    expect((await procesarWebhook("nave", avisoNave())).status).toBe(500);
    expect(registrarCobro).not.toHaveBeenCalled();
  });
});

describe("procesarWebhook nave — rate limit", () => {
  it("por IP, 60 por minuto, ANTES de todo: 429 sin llamadas salientes", async () => {
    permitirAsync.mockImplementation(async (clave) => !clave.startsWith("webhook:nave:ip:"));
    const r = await procesarWebhook("nave", avisoNave());
    expect(r.status).toBe(429);
    expect(permitirAsync).toHaveBeenCalledWith(`webhook:nave:ip:${IP}`, 60, 60_000);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(intentoPorId).not.toHaveBeenCalled();
  });

  it("por intento en el aviso sin firma, 6 por minuto: 429 sin llamadas salientes", async () => {
    permitirAsync.mockImplementation(async (clave) => !clave.startsWith("webhook:nave:intento:"));
    const r = await procesarWebhook("nave", avisoNave({ f: null }));
    expect(r.status).toBe(429);
    expect(permitirAsync).toHaveBeenCalledWith(`webhook:nave:intento:${INTENTO}`, 6, 60_000);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("Mercado Pago no pasa por el rate limit nuevo", async () => {
    await procesarWebhook("mercadopago", new Request("https://tienda.example/api/pagos/mercadopago/webhook", { method: "POST", body: "{}" }));
    expect(permitirAsync).not.toHaveBeenCalled();
  });
});

describe("procesarWebhook nave — aviso sin firma (URL del alta)", () => {
  it("UUID de un intento pendiente reciente con referencia: consulta con la cuenta del intento y registra", async () => {
    const r = await procesarWebhook("nave", avisoNave({ f: null }));
    expect(r.status).toBe(200);
    expect(intentoPorId).toHaveBeenCalledWith("nave", INTENTO);
    expect(salientesANave()[0]).toBe(`${API}${RUTA_INTENCION}${PR}`);
    expect(registrarCobro).toHaveBeenCalledWith("p1", expect.objectContaining({ referencia: PR, estado: "pagado" }));
  });

  it("id que no es UUID: 200 ignorado sin leer la base", async () => {
    const r = await procesarWebhook("nave", avisoNave({ f: null, cuerpo: { ...aviso, external_payment_id: "no-es-uuid" } }));
    expect(r.status).toBe(200);
    expect(intentoPorId).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("cuerpo que no es JSON: 200 ignorado", async () => {
    const req = new Request("https://tienda.example/api/pagos/nave/webhook", { method: "POST", body: "no json" });
    expect((await procesarWebhook("nave", req)).status).toBe(200);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("id desconocido: 200 ignorado sin llamadas salientes", async () => {
    intentoPorId.mockResolvedValue(null);
    expect((await procesarWebhook("nave", avisoNave({ f: null }))).status).toBe(200);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["ya pagado", { estado: "pagado" }],
    ["sin referencia", { referencia: null }],
    ["de más de 3 días", { creadoEn: new Date(Date.now() - 3 * 24 * 60 * 60_000 - 1000) }],
  ])("intento %s: 200 ignorado sin llamadas salientes", async (_, extra) => {
    intentoPorId.mockResolvedValue(intento(extra));
    const r = await procesarWebhook("nave", avisoNave({ f: null }));
    expect(r.status).toBe(200);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(registrarCobro).not.toHaveBeenCalled();
  });
});

describe("procesarWebhook nave — medio inerte", () => {
  it("sin credenciales (sin entorno): firmado = 401, sin firma = 200; nunca una llamada saliente ni 5xx", async () => {
    vi.stubEnv("NAVE_ENTORNO", "");
    const firmado = await procesarWebhook("nave", avisoNave());
    const sinFirma = await procesarWebhook("nave", avisoNave({ f: null }));
    expect(firmado.status).toBe(401);
    expect(sinFirma.status).toBe(200);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(registrarCobro).not.toHaveBeenCalled();
  });
});
