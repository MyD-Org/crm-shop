import { URL_SDK_NAVE } from "./pagos/nave-embebido";
import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config";
import { cspAplicada, headersCheckout, headersDeSeguridad, headersPagar, hostFrontendClerk, politicaCsp, RUTA_REPORTE_CSP, type EnvCsp } from "./headers-seguridad";

const clave = (host: string) => `pk_live_${Buffer.from(`${host}$`).toString("base64")}`;

describe("headers() de next.config", () => {
  it("aplica los headers de seguridad a todas las rutas", async () => {
    const reglas = await nextConfig.headers!();
    const todas = reglas.find((r) => r.source === "/:path*");
    expect(todas).toBeDefined();
    const h = Object.fromEntries(todas!.headers.map((x) => [x.key, x.value]));
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
    expect(h["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(h["X-Frame-Options"]).toBe("DENY");
    expect(h["Permissions-Policy"]).toBe("camera=(self), microphone=(), geolocation=(self)");
    expect(h["Strict-Transport-Security"]).toMatch(/^max-age=\d+/);
    expect(h["Content-Security-Policy-Report-Only"]).toContain("default-src 'self'");
  });

  it("sin CSP_APLICAR: Report-Only en producción y en local, aplicada en el Preview (staging)", () => {
    const claves = (env: EnvCsp) => headersDeSeguridad(env).map((h) => h.key);
    for (const env of [{}, { VERCEL_ENV: "production" }, { VERCEL_ENV: "development" }]) {
      expect(claves(env)).toContain("Content-Security-Policy-Report-Only");
      expect(claves(env)).not.toContain("Content-Security-Policy");
    }
    expect(claves({ VERCEL_ENV: "preview" })).toContain("Content-Security-Policy");
    expect(claves({ VERCEL_ENV: "preview" })).not.toContain("Content-Security-Policy-Report-Only");
  });

  it("CSP_APLICAR manda sobre el entorno", () => {
    expect(cspAplicada({ VERCEL_ENV: "production", CSP_APLICAR: "1" })).toBe(true);
    expect(cspAplicada({ VERCEL_ENV: "production", CSP_APLICAR: "true" })).toBe(true);
    expect(cspAplicada({ VERCEL_ENV: "preview", CSP_APLICAR: "0" })).toBe(false);
    expect(cspAplicada({ VERCEL_ENV: "preview", CSP_APLICAR: "no" })).toBe(false);
    // Valor no reconocido: se decide por el entorno.
    expect(cspAplicada({ VERCEL_ENV: "preview", CSP_APLICAR: "quizás" })).toBe(true);
    expect(cspAplicada({ VERCEL_ENV: "production", CSP_APLICAR: "quizás" })).toBe(false);
  });
});

describe("politicaCsp", () => {
  it("fichas técnicas: el PDF en iframe sale de los medios (frame-src y object-src); telemetría de Clerk", () => {
    const csp = politicaCsp({ SHOP_MEDIA_HOSTS: "media.plataforma.example" });
    expect(csp).toMatch(/frame-src [^;]*https:\/\/media\.plataforma\.example/);
    expect(csp).toMatch(/object-src 'self' https:\/\/media\.plataforma\.example/);
    expect(csp).toMatch(/connect-src [^;]*https:\/\/clerk-telemetry\.com/);
  });

  it("protección anti-bots de Clerk: script del CDN y sondas", () => {
    const csp = politicaCsp({});
    expect(csp).toMatch(/script-src [^;]*https:\/\/cdn\.protect\.clerk\.com/);
    expect(csp).toMatch(/connect-src [^;]*https:\/\/\*\.protect\.clerk\.com/);
  });

  it("deriva el Frontend API de Clerk de la publishable key", () => {
    expect(hostFrontendClerk(clave("clerk.tienda.example"))).toBe("clerk.tienda.example");
    expect(hostFrontendClerk(undefined)).toBeNull();
    expect(hostFrontendClerk("cualquier cosa")).toBeNull();
    const csp = politicaCsp({ NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: clave("clerk.tienda.example") });
    expect(csp).toMatch(/script-src [^;]*https:\/\/clerk\.tienda\.example/);
    expect(csp).toMatch(/connect-src [^;]*https:\/\/clerk\.tienda\.example/);
  });

  it("videos de las páginas de marca: reproductor de YouTube sin cookies y de Vimeo, y miniaturas de YouTube", () => {
    const csp = politicaCsp({});
    expect(csp).toMatch(/frame-src [^;]*https:\/\/www\.youtube-nocookie\.com/);
    expect(csp).toMatch(/frame-src [^;]*https:\/\/player\.vimeo\.com/);
    expect(csp).toMatch(/img-src [^;]*https:\/\/i\.ytimg\.com/);
  });

  it("incluye Mercado Pago, los medios de SHOP_MEDIA_HOSTS y R2", () => {
    const csp = politicaCsp({
      SHOP_MEDIA_HOSTS: "media.plataforma.example, otro.example",
      R2_SHOP_MEDIA_PUBLIC_URL: "https://media.plataforma.example",
    });
    expect(csp).toMatch(/script-src [^;]*https:\/\/sdk\.mercadopago\.com/);
    expect(csp).toMatch(/frame-src [^;]*https:\/\/\*\.mercadopago\.com/);
    // Script de seguridad (www.mercadopago.com/v2/security.js) y su llamada a api.mercadopago.com: los
    // cubre el comodín, sin orígenes nuevos.
    expect(csp).toMatch(/script-src [^;]*https:\/\/\*\.mercadopago\.com/);
    expect(csp).toMatch(/connect-src [^;]*https:\/\/\*\.mercadopago\.com/);
    expect(csp).toMatch(/frame-src [^;]*https:\/\/\*\.mercadopago\.com\.ar/);
    expect(csp).toMatch(/form-action [^;]*https:\/\/\*\.mercadopago\.com\.ar/);
    expect(csp).toMatch(/img-src [^;]*https:\/\/media\.plataforma\.example [^;]*https:\/\/otro\.example/);
    expect(csp).toMatch(/connect-src [^;]*https:\/\/\*\.r2\.cloudflarestorage\.com/);
    // Los videos de la home salen del mismo bucket.
    expect(csp).toMatch(/media-src 'self' blob: https:\/\/media\.plataforma\.example [^;]*https:\/\/otro\.example/);
    // Sin duplicar el host que aparece en las dos variables: una vez por directiva (img, media, frame, object).
    expect(csp.match(/https:\/\/media\.plataforma\.example/g)).toHaveLength(4);
  });

  it("'unsafe-eval' sólo en desarrollo, y report-uri sólo si está la variable", () => {
    expect(politicaCsp({ NODE_ENV: "production" })).not.toContain("unsafe-eval");
    expect(politicaCsp({ NODE_ENV: "development" })).toContain("'unsafe-eval'");
    // Sin variable, los reportes van a la ruta propia.
    expect(politicaCsp({})).toContain(`report-uri ${RUTA_REPORTE_CSP}`);
    expect(politicaCsp({ CSP_REPORT_URI: "https://reportes.example/csp" })).toContain(
      "report-uri https://reportes.example/csp",
    );
  });

  it("tracking: Meta y GA4 sólo con su ID cargado", () => {
    const sin = politicaCsp({ NODE_ENV: "production" });
    expect(sin).not.toContain("facebook");
    expect(sin).not.toContain("googletagmanager");
    expect(sin).not.toContain("va.vercel-scripts.com");

    const con = politicaCsp({ NODE_ENV: "production", META_PIXEL_ID: "1234567890", GA4_MEASUREMENT_ID: "G-ABC123" });
    expect(con).toMatch(/script-src [^;]*https:\/\/connect\.facebook\.net/);
    expect(con).toMatch(/img-src [^;]*https:\/\/www\.facebook\.com/);
    expect(con).toMatch(/connect-src [^;]*https:\/\/www\.facebook\.com/);
    expect(con).toMatch(/script-src [^;]*https:\/\/www\.googletagmanager\.com/);
    expect(con).toMatch(/connect-src [^;]*https:\/\/\*\.google-analytics\.com [^;]*https:\/\/\*\.analytics\.google\.com/);
    expect(con).toMatch(/img-src [^;]*https:\/\/\*\.google-analytics\.com/);
  });

  it("el script de Vercel Analytics de desarrollo sólo en desarrollo", () => {
    expect(politicaCsp({ NODE_ENV: "development" })).toMatch(/script-src [^;]*https:\/\/va\.vercel-scripts\.com/);
  });
});

describe("Payway: connect-src sólo en las páginas de checkout", () => {
  // Sólo con variables de una cuenta (sufijo _MDP): la CSP no lee las variables de Payway, las lee
  // `paywayParaCsp` de credenciales.ts. Dobles de prueba: nunca valores reales.
  const env = {
    PAYWAY_API_PRIVATE_KEY_MDP: "clave-privada-de-prueba",
    PAYWAY_API_PUBLIC_KEY_MDP: "clave-publica-de-prueba",
    PAYWAY_BASE_URL: "https://payway.example/api/v2",
  } as EnvCsp;

  it("con una cuenta Payway completa, el checkout puede conectar con el host de Payway", () => {
    const csp = politicaCsp(env, { checkout: true });
    expect(csp).toMatch(/connect-src [^;]*https:\/\/payway\.example(?:[ ;]|$)/);
    // El SDK oficial (decidir.js) se sirve desde el host de Payway; sin frame-src: no hay iframe.
    expect(csp).toMatch(/script-src [^;]*https:\/\/ventasonline\.payway\.com\.ar/);
    expect(csp).not.toMatch(/frame-src [^;]*payway/);
    // Huella de dispositivo de Cybersource (el SDK la carga: ver CYBERSOURCE_FINGERPRINT).
    for (const d of ["script-src", "frame-src", "img-src", "connect-src"]) {
      expect(csp).toMatch(new RegExp(`${d} [^;]*https://h\\.online-metrix\\.net`));
    }
    // Sólo el origen: ni ruta ni las keys.
    expect(csp).not.toContain("/api/v2");
    expect(csp).not.toContain("clave-publica-de-prueba");
    expect(csp).not.toContain("clave-privada-de-prueba");
  });

  it("el resto del sitio no lo incluye", () => {
    expect(politicaCsp(env)).not.toContain("payway");
    expect(politicaCsp(env)).not.toContain("online-metrix");
    expect(politicaCsp(env, { checkout: false })).not.toContain("payway");
  });

  it("sin ninguna cuenta Payway completa, o sin base https válida, tampoco en el checkout", () => {
    const sinCuenta = { PAYWAY_BASE_URL: "https://payway.example/api/v2" } as EnvCsp;
    expect(politicaCsp(sinCuenta, { checkout: true })).not.toContain("payway");
    const sinSufijo = {
      PAYWAY_API_PRIVATE_KEY: "a",
      PAYWAY_API_PUBLIC_KEY: "b",
      PAYWAY_BASE_URL: "https://payway.example",
    } as EnvCsp;
    expect(politicaCsp(sinSufijo, { checkout: true })).not.toContain("payway");
    const http = { ...env, PAYWAY_BASE_URL: "http://payway.example" } as EnvCsp;
    expect(politicaCsp(http, { checkout: true })).not.toContain("payway");
    expect(politicaCsp({ PAYWAY_API_PUBLIC_KEY_MDP: "k" } as EnvCsp, { checkout: true })).not.toContain("payway");
  });

  it("la opción `payway` explícita manda sobre el entorno", () => {
    expect(politicaCsp({}, { checkout: true, payway: { origen: "https://otra.example" } })).toContain("https://otra.example");
    expect(politicaCsp(env, { checkout: true, payway: null })).not.toContain("payway");
  });

  it("next.config: una regla propia para /checkout, posterior a la general (la última gana)", async () => {
    const prev = { ...process.env };
    Object.assign(process.env, env);
    try {
      const reglas = await nextConfig.headers!();
      const iGeneral = reglas.findIndex((r) => r.source === "/:path*");
      const iCheckout = reglas.findIndex((r) => r.source === "/checkout");
      expect(iGeneral).toBeGreaterThanOrEqual(0);
      expect(iCheckout).toBeGreaterThan(iGeneral);
      const csp = (i: number) =>
        reglas[i].headers.find((h) => h.key === "Content-Security-Policy-Report-Only")!.value;
      expect(csp(iCheckout)).toContain("https://payway.example");
      expect(csp(iGeneral)).not.toContain("payway");
    } finally {
      process.env = prev;
    }
  });
});

describe("Nave dentro de la tienda: sólo en /checkout/nave", () => {
  const env = {
    NAVE_ENTORNO: "sandbox",
    NAVE_CLIENT_ID_MDP: "id",
    NAVE_CLIENT_SECRET_MDP: "secreto",
    NAVE_POS_ID_MDP: "pos",
    NAVE_WEBHOOK_KEY_MDP: "clave",
    NAVE_PUBLIC_KEY_MDP: "publica-de-prueba",
  } as EnvCsp;

  it("suma el SDK (la versión fija) y los hosts de Nave, sin su analítica ni la key", () => {
    const csp = politicaCsp(env, { nave: true });
    const base = URL_SDK_NAVE.replace(/dist\/.*$/, "");
    expect(base).toMatch(/@\d+\.\d+\.\d+\/$/);
    expect(csp).toMatch(/script-src [^;]*cdn\.jsdelivr\.net/);
    expect(csp).toContain(` ${base} `);
    expect(csp).toMatch(/connect-src [^;]*https:\/\/\*\.ranty\.io/);
    expect(csp).not.toMatch(/googletagmanager|amplitude|unsafe-eval|publica-de-prueba/);
  });

  it("ni el resto del checkout, ni sin key pública", () => {
    expect(politicaCsp(env, { checkout: true })).not.toMatch(/ranty|jsdelivr/);
    expect(politicaCsp(env)).not.toMatch(/ranty|jsdelivr/);
    expect(politicaCsp({ ...env, NAVE_PUBLIC_KEY_MDP: "" } as EnvCsp, { nave: true })).not.toMatch(/ranty|jsdelivr/);
  });

  it("next.config: su regla va después de la general, sin caché ni indexado", async () => {
    const reglas = await nextConfig.headers!();
    const i = reglas.findIndex((r) => r.source === "/checkout/nave");
    expect(i).toBeGreaterThan(reglas.findIndex((r) => r.source === "/:path*"));
    expect(reglas[i].headers).toEqual(
      expect.arrayContaining([
        { key: "Cache-Control", value: "no-store" },
        { key: "X-Robots-Tag", value: "noindex, nofollow" },
      ]),
    );
  });
});

describe("compra de invitado: headers de las páginas con una credencial en la URL", () => {
  const valores = (hs: { key: string; value: string }[], key: string) => hs.filter((h) => h.key === key).map((h) => h.value);

  it("/pagar/:path*: sin referrer, sin caché, sin indexar (y una sola Referrer-Policy)", () => {
    const hs = headersPagar({});
    expect(valores(hs, "Referrer-Policy")).toEqual(["no-referrer"]);
    expect(valores(hs, "Cache-Control")).toEqual(["no-store"]);
    expect(valores(hs, "X-Robots-Tag")).toEqual(["noindex, nofollow"]);
    // Sigue llevando el resto de los headers de seguridad y la política del checkout.
    expect(valores(hs, "X-Frame-Options")).toEqual(["DENY"]);
    expect(valores(hs, "Strict-Transport-Security")).toHaveLength(1);
    expect(valores(hs, "Content-Security-Policy-Report-Only")[0]).toContain("default-src 'self'");
  });

  it("/pagar monta el formulario de pago: lleva el host de Payway como el checkout", () => {
    const pagar = valores(headersPagar({}, { payway: { origen: "https://payway.example" } }), "Content-Security-Policy-Report-Only")[0];
    expect(pagar).toContain("https://payway.example");
  });

  it("/checkout (puede volver de Mercado Pago con el token): sin caché, con su política de siempre", () => {
    const hs = headersCheckout({}, { payway: { origen: "https://payway.example" } });
    expect(valores(hs, "Cache-Control")).toEqual(["no-store"]);
    expect(valores(hs, "Referrer-Policy")).toEqual(["strict-origin-when-cross-origin"]);
    const csp = valores(hs, "Content-Security-Policy-Report-Only")[0];
    expect(csp).toBe(politicaCsp({}, { checkout: true, payway: { origen: "https://payway.example" } }));
  });

  it("el resto del sitio NO queda sin caché ni sin referrer por esto", () => {
    const hs = headersDeSeguridad({});
    expect(valores(hs, "Cache-Control")).toEqual([]);
    expect(valores(hs, "X-Robots-Tag")).toEqual([]);
    expect(valores(hs, "Referrer-Policy")).toEqual(["strict-origin-when-cross-origin"]);
  });

  it("next.config: la regla de /pagar va después de la general (la última gana)", async () => {
    const reglas = await nextConfig.headers!();
    const iGeneral = reglas.findIndex((r) => r.source === "/:path*");
    const iPagar = reglas.findIndex((r) => r.source === "/pagar/:path*");
    expect(iPagar).toBeGreaterThan(iGeneral);
    expect(valores(reglas[iPagar].headers, "Referrer-Policy")).toEqual(["no-referrer"]);
    const iCheckout = reglas.findIndex((r) => r.source === "/checkout");
    expect(valores(reglas[iCheckout].headers, "Cache-Control")).toEqual(["no-store"]);
  });

  it("Turnstile en /checkout: la CSP deja cargar el script y el iframe de Cloudflare (Q5)", () => {
    const csp = politicaCsp({}, { checkout: true, payway: null });
    expect(csp).toMatch(/script-src [^;]*https:\/\/challenges\.cloudflare\.com/);
    expect(csp).toMatch(/frame-src [^;]*https:\/\/challenges\.cloudflare\.com/);
  });
});
