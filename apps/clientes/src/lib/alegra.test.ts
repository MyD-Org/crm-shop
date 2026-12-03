import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  esIdAlegra,
  getContacto,
  getFactura,
  getItem,
  ivaDeItem,
  mapPrecios,
  precioDeLista,
  tipoCuentaDe,
} from "./alegra";

describe("ivaDeItem", () => {
  it("suma los impuestos del ítem y sin tax cae al default de la cotización", () => {
    expect(ivaDeItem({ tax: [{ percentage: 21 }, { percentage: "2.5" }] })).toBe(23.5);
    expect(ivaDeItem({ tax: [{ percentage: 0 }] })).toBe(0);
    expect(ivaDeItem({})).toBe(21);
  });
});

/**
 * Los precios que el CRM le pasa al Shop (`precios_alegra` de la vista
 * `catalog_products_shop_cuenta`) son el `price` crudo de Alegra: ids numéricos y
 * `main` tal cual. `mapPrecios` los deja con la forma que usa el Shop, y
 * aplicarlo sobre precios que ya tienen esa forma no los cambia.
 */
describe("mapPrecios", () => {
  const crudo = [
    { idPriceList: 1, name: "General", price: "1000.5", main: true, currency: { code: "ARS" } },
    { idPriceList: 7, name: "Mayorista", price: 800 },
  ];

  it("normaliza el price crudo de Alegra a la forma del espejo", () => {
    expect(mapPrecios(crudo)).toEqual([
      { idPriceList: "1", name: "General", price: 1000.5, main: true },
      { idPriceList: "7", name: "Mayorista", price: 800, main: false },
    ]);
  });

  it("con la lista del cliente o la principal, igual que el espejo del Shop", () => {
    expect(precioDeLista(mapPrecios(crudo), "7")).toBe(800);
    expect(precioDeLista(mapPrecios(crudo))).toBe(1000.5);
  });

  it("es idempotente: precios ya normalizados salen iguales", () => {
    const normalizados = mapPrecios(crudo);
    expect(mapPrecios(normalizados)).toEqual(normalizados);
  });

  it("algo que no es un array → sin precios", () => {
    expect(mapPrecios(null)).toEqual([]);
    expect(mapPrecios({ price: 1 })).toEqual([]);
  });
});

function respuesta(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers });
}

describe("apiFetch ante rate limit (429) de Alegra", () => {
  beforeEach(() => {
    vi.stubEnv("ALEGRA_EMAIL", "test@example.com");
    vi.stubEnv("ALEGRA_TOKEN", "token");
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("reintenta tras un 429 y completa el pedido", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(respuesta(429, { message: "Too Many request", code: 429 }))
      .mockImplementation(async () => respuesta(200, { id: "7" }));
    vi.stubGlobal("fetch", fetchMock);

    const promesa = getItem("7");
    await vi.runAllTimersAsync();

    await expect(promesa).resolves.toEqual({ id: "7" });
    expect(fetchMock.mock.calls.length).toBe(2);
  });

  it("respeta Retry-After antes de reintentar", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(respuesta(429, {}, { "Retry-After": "7" }))
      .mockImplementation(async () => respuesta(200, { id: "7" }));
    vi.stubGlobal("fetch", fetchMock);

    const promesa = getItem("7");
    const llamadasIniciales = fetchMock.mock.calls.length;

    await vi.advanceTimersByTimeAsync(6_900);
    expect(fetchMock.mock.calls.length).toBe(llamadasIniciales);

    await vi.advanceTimersByTimeAsync(200);
    expect(fetchMock.mock.calls.length).toBe(llamadasIniciales + 1);

    await vi.runAllTimersAsync();
    await expect(promesa).resolves.toEqual({ id: "7" });
  });

  it("se rinde si Alegra sigue devolviendo 429", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async () => respuesta(429, { message: "Too Many request" }))
    );

    const promesa = getItem("7");
    const verificacion = expect(promesa).rejects.toThrow(/Alegra 429/);
    await vi.runAllTimersAsync();
    await verificacion;
  });

  it("no reintenta otros errores", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => respuesta(401, {}));
    vi.stubGlobal("fetch", fetchMock);

    await expect(getItem("7")).rejects.toThrow(/Alegra 401/);
    await vi.runAllTimersAsync();
    expect(fetchMock.mock.calls).toHaveLength(1);
  });
});

