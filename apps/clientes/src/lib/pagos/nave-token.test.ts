import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CredencialesNave } from "./credenciales";
import { ErrorProveedor, esCredencialRechazada } from "./tipos";
import { AUTH_NAVE } from "./nave-hosts";
import { _reiniciarTokensNave, conTokenNave, tokenNave } from "./nave-token";

const cred = (cuentaId = "mdp", entorno: "sandbox" | "produccion" = "sandbox"): CredencialesNave => ({
  cuentaId,
  clientId: `id-${cuentaId}`,
  clientSecret: `secreto-${cuentaId}-no-se-loguea`,
  posId: `pos-${cuentaId}`,
  posIdCuotas: null,
  webhookKey: `clave-${cuentaId}`,
  publicKey: null,
  entorno,
});

const json = (status: number, cuerpo: unknown) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { "Content-Type": "application/json" } });

function fetchDeTokens(...tokens: string[]) {
  let i = 0;
  return vi.fn(async () => json(200, { access_token: tokens[Math.min(i++, tokens.length - 1)], expires_in: 3600 }));
}

let ahora = 1_000_000;
const reloj = () => ahora;

beforeEach(() => {
  _reiniciarTokensNave();
  ahora = 1_000_000;
});
afterEach(() => vi.restoreAllMocks());

