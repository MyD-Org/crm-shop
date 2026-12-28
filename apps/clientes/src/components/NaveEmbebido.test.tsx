import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { avisoDelSdk } from "./NaveEmbebido";

const ventana = { location: { origin: "https://tienda.example" } } as unknown as Window;
const msg = (data: unknown, over: Partial<MessageEvent> = {}) =>
  ({ data, origin: "https://tienda.example", source: ventana, ...over }) as unknown as MessageEvent;

describe("avisoDelSdk", () => {
  it("traduce los avisos del SDK de Nave", () => {
    expect(avisoDelSdk(msg({ type: "SUCCESS_PROCESSED" }), ventana)).toBe("aprobado");
    expect(avisoDelSdk(msg({ type: "FAILURE_PROCESSED" }), ventana)).toBe("rechazado");
    expect(avisoDelSdk(msg({ type: "AUTH_ERROR" }), ventana)).toBe("falla");
    expect(avisoDelSdk(msg({ type: "PAYMENT_REQUEST_ERROR" }), ventana)).toBe("falla");
    expect(avisoDelSdk(msg({ type: "INSTALLMENT_PLAN_ERROR" }), ventana)).toBeNull();
    expect(avisoDelSdk(msg("texto"), ventana)).toBeNull();
  });

  it("ignora mensajes de otra ventana u otro origen", () => {
    expect(avisoDelSdk(msg({ type: "SUCCESS_PROCESSED" }, { origin: "https://evil.example" }), ventana)).toBeNull();
    expect(avisoDelSdk(msg({ type: "SUCCESS_PROCESSED" }, { source: null }), ventana)).toBeNull();
  });
});

describe("NaveEmbebido: fuente", () => {
  const fuente = readFileSync(fileURLToPath(new URL("./NaveEmbebido.tsx", import.meta.url)), "utf8");
  it("carga el SDK de la URL fija y no vuelve sola a la tienda", () => {
    expect(fuente).toContain("s.src = URL_SDK_NAVE");
    expect(fuente).toContain("enable_auto_redirect: false");
  });
});