describe("BASE_URL", () => {
  it("ALEGRA_BASE_URL vacía usa el default", async () => {
    vi.stubEnv("ALEGRA_BASE_URL", "");
    vi.stubEnv("ALEGRA_EMAIL", "test@example.com");
    vi.stubEnv("ALEGRA_TOKEN", "token");
    vi.resetModules();
    // Una Response nueva por llamada: el body se consume una sola vez.
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({}), { status: 200, headers: { "content-type": "application/json" } })
    );
    vi.stubGlobal("fetch", fetchMock);
    const { getItem } = await import("./alegra");
    await getItem("7");
    const [url] = fetchMock.mock.calls[0] as unknown as [RequestInfo];
    expect(String(url)).toMatch(/^https:\/\/api\.alegra\.com\/api\/v1\//);
  });
});

/**
 * Cuenta corriente = el contacto tiene plazo de pago o límite de crédito en Alegra
 * (así lo cargan en la sucursal). Misma regla que el CRM.
 */
describe("tipoCuentaDe", () => {
  it("corriente con plazo de pago o con límite de crédito", () => {
    expect(tipoCuentaDe({ term: { name: "30 días", days: 30 } })).toBe("corriente");
    expect(tipoCuentaDe({ term: { days: "15" } })).toBe("corriente");
    expect(tipoCuentaDe({ creditLimit: 500000 })).toBe("corriente");
    expect(tipoCuentaDe({ term: { name: "Contado", days: 0 }, creditLimit: "100" })).toBe("corriente");
  });

  it("contado sin plazo ni límite (o con plazo Contado = 0 días)", () => {
    expect(tipoCuentaDe({})).toBe("contado");
    expect(tipoCuentaDe(null)).toBe("contado");
    expect(tipoCuentaDe({ term: { name: "Contado", days: 0 }, creditLimit: 0 })).toBe("contado");
    expect(tipoCuentaDe({ term: null, creditLimit: "" })).toBe("contado");
  });

  /**
   * COPIA LITERAL de `CASOS_TIPO_CUENTA` en
   * apps/admin/test/integration/alegra-contacts-schema.integration.test.ts: la
   * regla canónica es la columna generada `tipo_cuenta` (0030) y esta función,
   * que sólo se usa para contactos leídos en vivo, tiene que dar lo mismo. Si
   * cambia allá, se cambia acá en el mismo PR.
   */
  const CASOS_TIPO_CUENTA: Array<{
    caso: string;
    paymentTermDays: number | null;
    creditLimit: string | null;
    esperado: "corriente" | "contado";
  }> = [
    { caso: "días 0 y sin límite", paymentTermDays: 0, creditLimit: null, esperado: "contado" },
    { caso: "sin días y sin límite", paymentTermDays: null, creditLimit: null, esperado: "contado" },
    { caso: "días 15", paymentTermDays: 15, creditLimit: null, esperado: "corriente" },
    { caso: "días 0 y límite 50000", paymentTermDays: 0, creditLimit: "50000", esperado: "corriente" },
    { caso: "sin días y límite 0", paymentTermDays: null, creditLimit: "0", esperado: "contado" },
  ];

  it.each(CASOS_TIPO_CUENTA)("misma regla que la columna del CRM: $caso → $esperado", (c) => {
    expect(tipoCuentaDe({ term: { days: c.paymentTermDays }, creditLimit: c.creditLimit })).toBe(c.esperado);
  });
});

/**
 * Los ids llegan del browser y terminan en la ruta de Alegra. `new URL` resuelve
 * los `..`, así que `getItem("../contacts/123")` pegaba a `/contacts/123`.
 */
