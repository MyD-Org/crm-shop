import { beforeEach, describe, expect, it, vi } from "vitest";
import { correoArgentino, cuerpoImportar, leerEventos, leerSucursales, letraProvincia } from "./correo-argentino";
import { _reiniciarTokensCorreo } from "./correo-token";
import { ErrorTransportista, type EnvioACrear } from "./tipos";
import { PROVINCIAS_AR } from "../provincias";
import { claveProvincia } from "../sucursales";

const CRED = { cuentaId: "mdp", usuario: "u", clave: "c", customerId: "0000000001", entorno: "test" as const };
const BULTO = { pesoG: 2500, altoCm: 10, anchoCm: 20, largoCm: 30, estimado: false };
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status });
const TOKEN = () => json({ token: "tok", expires: "2099-01-01 00:00:00" });

const RATES = {
  customerId: "0000000001",
  validTo: "2099-06-07T10:31:27.881-03:00",
  rates: [
    { deliveredType: "D", productType: "CP", productName: "Correo Argentino Clasico", price: 498.06, deliveryTimeMin: "2", deliveryTimeMax: "5" },
    { deliveredType: "S", productType: "CP", productName: "Correo Argentino Clasico", price: 398.06, deliveryTimeMin: "2", deliveryTimeMax: "5" },
    { deliveredType: "S", productType: "CP", productName: "roto", price: null },
  ],
};

const ENVIO: EnvioACrear = {
  referencia: "MDP-1",
  numeroPedido: "MDP-1",
  servicio: "CP",
  entrega: "domicilio",
  sucursal: null,
  destinatario: { nombre: "Nombre Ejemplo", telefono: "2230000000", email: "comprador@cliente.example" },
  direccion: { calle: "Calle Ejemplo", altura: "123", piso: "10mo", depto: "A", ciudad: "Rosario", provincia: "santafe", cp: "2000" },
  bulto: { pesoG: 2500, altoCm: 10, anchoCm: 20, largoCm: 30 },
  valorDeclarado: 1000,
};

/** `fetch` que contesta el token y, después, lo que diga `api`. */
function conApi(...api: (() => Response | Promise<Response>)[]) {
  const cola = [...api];
  return vi.fn(async (url: string | URL | Request) => (String(url).endsWith("/token") ? TOKEN() : cola.shift()!()));
}
const motivo = async (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof ErrorTransportista ? e.motivo : String(e)));

