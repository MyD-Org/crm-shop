import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// El handler de Clerk no participa en estos casos (las rutas públicas salen
// antes); se reemplaza para no depender de claves de Clerk en el test.
const clerk = vi.fn();
vi.mock("@clerk/nextjs/server", () => ({ clerkMiddleware: () => clerk }));

/**
 * Guarda estática: todo `/api/internal/<x>/revalidar` lo llama el CRM con
 * Bearer y sin cookie de gate. Si no está en RUTAS_PUBLICAS, la cortina de
 * "Próximamente" responde 200 con HTML y el CRM lo da por propagado.
 *
 * Lo mismo para todo `/api/webhooks/<x>`: lo llama un servidor externo (Clerk
 * vía Svix) sin cookie.
 */

const PROXY = fileURLToPath(new URL("./proxy.ts", import.meta.url));
const INTERNAL = fileURLToPath(new URL("./app/api/internal", import.meta.url));
const WEBHOOKS = fileURLToPath(new URL("./app/api/webhooks", import.meta.url));

function rutasWebhooks(): string[] {
  return readdirSync(WEBHOOKS, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .flatMap((d) => {
      try {
        readFileSync(join(WEBHOOKS, d.name, "route.ts"));
        return [`/api/webhooks/${d.name}`];
      } catch {
        return [];
      }
    });
}

function rutasRevalidar(): string[] {
  return readdirSync(INTERNAL, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .flatMap((d) => {
      try {
        readFileSync(join(INTERNAL, d.name, "revalidar", "route.ts"));
        return [`/api/internal/${d.name}/revalidar`];
      } catch {
        return [];
      }
    });
}

describe("proxy: RUTAS_PUBLICAS", () => {
  it("incluye cada endpoint interno de revalidación", () => {
    const texto = readFileSync(PROXY, "utf8");
    const rutas = rutasRevalidar();
    for (const ruta of rutas) expect(texto).toContain(`"${ruta}"`);
  });

  it("incluye cada webhook de /api/webhooks", () => {
    const texto = readFileSync(PROXY, "utf8");
    const rutas = rutasWebhooks();
    expect(rutas).toContain("/api/webhooks/clerk");
    for (const ruta of rutas) expect(texto).toContain(`"${ruta}"`);
  });

  it("incluye la baja de un clic del aviso de reingreso (la llama el servidor de correo)", () => {
    expect(readFileSync(PROXY, "utf8")).toContain('"/api/aviso-reingreso/baja"');
  });

  describe("con el gate de Próximamente activo", () => {
    afterEach(() => {
      delete process.env.SITE_AUTH_USER;
      delete process.env.SITE_AUTH_PASSWORD;
      clerk.mockReset();
    });

    const post = (ruta: string) =>
      new NextRequest(`https://tienda.example${ruta}`, { method: "POST", body: "{}" });

    it("el webhook de Clerk llega al handler (no recibe el HTML del gate)", async () => {
      process.env.SITE_AUTH_USER = "equipo";
      process.env.SITE_AUTH_PASSWORD = "clave-de-prueba";
      const { proxy } = await import("./proxy");
      const r = await proxy(post("/api/webhooks/clerk"), {} as never);
      expect(r.headers.get("x-middleware-next")).toBe("1");
      expect(r.headers.get("content-type") ?? "").not.toContain("text/html");
      expect(clerk).not.toHaveBeenCalled();
    });

    it("la búsqueda del agente del chat llega al handler (la llama ai-api, sin cookie)", async () => {
      process.env.SITE_AUTH_USER = "equipo";
      process.env.SITE_AUTH_PASSWORD = "clave-de-prueba";
      const { proxy } = await import("./proxy");
      const r = await proxy(new NextRequest("https://tienda.example/api/chat-ia/buscar?q=led"), {} as never);
      expect(r.headers.get("x-middleware-next")).toBe("1");
      expect(clerk).not.toHaveBeenCalled();
    });

    it("la redirección del QR a Instagram no recibe la cortina", async () => {
      process.env.SITE_AUTH_USER = "equipo";
      process.env.SITE_AUTH_PASSWORD = "clave-de-prueba";
      const { proxy } = await import("./proxy");
      const r = await proxy(new NextRequest("https://tienda.example/ig/tienda.ejemplo?utm_source=qr"), {} as never);
      expect(r.headers.get("x-middleware-next")).toBe("1");
      expect(clerk).not.toHaveBeenCalled();
    });

    it("la imagen para compartir llega al handler sin cookie de gate ni Clerk", async () => {
      process.env.SITE_AUTH_USER = "equipo";
      process.env.SITE_AUTH_PASSWORD = "clave-de-prueba";
      const { proxy } = await import("./proxy");
      const r = await proxy(new NextRequest("https://tienda.example/imagen-para-compartir"), {} as never);
      expect(r.headers.get("x-middleware-next")).toBe("1");
      expect(r.headers.get("content-type") ?? "").not.toContain("text/html");
      expect(clerk).not.toHaveBeenCalled();
    });

    it.each([
      "/api/internal/envios",
      "/api/internal/envios/00000000-0000-4000-8000-0000000000f1",
      "/api/internal/envios/proveedores",
    ])("%s llega al handler (la llama el CRM, sin cookie)", async (ruta) => {
      process.env.SITE_AUTH_USER = "equipo";
      process.env.SITE_AUTH_PASSWORD = "clave-de-prueba";
      const { proxy } = await import("./proxy");
      const r = await proxy(post(ruta), {} as never);
      expect(r.headers.get("x-middleware-next")).toBe("1");
      expect(clerk).not.toHaveBeenCalled();
    });

    it("control: bajo /api/internal/envios sólo pasa un id de pedido", async () => {
      process.env.SITE_AUTH_USER = "equipo";
      process.env.SITE_AUTH_PASSWORD = "clave-de-prueba";
      const { proxy } = await import("./proxy");
      const r = await proxy(post("/api/internal/envios/otra-cosa"), {} as never);
      expect(r.headers.get("content-type")).toContain("text/html");
    });

    it("control: otra API sin cookie sí recibe la cortina", async () => {
      process.env.SITE_AUTH_USER = "equipo";
      process.env.SITE_AUTH_PASSWORD = "clave-de-prueba";
      const { proxy } = await import("./proxy");
      const r = await proxy(post("/api/carrito"), {} as never);
      expect(r.headers.get("content-type")).toContain("text/html");
    });
  });
});

describe("proxy: webhook de pagos (caracterización MP)", () => {
  afterEach(() => {
    delete process.env.SITE_AUTH_USER;
    delete process.env.SITE_AUTH_PASSWORD;
    clerk.mockReset();
  });

  it("el webhook de Mercado Pago llega al handler con el gate activo", async () => {
    process.env.SITE_AUTH_USER = "equipo";
    process.env.SITE_AUTH_PASSWORD = "clave-de-prueba";
    const { proxy } = await import("./proxy");
    const r = await proxy(
      new NextRequest("https://tienda.example/api/pagos/mercadopago/webhook", { method: "POST", body: "{}" }),
      {} as never,
    );
    expect(r.headers.get("x-middleware-next")).toBe("1");
    expect(clerk).not.toHaveBeenCalled();
  });

  it("el webhook genérico de cualquier procesador llega al handler con el gate activo", async () => {
    process.env.SITE_AUTH_USER = "equipo";
    process.env.SITE_AUTH_PASSWORD = "clave-de-prueba";
    const { proxy } = await import("./proxy");
    const r = await proxy(
      new NextRequest("https://tienda.example/api/pagos/payway/webhook", { method: "POST", body: "{}" }),
      {} as never,
    );
    expect(r.headers.get("x-middleware-next")).toBe("1");
    expect(clerk).not.toHaveBeenCalled();
  });

  it("control: el cobro genérico (con sesión) y rutas parecidas siguen pasando por el gate", async () => {
    process.env.SITE_AUTH_USER = "equipo";
    process.env.SITE_AUTH_PASSWORD = "clave-de-prueba";
    const { proxy } = await import("./proxy");
    for (const ruta of ["/api/pagos/payway", "/api/pagos/payway/otra/webhook", "/api/pagos/webhook"]) {
      const r = await proxy(new NextRequest(`https://tienda.example${ruta}`, { method: "POST", body: "{}" }), {} as never);
      expect(r.headers.get("content-type"), ruta).toContain("text/html");
    }
  });

  it("control: la ruta de cobro (con sesión) sí pasa por el gate", async () => {
    process.env.SITE_AUTH_USER = "equipo";
    process.env.SITE_AUTH_PASSWORD = "clave-de-prueba";
    const { proxy } = await import("./proxy");
    const r = await proxy(
      new NextRequest("https://tienda.example/api/pagos/mercadopago", { method: "POST", body: "{}" }),
      {} as never,
    );
    expect(r.headers.get("content-type")).toContain("text/html");
  });
});

/**
 * El logo de los mails se sirve desde public/images: si el proxy corre sobre
 * esa ruta, con el gate puesto la URL devuelve la página de "Próximamente" y el
 * logo sale roto en todos los mails.
 */
describe("matcher del proxy", () => {
  it("no corre sobre public/images (logo de los mails) y sí sobre las páginas", async () => {
    const { config } = await import("./proxy");
    const patron = new RegExp(`^${config.matcher[0]}$`);
    expect(patron.test("/images/central-led/logo-mail.png")).toBe(false);
    expect(patron.test("/catalogo")).toBe(true);
    expect(patron.test("/producto/123")).toBe(true);
  });
});
