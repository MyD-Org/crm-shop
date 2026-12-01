import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./tenant", () => ({ shopTenantId: () => "tenant-a" }));

import { avisarVentaAlCrm } from "./aviso-crm-venta";

const PEDIDO = "00000000-0000-4000-8000-000000000001";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("avisarVentaAlCrm", () => {
  it("sin configuración no llama al CRM", async () => {
    vi.stubEnv("CRM_ADMIN_URL", "");
    vi.stubEnv("VENTAS_AVISO_SECRET", "");
    const f = vi.fn();
    await avisarVentaAlCrm(PEDIDO, f);
    expect(f).not.toHaveBeenCalled();
  });

  it("manda el bearer y sólo los ids", async () => {
    vi.stubEnv("CRM_ADMIN_URL", "https://crm.plataforma.example/");
    vi.stubEnv("VENTAS_AVISO_SECRET", "secreto-de-prueba");
    const f = vi.fn(async () => new Response('{"ok":true}', { status: 200 }));
    await avisarVentaAlCrm(PEDIDO, f);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://crm.plataforma.example/api/internal/ventas/pedido");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer secreto-de-prueba");
    expect(JSON.parse(String(init.body))).toEqual({ tenantId: "tenant-a", pedidoId: PEDIDO });
  });

  it("si el CRM no responde, no lanza", async () => {
    vi.stubEnv("CRM_ADMIN_URL", "https://crm.plataforma.example");
    vi.stubEnv("VENTAS_AVISO_SECRET", "secreto-de-prueba");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const f = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(avisarVentaAlCrm(PEDIDO, f)).resolves.toBeUndefined();
  });
});