describe("ids de Alegra en la ruta", () => {
  beforeEach(() => {
    vi.stubEnv("ALEGRA_EMAIL", "test@example.com");
    vi.stubEnv("ALEGRA_TOKEN", "token");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("esIdAlegra acepta solo enteros positivos en string", () => {
    expect(esIdAlegra("123")).toBe(true);
    for (const malo of ["", "abc", "../contacts/1", "1/2", "1?x", "-1", "1.5", " 1", 123, null]) {
      expect(esIdAlegra(malo)).toBe(false);
    }
  });

  it.each([
    ["getItem", getItem],
    ["getContacto", getContacto],
    ["getFactura", getFactura],
  ])("%s rechaza un id no numérico sin llamar a Alegra", async (_n, fn) => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(fn("../contacts/123")).rejects.toThrow(/invalido/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("getItem arma /items/:id con un id válido", async () => {
    const fetchMock = vi.fn(async () => respuesta(200, { id: "123" }));
    vi.stubGlobal("fetch", fetchMock);
    await getItem("123");
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toMatch(/\/items\/123$/);
  });
});

describe("precioDeLista: regla única de la cuenta", () => {
  const prices = (propia?: number) => [
    { idPriceList: "1", name: "General", price: 1000, main: true },
    ...(propia === undefined ? [] : [{ idPriceList: "7", name: "Propia", price: propia, main: false }]),
  ];

  it("lista propia más barata: rige la propia", () => {
    expect(precioDeLista(prices(800), "7")).toBe(800);
  });
  it("lista propia más cara: rige la general", () => {
    expect(precioDeLista(prices(1200), "7")).toBe(1000);
  });
  it("lista propia igual: rige la general", () => {
    expect(precioDeLista(prices(1000), "7")).toBe(1000);
  });
  it("lista propia en 0: rige la general (se puede comprar)", () => {
    expect(precioDeLista(prices(0), "7")).toBe(1000);
  });
  it("lista propia ausente: rige la general", () => {
    expect(precioDeLista(prices(), "7")).toBe(1000);
  });
});

/**
 * Cuenta de Alegra del despliegue (`SHOP_CUENTA_ALEGRA`): la llamada se autentica con las credenciales
 * de ESA cuenta y, si faltan, no sale ninguna petición (nunca con las de la principal).
 */
describe("apiFetch con la cuenta de Alegra del despliegue", () => {
  const basic = (email: string, token: string) => `Basic ${Buffer.from(`${email}:${token}`).toString("base64")}`;
  const autorizacionDe = (fetchMock: ReturnType<typeof vi.fn>) =>
    (fetchMock.mock.calls[0][1] as RequestInit & { headers: Record<string, string> }).headers.Authorization;

  beforeEach(() => {
    vi.stubEnv("ALEGRA_EMAIL", "igz@cliente.example");
    vi.stubEnv("ALEGRA_TOKEN", "token-igz");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("sin SHOP_CUENTA_ALEGRA usa las credenciales de la principal (como siempre)", async () => {
    vi.stubEnv("SHOP_CUENTA_ALEGRA", "");
    const fetchMock = vi.fn(async () => respuesta(200, { id: "7" }));
    vi.stubGlobal("fetch", fetchMock);
    await getItem("7");
    expect(autorizacionDe(fetchMock)).toBe(basic("igz@cliente.example", "token-igz"));
  });

  it("con SHOP_CUENTA_ALEGRA=mdp usa ALEGRA_EMAIL_MDP / ALEGRA_TOKEN_MDP", async () => {
    vi.stubEnv("SHOP_CUENTA_ALEGRA", "mdp");
    vi.stubEnv("ALEGRA_EMAIL_MDP", "mdp@cliente.example");
    vi.stubEnv("ALEGRA_TOKEN_MDP", "token-mdp");
    const fetchMock = vi.fn(async () => respuesta(200, { id: "7" }));
    vi.stubGlobal("fetch", fetchMock);
    await getItem("7");
    expect(autorizacionDe(fetchMock)).toBe(basic("mdp@cliente.example", "token-mdp"));
  });

  it("mdp sin sus credenciales: rechaza sin llamar a fetch y el log no lleva valores", async () => {
    vi.stubEnv("SHOP_CUENTA_ALEGRA", "mdp");
    vi.stubEnv("ALEGRA_EMAIL_MDP", "mdp@cliente.example");
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi.fn(async () => respuesta(200, {}));
    vi.stubGlobal("fetch", fetchMock);
    await expect(getItem("7")).rejects.toThrow(/ALEGRA_TOKEN_MDP/);
    expect(fetchMock).not.toHaveBeenCalled();
    const logueado = errorLog.mock.calls.flat().join(" ");
    expect(logueado).toMatch(/ALEGRA_TOKEN_MDP/);
    for (const valor of ["igz@cliente.example", "token-igz", "mdp@cliente.example"]) {
      expect(logueado).not.toContain(valor);
    }
  });
});
