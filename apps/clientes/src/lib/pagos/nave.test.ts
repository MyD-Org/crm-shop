/**
 * Adaptador HTTP de Nave con `fetch` simulado. Fixtures provisorios (doc pública + plugin oficial)
 * hasta la rebanada R6.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import creada from "./__fixtures__/nave/payment-request-creada.json";
import prPendiente from "./__fixtures__/nave/pr-pending-sin-attempts.json";
import prRechazoYAprobado from "./__fixtures__/nave/pr-processed-rechazo-y-aprobado.json";
import prDeshabilitada from "./__fixtures__/nave/pr-disabled.json";
import aprobadoGalicia3 from "./__fixtures__/nave/pago-aprobado-credito-galicia-3-sin-interes.json";
import rechazado from "./__fixtures__/nave/pago-rechazado.json";
import { AUTH_NAVE, BASES_NAVE } from "./nave-hosts";
import { _reiniciarTokensNave } from "./nave-token";
import { firmaIntento } from "./nave-estados";
import { crearNave, posParaCobro, urlNotificacionNave } from "./nave";
import { ErrorProveedor, esCredencialRechazada, type DatosPago } from "./tipos";

const ENV = {
  NAVE_ENTORNO: "sandbox",
  NAVE_CLIENT_ID_MDP: "id-mdp",
  NAVE_CLIENT_SECRET_MDP: "secreto-mdp",
  NAVE_POS_ID_MDP: "pos-mdp",
  NAVE_WEBHOOK_KEY_MDP: "clave-webhook-mdp",
};
const INTENTO = "3f9d2c41-8e7b-4a65-b0c2-bbbbbbbb0001";
const PR = creada.id;
const API = BASES_NAVE.sandbox.api;
const PAGOS = BASES_NAVE.sandbox.pagos;

const json = (status: number, cuerpo: unknown) =>
  new Response(cuerpo === undefined ? null : JSON.stringify(cuerpo), { status, headers: { "Content-Type": "application/json" } });

type Ruta = (init: RequestInit) => Response | Promise<Response>;

/** fetch simulado por "MÉTODO url". Auth siempre responde un token. Lo no previsto falla el test. */
function simular(rutas: Record<string, Ruta>) {
  return vi.fn(async (url: string | URL | Request, init: RequestInit = {}) => {
    const u = String(url);
    if (u === AUTH_NAVE.sandbox) return json(200, { access_token: "token-de-prueba", expires_in: 3600 });
    const clave = `${init.method ?? "GET"} ${u}`;
    const r = rutas[clave];
    if (!r) throw new Error(`fetch no previsto: ${clave}`);
    return r(init);
  });
}

const datos = (extra: Partial<DatosPago> = {}): DatosPago => ({
  pedidoId: "pedido-1",
  monto: 100000,
  descripcion: "Pedido 1234 — Tienda Ejemplo",
  medio: "tarjeta",
  intentoId: INTENTO,
  urlNotificacion: "https://tienda.example/api/pagos/nave/webhook",
  urlRetorno: "https://tienda.example/checkout?pedido=pedido-1&pago=nave",
  venceEnSeg: 3600,
  comprador: { id: "cliente-1", nombre: "Persona Ejemplo", email: "persona@cliente.example", telefono: "+5491100000000" },
  ...extra,
});