describe("tokenNave", () => {
  it("pide el token al host de auth del entorno con client id, secret y audience", async () => {
    const f = fetchDeTokens("t1");
    expect(await tokenNave(cred(), { fetch: f, ahora: reloj })).toBe("t1");
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(AUTH_NAVE.sandbox);
    expect(init.method).toBe("POST");
    expect(init.redirect).toBe("error");
    expect(JSON.parse(String(init.body))).toEqual({
      client_id: "id-mdp",
      client_secret: "secreto-mdp-no-se-loguea",
      audience: "https://api.ranty.io/integrations",
    });
    await tokenNave(cred("mdp", "produccion"), { fetch: f, ahora: reloj });
    expect((f.mock.calls[1] as unknown as [string])[0]).toBe(AUTH_NAVE.produccion);
  });

  it("reutiliza el token vigente (TTL = expires_in − 60) y lo renueva al vencer", async () => {
    const f = fetchDeTokens("t1", "t2");
    expect(await tokenNave(cred(), { fetch: f, ahora: reloj })).toBe("t1");
    ahora += (3600 - 61) * 1000;
    expect(await tokenNave(cred(), { fetch: f, ahora: reloj })).toBe("t1");
    expect(f).toHaveBeenCalledTimes(1);
    ahora += 2000;
    expect(await tokenNave(cred(), { fetch: f, ahora: reloj })).toBe("t2");
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("TTL mínimo de 60 s aunque expires_in sea chico", async () => {
    const f = vi.fn(async () => json(200, { access_token: "t", expires_in: 10 }));
    await tokenNave(cred(), { fetch: f, ahora: reloj });
    ahora += 59_000;
    await tokenNave(cred(), { fetch: f, ahora: reloj });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("pedidos concurrentes de la misma cuenta comparten UN fetch", async () => {
    const f = fetchDeTokens("t1");
    const [a, b, c] = await Promise.all([1, 2, 3].map(() => tokenNave(cred(), { fetch: f, ahora: reloj })));
    expect([a, b, c]).toEqual(["t1", "t1", "t1"]);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("cada cuenta y entorno tiene su token", async () => {
    const f = fetchDeTokens("t-mdp", "t-igz", "t-mdp-prod");
    expect(await tokenNave(cred("mdp"), { fetch: f, ahora: reloj })).toBe("t-mdp");
    expect(await tokenNave(cred("igz"), { fetch: f, ahora: reloj })).toBe("t-igz");
    expect(await tokenNave(cred("mdp", "produccion"), { fetch: f, ahora: reloj })).toBe("t-mdp-prod");
    expect(await tokenNave(cred("igz"), { fetch: f, ahora: reloj })).toBe("t-igz");
    expect(f).toHaveBeenCalledTimes(3);
  });

  it("401/403 de auth ⇒ ErrorProveedor(401) (credencial rechazada)", async () => {
    for (const status of [401, 403]) {
      _reiniciarTokensNave();
      const f = vi.fn(async () => json(status, { error: "unauthorized" }));
      const err = await tokenNave(cred(), { fetch: f, ahora: reloj }).catch((e) => e);
      expect(err).toBeInstanceOf(ErrorProveedor);
      expect(err.status).toBe(401);
      expect(esCredencialRechazada(err)).toBe(true);
    }
  });

  it("auth sin token o con 5xx ⇒ ErrorProveedor no credencial; sin respuesta ⇒ 504", async () => {
    const vacio = await tokenNave(cred(), { fetch: vi.fn(async () => json(200, {})), ahora: reloj }).catch((e) => e);
    expect(vacio).toBeInstanceOf(ErrorProveedor);
    expect(esCredencialRechazada(vacio)).toBe(false);
    const caido = await tokenNave(cred(), { fetch: vi.fn(async () => json(503, {})), ahora: reloj }).catch((e) => e);
    expect(caido.status).toBe(502);
    const red = await tokenNave(cred(), {
      fetch: vi.fn(async () => {
        throw new TypeError("fetch failed");
      }),
      ahora: reloj,
    }).catch((e) => e);
    expect(red.status).toBe(504);
  });

  it("un fallo no queda en caché: el próximo pedido vuelve a intentar", async () => {
    let n = 0;
    const f = vi.fn(async () => (n++ === 0 ? json(503, {}) : json(200, { access_token: "t", expires_in: 3600 })));
    await expect(tokenNave(cred(), { fetch: f, ahora: reloj })).rejects.toBeInstanceOf(ErrorProveedor);
    expect(await tokenNave(cred(), { fetch: f, ahora: reloj })).toBe("t");
  });

  it("credenciales incompletas: error sin fetch", async () => {
    const f = fetchDeTokens("t");
    await expect(tokenNave({ ...cred(), clientSecret: null }, { fetch: f, ahora: reloj })).rejects.toThrow();
    await expect(tokenNave({ ...cred(), entorno: null }, { fetch: f, ahora: reloj })).rejects.toThrow();
    expect(f).not.toHaveBeenCalled();
  });
});

describe("conTokenNave", () => {
  it("pasa el token a la llamada", async () => {
    const f = fetchDeTokens("t1");
    const llamada = vi.fn(async (token: string) => json(200, { token }));
    const r = await conTokenNave(cred(), llamada, { fetch: f, ahora: reloj });
    expect(r.status).toBe(200);
    expect(llamada).toHaveBeenCalledWith("t1");
  });

  it("401 de la API ⇒ renueva el token y reintenta UNA vez", async () => {
    const f = fetchDeTokens("viejo", "nuevo");
    const llamada = vi.fn(async (token: string) => (token === "viejo" ? json(401, {}) : json(200, { ok: true })));
    const r = await conTokenNave(cred(), llamada, { fetch: f, ahora: reloj });
    expect(r.status).toBe(200);
    expect(llamada.mock.calls.map((c) => c[0])).toEqual(["viejo", "nuevo"]);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("401 también con el token renovado ⇒ ErrorProveedor(401); 403 tras renovar, igual", async () => {
    for (const segundo of [401, 403]) {
      _reiniciarTokensNave();
      const f = fetchDeTokens("a", "b");
      let n = 0;
      const llamada = vi.fn(async () => json(n++ === 0 ? 401 : segundo, {}));
      const err = await conTokenNave(cred(), llamada, { fetch: f, ahora: reloj }).catch((e) => e);
      expect(err).toBeInstanceOf(ErrorProveedor);
      expect(err.status).toBe(401);
      expect(llamada).toHaveBeenCalledTimes(2);
    }
  });

  it("403 directo ⇒ ErrorProveedor(403) sin reintentar", async () => {
    const f = fetchDeTokens("a");
    const llamada = vi.fn(async () => json(403, {}));
    const err = await conTokenNave(cred(), llamada, { fetch: f, ahora: reloj }).catch((e) => e);
    expect(err.status).toBe(403);
    expect(esCredencialRechazada(err)).toBe(true);
    expect(llamada).toHaveBeenCalledTimes(1);
  });

  it("otros status se devuelven tal cual (los decide quien llama)", async () => {
    const f = fetchDeTokens("a");
    for (const status of [404, 422, 500]) {
      const r = await conTokenNave(cred(), async () => json(status, {}), { fetch: f, ahora: reloj });
      expect(r.status).toBe(status);
    }
  });

  it("nunca loguea el token ni el secret", async () => {
    const espias = (["log", "info", "warn", "error"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    const f = fetchDeTokens("token-secreto-1", "token-secreto-2");
    let n = 0;
    await conTokenNave(cred(), async () => json(n++ === 0 ? 401 : 401, {}), { fetch: f, ahora: reloj }).catch(() => {});
    await tokenNave({ ...cred("igz") }, { fetch: vi.fn(async () => json(401, { access_token: "x" })), ahora: reloj }).catch(() => {});
    const todo = JSON.stringify(espias.flatMap((s) => s.mock.calls));
    expect(todo).not.toContain("token-secreto");
    expect(todo).not.toContain("no-se-loguea");
  });
});
