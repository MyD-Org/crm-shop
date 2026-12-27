import { describe, expect, it } from "vitest";
import {
  accionDeMensajeNave,
  entornoSdkNave,
  leerPagoNave,
  prepararPagoNave,
  tokenDelFragmento,
  urlDeVuelta,
} from "./nave-embebido";

const ORIGEN = "https://tienda.example";
const REDIRECCION = "https://checkout-sandbox.ranty.io/pr-1";
const PEDIDO = { numero: "PED-1", total: 100000 };
const respuesta = (extra: object = {}) => ({
  redireccion: REDIRECCION,
  volver: `${ORIGEN}/checkout?pedido=p1&pago=nave`,
  embebido: { referencia: "pr-1", publicKey: "publica", entorno: "sandbox" },
  ...extra,
});

function almacen() {
  const m = new Map<string, string>();
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}

describe("prepararPagoNave / leerPagoNave", () => {
  it("deja los datos y lleva a la página de la tienda", () => {
    const a = almacen();
    expect(prepararPagoNave(respuesta(), PEDIDO, ORIGEN, a)).toBe("/checkout/nave");
    expect(leerPagoNave(a)).toEqual({
      referencia: "pr-1",
      publicKey: "publica",
      entorno: "sandbox",
      numero: "PED-1",
      total: 100000,
      redireccion: REDIRECCION,
      volver: "/checkout?pedido=p1&pago=nave",
      invitado: false,
    });
  });

  it("invitado: el token va sólo en el fragmento y nunca se guarda", () => {
    const a = almacen();
    const url = prepararPagoNave(respuesta({ volver: `${ORIGEN}/checkout?pedido=p1&pago=nave&t=tok%2Fen` }), PEDIDO, ORIGEN, a);
    expect(url).toBe("/checkout/nave#t=tok%2Fen");
    expect([...a.m.values()].join()).not.toContain("tok");
    const d = leerPagoNave(a)!;
    expect(d.invitado).toBe(true);
    const token = tokenDelFragmento("#t=tok%2Fen");
    expect(token).toBe("tok/en");
    expect(urlDeVuelta(d, token)).toBe("/checkout?pedido=p1&pago=nave&t=tok%2Fen");
    // Recargó y el token se perdió: no se lo manda a un checkout que no le puede mostrar el pedido.
    expect(urlDeVuelta(d, null)).toBeNull();
  });

  it.each([
    ["sin key pública (se paga en Nave)", { embebido: undefined }],
    ["datos incompletos", { embebido: { referencia: "pr-1", entorno: "sandbox" } }],
    ["entorno desconocido", { embebido: { referencia: "pr-1", publicKey: "k", entorno: "otro" } }],
    ["vuelta a otro sitio", { volver: "https://otro.example/checkout?pedido=p1" }],
    ["sin respaldo", { redireccion: undefined }],
  ])("%s ⇒ null", (_n, extra) => {
    expect(prepararPagoNave(respuesta(extra), PEDIDO, ORIGEN, almacen())).toBeNull();
  });

  it("sin almacenamiento ⇒ null (se paga en Nave)", () => {
    const roto = { getItem: () => null, setItem: () => { throw new Error("bloqueado"); } };
    expect(prepararPagoNave(respuesta(), PEDIDO, ORIGEN, roto)).toBeNull();
  });

  it("lo guardado se valida al leer", () => {
    const con = (v: string) => leerPagoNave({ getItem: () => v });
    expect(con("no es json")).toBeNull();
    expect(con("null")).toBeNull();
    const base = { referencia: "r", publicKey: "k", redireccion: REDIRECCION, volver: "/checkout?pedido=p1" };
    expect(con(JSON.stringify(base))).not.toBeNull();
    expect(con(JSON.stringify({ ...base, volver: "//otro.example" }))).toBeNull();
    expect(con(JSON.stringify({ ...base, redireccion: "javascript:alert(1)" }))).toBeNull();
  });
});

describe("mensajes del SDK", () => {
  it("aprobado o sin más intentos ⇒ volver; no abre ⇒ error; un rechazo se resuelve en el SDK", () => {
    expect(["SUCCESS_PROCESSED", "BLOCKED"].map((type) => accionDeMensajeNave({ type }))).toEqual(["volver", "volver"]);
    expect(["AUTH_ERROR", "PAYMENT_REQUEST_ERROR", "LOAD_DATA_ERROR"].map((type) => accionDeMensajeNave({ type }))).toEqual(["error", "error", "error"]);
    expect(["FAILURE_PROCESSED", "DIRECT_PAYMENT_ERROR", "otro"].map((type) => accionDeMensajeNave({ type }))).toEqual([null, null, null]);
    expect([null, undefined, "x"].map(accionDeMensajeNave)).toEqual([null, null, null]);
  });

  it("entorno del SDK", () => {
    expect([entornoSdkNave("sandbox"), entornoSdkNave("produccion")]).toEqual(["sandbox", "production"]);
  });
});