beforeEach(() => {
  _reiniciarTokensNave();
  for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("configurado()", () => {
  it("falso sin credenciales completas o sin entorno: cero fetch", async () => {
    vi.stubEnv("NAVE_ENTORNO", "");
    const f = simular({});
    const nave = crearNave("mdp", { fetch: f });
    expect(nave.configurado()).toBe(false);
    await expect(nave.crearPago(datos())).rejects.toThrow();
    await expect(nave.consultarPago(PR)).rejects.toThrow();
    expect(f).not.toHaveBeenCalled();
  });

  it("verdadero con el juego completo, por cuenta", () => {
    expect(crearNave("mdp").configurado()).toBe(true);
    expect(crearNave("igz").configurado()).toBe(false);
  });
});

describe("urlNotificacionNave", () => {
  it("https y dominio público; si no, undefined", () => {
    expect(urlNotificacionNave("https://tienda.example")).toBe("https://tienda.example/api/pagos/nave/webhook");
    expect(urlNotificacionNave("https://tienda.example/algo?x=1")).toBe("https://tienda.example/api/pagos/nave/webhook");
    expect(urlNotificacionNave("http://tienda.example")).toBeUndefined();
    expect(urlNotificacionNave("https://localhost:3000")).toBeUndefined();
    expect(urlNotificacionNave(null)).toBeUndefined();
  });
});

describe("crearPago", () => {
  it("con llave pública devuelve también los datos del checkout embebido", async () => {
    vi.stubEnv("NAVE_PUBLIC_KEY_MDP", "llave-publica-de-prueba");
    const f = simular({ [`POST ${API}/payment_requests/ecommerce`]: () => json(201, creada) });
    const e = await crearNave("mdp", { fetch: f }).crearPago(datos());
    expect(e.redireccion).toBe(creada.checkout_url);
    expect(e.embebido).toEqual({ paymentRequestId: PR, publicKey: "llave-publica-de-prueba", entorno: "sandbox" });
    vi.stubEnv("NAVE_PUBLIC_KEY_MDP", "");
  });

  it("arma el cuerpo: un producto por el total, external_payment_id = intento, duración, callback y aviso firmado", async () => {
    let cuerpo: Record<string, unknown> = {};
    let headers: Record<string, string> = {};
    const f = simular({
      [`POST ${API}/payment_requests/ecommerce`]: (init) => {
        cuerpo = JSON.parse(String(init.body));
        headers = init.headers as Record<string, string>;
        expect(init.redirect).toBe("error");
        return json(201, creada);
      },
    });
    const e = await crearNave("mdp", { fetch: f }).crearPago(datos());
    expect(e).toEqual({ estado: "pendiente", referencia: PR, detalle: "nave:CREADA", redireccion: creada.checkout_url });
    expect(headers.Authorization).toBe("Bearer token-de-prueba");
    expect(cuerpo.external_payment_id).toBe(INTENTO);
    expect(cuerpo.seller).toEqual({ pos_id: "pos-mdp" });
    expect(cuerpo.duration_time).toBe(3600);
    expect(cuerpo.transactions).toEqual([
      {
        amount: { currency: "ARS", value: "100000.00" },
        products: [
          {
            name: "Pedido 1234 — Tienda Ejemplo",
            description: "Pedido 1234 — Tienda Ejemplo",
            quantity: 1,
            unit_price: { currency: "ARS", value: "100000.00" },
          },
        ],
      },
    ]);
    const info = cuerpo.additional_info as { callback_url: string; notification_url: string };
    expect(info.callback_url).toBe("https://tienda.example/checkout?pedido=pedido-1&pago=nave");
    const aviso = new URL(info.notification_url);
    expect(aviso.origin + aviso.pathname).toBe("https://tienda.example/api/pagos/nave/webhook");
    expect(aviso.searchParams.get("i")).toBe(INTENTO);
    expect(aviso.searchParams.get("f")).toBe(firmaIntento("clave-webhook-mdp", INTENTO));
    expect(cuerpo).not.toHaveProperty("platform");
    expect(cuerpo.buyer).toMatchObject({ user_id: "cliente-1", name: "Persona Ejemplo", user_email: "persona@cliente.example" });
  });

  describe("punto de venta según la forma congelada", () => {
    const posDe = async (extra: Partial<DatosPago>) => {
      let pos: unknown;
      const f = simular({
        [`POST ${API}/payment_requests/ecommerce`]: (init) => {
          pos = (JSON.parse(String(init.body)) as { seller: { pos_id: string } }).seller.pos_id;
          return json(201, creada);
        },
      });
      await crearNave("mdp", { fetch: f }).crearPago(datos(extra));
      return pos;
    };

    it("débito y crédito en 1 pago: el POS de siempre", async () => {
      vi.stubEnv("NAVE_POS_ID_CUOTAS_MDP", "pos-cuotas-mdp");
      expect(await posDe({ forma: "debito", cuotas: 1 })).toBe("pos-mdp");
      expect(await posDe({ forma: "credito_1pago", cuotas: 1 })).toBe("pos-mdp");
    });

    it("crédito en cuotas: el POS de cuotas", async () => {
      vi.stubEnv("NAVE_POS_ID_CUOTAS_MDP", "pos-cuotas-mdp");
      expect(await posDe({ forma: "credito", cuotas: 3 })).toBe("pos-cuotas-mdp");
      expect(await posDe({ forma: "credito", cuotas: 6 })).toBe("pos-cuotas-mdp");
    });

    it("pedido sin forma: en cuotas, el de cuotas; en 1 pago, el de siempre", async () => {
      vi.stubEnv("NAVE_POS_ID_CUOTAS_MDP", "pos-cuotas-mdp");
      expect(await posDe({ forma: null, cuotas: 3 })).toBe("pos-cuotas-mdp");
      expect(await posDe({ cuotas: 1 })).toBe("pos-mdp");
      expect(await posDe({})).toBe("pos-mdp");
    });

    it("crédito en cuotas sin POS de cuotas: error ANTES de cualquier fetch (falla cerrado)", async () => {
      const f = simular({});
      const nave = crearNave("mdp", { fetch: f });
      await expect(nave.crearPago(datos({ forma: "credito", cuotas: 3 }))).rejects.toBeInstanceOf(ErrorProveedor);
      await expect(nave.crearPago(datos({ cuotas: 3 }))).rejects.toBeInstanceOf(ErrorProveedor);
      expect(f).not.toHaveBeenCalled();
    });

    it("una forma de 1 pago pedida en cuotas no se cobra en ningún POS", async () => {
      vi.stubEnv("NAVE_POS_ID_CUOTAS_MDP", "pos-cuotas-mdp");
      const f = simular({});
      await expect(crearNave("mdp", { fetch: f }).crearPago(datos({ forma: "debito", cuotas: 3 }))).rejects.toThrow();
      expect(f).not.toHaveBeenCalled();
    });

    it("admiteForma: lo mismo que el POS, sin red", () => {
      const sinCuotas = crearNave("mdp");
      expect(sinCuotas.admiteForma?.("credito_1pago", 1)).toBe(true);
      expect(sinCuotas.admiteForma?.("debito", 1)).toBe(true);
      expect(sinCuotas.admiteForma?.("credito", 3)).toBe(false);
      vi.stubEnv("NAVE_POS_ID_CUOTAS_MDP", "pos-cuotas-mdp");
      expect(crearNave("mdp").admiteForma?.("credito", 3)).toBe(true);
    });

    it("posParaCobro (puro)", () => {
      const c = { posId: "uno", posIdCuotas: "cuotas" };
      expect(posParaCobro(c, "credito", 3)).toBe("cuotas");
      expect(posParaCobro(c, "credito_1pago", 1)).toBe("uno");
      expect(posParaCobro(c, "credito_1pago", 2)).toBeNull();
      expect(posParaCobro({ ...c, posIdCuotas: null }, "credito", 3)).toBeNull();
      expect(posParaCobro(c, null, undefined)).toBe("uno");
    });
  });

  it("duración: la que pide la ruta, nunca más de 1 hora", async () => {
    const duraciones: unknown[] = [];
    const f = simular({
      [`POST ${API}/payment_requests/ecommerce`]: (init) => {
        duraciones.push(JSON.parse(String(init.body)).duration_time);
        return json(201, creada);
      },
    });
    const nave = crearNave("mdp", { fetch: f });
    await nave.crearPago(datos({ venceEnSeg: 600 }));
    await nave.crearPago(datos({ venceEnSeg: 99_999 }));
    await nave.crearPago(datos({ venceEnSeg: undefined }));
    expect(duraciones).toEqual([600, 3600, 3600]);
  });

  it("sin URL de aviso (local): no manda notification_url", async () => {
    let cuerpo: Record<string, unknown> = {};
    const f = simular({
      [`POST ${API}/payment_requests/ecommerce`]: (init) => {
        cuerpo = JSON.parse(String(init.body));
        return json(201, creada);
      },
    });
    await crearNave("mdp", { fetch: f }).crearPago(datos({ urlNotificacion: undefined }));
    expect(cuerpo.additional_info).not.toHaveProperty("notification_url");
  });

  it("datos inválidos (sin intento, sin retorno, monto inválido, ventana vencida) ⇒ error sin fetch", async () => {
    const f = simular({});
    const nave = crearNave("mdp", { fetch: f });
    for (const malo of [
      { intentoId: undefined },
      { intentoId: "no/valido" },
      { urlRetorno: undefined },
      { monto: -1 },
      { monto: 0 },
      { venceEnSeg: 0 },
    ]) {
      await expect(nave.crearPago(datos(malo as Partial<DatosPago>))).rejects.toBeInstanceOf(ErrorProveedor);
    }
    expect(f).not.toHaveBeenCalled();
  });

  it("checkout_url fuera de la allowlist ⇒ cancela la intención y error", async () => {
    const borrar = vi.fn(() => json(204, undefined));
    const f = simular({
      [`POST ${API}/payment_requests/ecommerce`]: () => json(201, { id: PR, checkout_url: "https://evil.example/pago" }),
      [`DELETE ${API}/payment_requests/${PR}`]: borrar,
    });
    const err = await crearNave("mdp", { fetch: f }).crearPago(datos()).catch((e) => e);
    expect(err).toBeInstanceOf(ErrorProveedor);
    expect(esCredencialRechazada(err)).toBe(false);
    expect(borrar).toHaveBeenCalledTimes(1);
  });

  it("respuesta sin id ⇒ error", async () => {
    const f = simular({ [`POST ${API}/payment_requests/ecommerce`]: () => json(201, { checkout_url: creada.checkout_url }) });
    await expect(crearNave("mdp", { fetch: f }).crearPago(datos())).rejects.toBeInstanceOf(ErrorProveedor);
  });

  it("5xx ⇒ ErrorProveedor (no credencial); 401 persistente ⇒ credencial rechazada", async () => {
    const f5 = simular({ [`POST ${API}/payment_requests/ecommerce`]: () => json(503, { message: "caído" }) });
    const e5 = await crearNave("mdp", { fetch: f5 }).crearPago(datos()).catch((e) => e);
    expect(e5).toBeInstanceOf(ErrorProveedor);
    expect(esCredencialRechazada(e5)).toBe(false);

    _reiniciarTokensNave();
    const f401 = simular({ [`POST ${API}/payment_requests/ecommerce`]: () => json(401, {}) });
    const e401 = await crearNave("mdp", { fetch: f401 }).crearPago(datos()).catch((e) => e);
    expect(esCredencialRechazada(e401)).toBe(true);
  });

  it("sin respuesta ⇒ ErrorProveedor 504", async () => {
    const f = simular({
      [`POST ${API}/payment_requests/ecommerce`]: () => {
        throw new TypeError("fetch failed");
      },
    });
    const err = await crearNave("mdp", { fetch: f }).crearPago(datos()).catch((e) => e);
    expect(err.status).toBe(504);
  });
});

describe("consultarPago: parte de la intención", () => {
  it("intención con rechazo y aprobado ⇒ pagado con los datos del aprobado (host de pagos fijo)", async () => {
    const f = simular({
      [`GET ${API}/payment_requests/${PR}`]: () => json(200, prRechazoYAprobado),
      [`GET ${PAGOS}/payments/pago-rechazado-0001`]: () => json(200, rechazado),
      [`GET ${PAGOS}/payments/pago-aprobado-0002`]: () => json(200, aprobadoGalicia3),
    });
    const e = await crearNave("mdp", { fetch: f }).consultarPago(PR);
    expect(e).toMatchObject({ estado: "pagado", referencia: PR, cuotasPagadas: 3, totalPagado: 100000, moneda: "ARS" });
    expect(e.info).toMatchObject({ emisor: "Banco de Galicia y Buenos Aires", conInteres: false });
  });

  it("pendiente sin attempts ⇒ pendiente + sinIntentoDelComprador", async () => {
    const f = simular({ [`GET ${API}/payment_requests/${PR}`]: () => json(200, prPendiente) });
    expect(await crearNave("mdp", { fetch: f }).consultarPago(PR)).toMatchObject({
      estado: "pendiente",
      sinIntentoDelComprador: true,
    });
  });

  describe("rechazo con la intención todavía pagable: devuelve adónde volver a pagar ESA intención", () => {
    const rechazada = (vence: number, extra: object = {}) => ({
      ...prPendiente,
      status: { name: "FAILURE_PROCESSED" },
      expiration_date: new Date(Date.now() + vence).toISOString(),
      payment_attempts: { payments: [{ payment_id: rechazado.id, status: { name: "REJECTED" } }] },
      ...extra,
    });
    const consultar = (pr: object) =>
      crearNave("mdp", {
        fetch: simular({
          [`GET ${API}/payment_requests/${PR}`]: () => json(200, pr),
          [`GET ${PAGOS}/payments/${rechazado.id}`]: () => json(200, rechazado),
        }),
      }).consultarPago(PR);

    it("sandbox sin checkout_url en la consulta: la arma con el id", async () => {
      const e = await consultar(rechazada(30 * 60_000));
      expect(e).toMatchObject({ estado: "pendiente", rechazoReintentable: true });
      expect(e.redireccion).toBe(`https://sandbox-hosted-checkout.ranty.io/nave/sdk?payment_request_id=${PR}`);
    });

    it("usa la checkout_url de Nave si viene y es de Nave; una ajena se ignora", async () => {
      const propia = "https://otro-checkout.ranty.io/pr-1";
      expect((await consultar(rechazada(30 * 60_000, { checkout_url: propia }))).redireccion).toBe(propia);
      expect((await consultar(rechazada(30 * 60_000, { checkout_url: "https://atacante.example/x" }))).redireccion).toMatch(
        /^https:\/\/sandbox-hosted-checkout\.ranty\.io\//,
      );
    });

    it("por vencer (menos de 5 minutos): sin redirección", async () => {
      expect((await consultar(rechazada(2 * 60_000))).redireccion).toBeUndefined();
    });
  });

  it("404 de la intención ⇒ noEncontrado", async () => {
    const f = simular({ [`GET ${API}/payment_requests/${PR}`]: () => json(404, {}) });
    expect(await crearNave("mdp", { fetch: f }).consultarPago(PR)).toMatchObject({ estado: "pendiente", noEncontrado: true });
  });

  it("5xx ⇒ tira (la conciliación reintenta)", async () => {
    const f = simular({ [`GET ${API}/payment_requests/${PR}`]: () => json(500, {}) });
    await expect(crearNave("mdp", { fetch: f }).consultarPago(PR)).rejects.toBeInstanceOf(ErrorProveedor);
  });

  it("referencia inválida ⇒ error sin fetch", async () => {
    const f = simular({});
    await expect(crearNave("mdp", { fetch: f }).consultarPago("../../otra-cosa")).rejects.toBeInstanceOf(ErrorProveedor);
    expect(f).not.toHaveBeenCalled();
  });
});

describe("cancelarPago", () => {
  it("con un pago aprobado NO borra la intención y devuelve pagado", async () => {
    const borrar = vi.fn(() => json(204, undefined));
    const f = simular({
      [`GET ${API}/payment_requests/${PR}`]: () => json(200, prRechazoYAprobado),
      [`GET ${PAGOS}/payments/pago-rechazado-0001`]: () => json(200, rechazado),
      [`GET ${PAGOS}/payments/pago-aprobado-0002`]: () => json(200, aprobadoGalicia3),
      [`DELETE ${API}/payment_requests/${PR}`]: borrar,
    });
    const e = await crearNave("mdp", { fetch: f }).cancelarPago(PR);
    expect(e.estado).toBe("pagado");
    expect(borrar).not.toHaveBeenCalled();
  });

  it("sin aprobado: DELETE de la intención y vuelve a consultar", async () => {
    let borrada = false;
    const f = simular({
      [`GET ${API}/payment_requests/${PR}`]: () => json(200, borrada ? prDeshabilitada : prPendiente),
      [`DELETE ${API}/payment_requests/${PR}`]: () => {
        borrada = true;
        return json(204, undefined);
      },
    });
    const e = await crearNave("mdp", { fetch: f }).cancelarPago(PR);
    expect(borrada).toBe(true);
    expect(e).toMatchObject({ estado: "fallido", sinIntentoDelComprador: true });
  });

  it("intención inexistente ⇒ no borra", async () => {
    const f = simular({ [`GET ${API}/payment_requests/${PR}`]: () => json(404, {}) });
    expect((await crearNave("mdp", { fetch: f }).cancelarPago(PR)).noEncontrado).toBe(true);
  });
});

describe("verificarWebhook", () => {
  const req = (q: string) => new Request(`https://tienda.example/api/pagos/nave/webhook${q}`, { method: "POST" });

  it("firma válida de ESTA cuenta ⇒ valido + intentoId (sin referencia: la decide la base)", async () => {
    const f = firmaIntento("clave-webhook-mdp", INTENTO);
    const r = await crearNave("mdp").verificarWebhook!(req(`?i=${INTENTO}&f=${f}`), "{}");
    expect(r).toEqual({ valido: true, intentoId: INTENTO });
  });

  it("firma de otra clave, sin firma o id inválido ⇒ inválido", async () => {
    const nave = crearNave("mdp");
    const otra = firmaIntento("otra-clave", INTENTO);
    expect((await nave.verificarWebhook!(req(`?i=${INTENTO}&f=${otra}`), "{}")).valido).toBe(false);
    expect((await nave.verificarWebhook!(req(`?i=${INTENTO}`), "{}")).valido).toBe(false);
    expect((await nave.verificarWebhook!(req(`?i=a/b&f=x`), "{}")).valido).toBe(false);
    expect((await crearNave("igz").verificarWebhook!(req(`?i=${INTENTO}&f=${otra}`), "{}")).valido).toBe(false);
  });
});

describe("guardas del adaptador", () => {
  const fuente = readFileSync(join(__dirname, "nave.ts"), "utf8") + readFileSync(join(__dirname, "nave-api.ts"), "utf8");

  it("no devuelve plata: ninguna llamada a refunds", () => {
    expect(fuente).not.toMatch(/refund/i);
  });

  it("nunca sigue payment_check_url", () => {
    expect(fuente).not.toMatch(/payment_check_url/);
  });

  it("sin bloque platform (no nos hacemos pasar por otra plataforma)", () => {
    expect(fuente).not.toMatch(/platform\s*:/);
  });
});