beforeEach(() => {
  _reiniciarTokensCorreo();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("cotizar", () => {
  it("manda el bulto y lee las tarifas de domicilio y sucursal; descarta la fila rota", async () => {
    const fetch = conApi(() => json(RATES));
    const r = await correoArgentino(CRED, { fetch }).cotizar({ cpOrigen: "7600", cpDestino: "2000", bulto: BULTO });
    const [url, init] = fetch.mock.calls[1] as unknown as [string, RequestInit];
    expect(url).toBe("https://apitest.correoargentino.com.ar/micorreo/v1/rates");
    expect(JSON.parse(init.body as string)).toEqual({
      customerId: "0000000001",
      postalCodeOrigin: "7600",
      postalCodeDestination: "2000",
      dimensions: { weight: 2500, height: 10, width: 20, length: 30 },
    });
    expect(r).toEqual([
      { servicio: "CP", entrega: "domicilio", nombre: "Correo Argentino Clásico", precio: 498.06, diasMin: 2, diasMax: 5, validoHasta: RATES.validTo },
      { servicio: "CP", entrega: "sucursal", nombre: "Correo Argentino Clásico", precio: 398.06, diasMin: 2, diasMax: 5, validoHasta: RATES.validTo },
    ]);
  });

  it("reutiliza el token y ante un 401 lo renueva una sola vez", async () => {
    const fetch = conApi(() => json(RATES), () => json({}, 401), () => json(RATES), () => json({}, 401), () => json({}, 401));
    const p = correoArgentino(CRED, { fetch });
    const pedir = () => p.cotizar({ cpOrigen: "7600", cpDestino: "2000", bulto: BULTO });
    await pedir();
    await pedir();
    const tokens = () => fetch.mock.calls.filter(([u]) => String(u).endsWith("/token")).length;
    expect(tokens()).toBe(2);
    expect(await motivo(pedir())).toBe("credenciales");
    expect(tokens()).toBe(3);
  });

  it("sin credenciales completas no llama a nadie", async () => {
    const fetch = conApi();
    const p = correoArgentino({ ...CRED, customerId: null }, { fetch });
    expect(p.configurado()).toBe(false);
    expect(await motivo(p.cotizar({ cpOrigen: "7600", cpDestino: "2000", bulto: BULTO }))).toBe("credenciales");
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("crearEnvio: qué significa cada respuesta", () => {
  it.each([
    ["la fecha", () => json({ createdAt: "2026-01-01T00:00:00-03:00" }), "ok"],
    ["402 con mensaje", () => json({ code: "402", message: "Peso no valido" }, 402), "rechazo"],
    ["402 repetido", () => json({ code: "402", message: "La orden ya fue importada con anterioridad." }, 402), "duplicado"],
    ["500", () => json({}, 500), "sin_respuesta"],
    ["200 sin fecha ni mensaje", () => json({}), "sin_respuesta"],
    ["200 con mensaje", () => json({ message: "Tipo de entrega invalido" }), "rechazo"],
    ["red caída", () => Promise.reject(new TypeError("fetch failed")), "sin_respuesta"],
  ])("%s → %s", async (_n, api, esperado) => {
    expect(await motivo(correoArgentino(CRED, { fetch: conApi(api) }).crearEnvio!(ENVIO))).toBe(esperado);
  });

  it("los logs no llevan datos del comprador ni el mensaje", async () => {
    await motivo(correoArgentino(CRED, { fetch: conApi(() => json({ message: "Nombre Ejemplo invalido" }, 402)) }).crearEnvio!(ENVIO));
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("Ejemplo");
  });

  it("a domicilio: letra de provincia, y piso y depto de hasta 3 caracteres", () => {
    expect(cuerpoImportar("1", ENVIO)).toMatchObject({
      extOrderId: "MDP-1",
      shipping: { deliveryType: "D", agency: null, productType: "CP", declaredValue: 1000, weight: 2500, address: { provinceCode: "S", floor: "10m", apartment: "A", postalCode: "2000" } },
    });
  });

  it("a sucursal: el código, sin dirección del comprador", () => {
    const c = cuerpoImportar("1", { ...ENVIO, entrega: "sucursal", sucursal: "S0001" });
    expect(c).toMatchObject({ shipping: { deliveryType: "S", agency: "S0001" } });
    expect(JSON.stringify(c)).not.toContain("Calle Ejemplo");
  });
});

describe("sucursales y seguimiento", () => {
  const agencia = {
    code: "B0107",
    name: "Monte Grande",
    services: { packageReception: true, pickupAvailability: true },
    location: { address: { streetName: "Vicente Lopez", streetNumber: "448", locality: "Monte Grande", city: "Esteban Echeverria", postalCode: "B1842ZAB" } },
    status: "ACTIVE",
  };
  it("lee la sucursal y descarta las inactivas o sin retiro", () => {
    expect(leerSucursales([agencia, { ...agencia, status: "CLOSED" }, { ...agencia, services: { pickupAvailability: false } }])).toEqual([
      { codigo: "B0107", nombre: "Monte Grande", direccion: "Vicente Lopez 448", ciudad: "Monte Grande", cp: "1842" },
    ]);
  });

  it("todas las provincias tienen su letra, sin repetir", () => {
    const letras = PROVINCIAS_AR.map((p) => letraProvincia(claveProvincia(p)));
    expect(letras).not.toContain(null);
    expect(new Set(letras).size).toBe(PROVINCIAS_AR.length);
  });

  it("eventos en lista, sin eventos y número inexistente", async () => {
    const eventos = [{ event: "PREIMPOSICION", date: "28-08-2024 10:33", branch: "CORREO ARGENTINO", status: "", sign: "" }];
    expect(leerEventos([{ trackingNumber: "X", events: eventos }])).toEqual([{ fecha: "28-08-2024 10:33", evento: "PREIMPOSICION", lugar: "CORREO ARGENTINO" }]);
    expect(leerEventos({ id: null, events: [] })).toEqual([]);
    expect(() => leerEventos({ error: "No existe el cliente o pedido", code: "0" })).toThrow(ErrorTransportista);
    const getConCuerpo = vi.fn(async () => ({ status: 200, texto: JSON.stringify([{ events: eventos }]) }));
    const p = correoArgentino(CRED, { fetch: conApi(), getConCuerpo });
    expect(await p.seguimiento!("X1")).toHaveLength(1);
    expect(getConCuerpo).toHaveBeenCalledWith(expect.stringContaining("/shipping/tracking"), expect.objectContaining({ cuerpo: '{"shippingId":"X1"}' }));
  });
});
