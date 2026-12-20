import { beforeEach, describe, expect, it, vi } from "vitest";
import { reglaLegada } from "@/lib/envio-gratis";
import { metodoDePrueba } from "@/test/envio-metodo";

/**
 * Sin sesión el carrito también cotiza, con la lista principal (L1): el
 * visitante ve el IVA y el total final. La sesión se exige recién para comprar.
 */

let identidad: { clerkUserId: string | null; cliente: { codigocliente: string } | null };
const cotizar = vi.fn();
const listaPrivadaDelComprador = vi.fn();
let configEnvio: ConfigEnvio = CONFIG_ENVIO_DEFAULT;

vi.mock("@/lib/auth", () => ({ identidadActual: async () => identidad }));
vi.mock("@/lib/lista-cuenta-repo", () => ({ listaPrivadaDelComprador: () => listaPrivadaDelComprador() }));
vi.mock("@/lib/cotizacion", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/cotizacion")>()),
  cotizar: (...a: unknown[]) => cotizar(...a),
}));
// La config de envío se relee SIN caché en cada cotización.
vi.mock("@/lib/sucursales-repo", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/sucursales-repo")>()),
  leerConfigEnvio: async () => configEnvio,
}));

import { POST } from "./route";
import { CONFIG_ENVIO_DEFAULT, type ConfigEnvio } from "@/lib/envio";

function pedido(ip = "203.0.113.7") {
  return new Request("https://tienda.example/api/carrito/cotizar", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify({ items: [{ id: "1", qty: 2 }] }),
  });
}

beforeEach(() => {
  configEnvio = CONFIG_ENVIO_DEFAULT;
  identidad = { clerkUserId: null, cliente: null };
  cotizar.mockReset();
  cotizar.mockResolvedValue({
    lineas: [],
    subtotal: 1000,
    iva: 210,
    costoEnvio: 0,
    total: 1210,
    hayProblemas: false,
  });
  listaPrivadaDelComprador.mockReset();
  listaPrivadaDelComprador.mockResolvedValue("lista-privada-a");
});

describe("POST /api/carrito/cotizar", () => {
  it("sin sesión cotiza a precio público (sin lista privada) y ni la consulta", async () => {
    const r = await POST(pedido());
    expect(r.status).toBe(200);
    expect((await r.json()).total).toBe(1210);
    expect(cotizar).toHaveBeenCalledWith([{ id: "1", qty: 2 }], {
      idListaPrivada: null,
      entregaTipo: "retiro",
      soloVisibles: false,
    });
    expect(listaPrivadaDelComprador).not.toHaveBeenCalled();
  });

  it("con cliente de cuenta corriente con lista enlazada cotiza con su lista privada", async () => {
    identidad = { clerkUserId: "user_1", cliente: { codigocliente: "C1" } };
    await POST(pedido());
    expect(cotizar).toHaveBeenCalledWith(expect.any(Array), {
      idListaPrivada: "lista-privada-a",
      entregaTipo: "retiro",
      soloVisibles: false,
    });
  });

  it("con cliente sin lista privada (contado, sin enlace) cotiza a precio público", async () => {
    identidad = { clerkUserId: "user_1", cliente: { codigocliente: "C2" } };
    listaPrivadaDelComprador.mockResolvedValue(null);
    await POST(pedido());
    expect(cotizar).toHaveBeenCalledWith(expect.any(Array), {
      idListaPrivada: null,
      entregaTipo: "retiro",
      soloVisibles: false,
    });
  });

  it("el body no puede traer la lista privada", async () => {
    identidad = { clerkUserId: "user_1", cliente: { codigocliente: "C2" } };
    listaPrivadaDelComprador.mockResolvedValue(null);
    await POST(
      new Request("https://tienda.example/api/carrito/cotizar", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.9" },
        body: JSON.stringify({ items: [{ id: "1", qty: 1 }], idListaPrivada: "lista-privada-a", listaId: "lista-privada-a" }),
      }),
    );
    expect((cotizar.mock.calls[0][1] as { idListaPrivada: unknown }).idListaPrivada).toBeNull();
  });

  it("sin sesión el techo es por IP (frena bots)", async () => {
    for (let i = 0; i < 60; i++) expect((await POST(pedido("203.0.113.3"))).status).toBe(200);
    expect((await POST(pedido("203.0.113.3"))).status).toBe(429);
    // Otra IP no comparte el techo.
    expect((await POST(pedido("203.0.113.4"))).status).toBe(200);
  });
});

describe("POST /api/carrito/cotizar — envío evaluado con la config releída", () => {
  const conProvincia = (provincia?: string) =>
    new Request("https://tienda.example/api/carrito/cotizar", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.50" },
      body: JSON.stringify({ items: [{ id: "1", qty: 2 }], entregaTipo: "envio", provincia }),
    });

  it("gratis apagado: disponible, a coordinar, motivo gratis_apagado", async () => {
    const { envio } = await (await POST(conProvincia("Misiones"))).json();
    expect(envio).toMatchObject({ disponible: true, gratis: false, aCoordinar: true, motivo: "gratis_apagado" });
  });

  it("en alcance con el mínimo cumplido: gratis; bajo el mínimo: dice cuánto falta", async () => {
    configEnvio = { domicilioActivo: true, gratisReglas: reglaLegada({ alcance: "provincias", provincias: ["misiones"], minimo: 1000 }) };
    expect((await (await POST(conProvincia("Misiones"))).json()).envio).toMatchObject({ gratis: true, motivo: null });
    configEnvio = { domicilioActivo: true, gratisReglas: reglaLegada({ alcance: "provincias", provincias: ["misiones"], minimo: 1500 }) };
    expect((await (await POST(conProvincia("misiones"))).json()).envio).toMatchObject({
      gratis: false,
      motivo: "bajo_minimo",
      faltante: 500,
    });
  });

  it("sin provincia y alcance por provincias: sin_ubicacion; con el envío inactivo: no disponible", async () => {
    configEnvio = { domicilioActivo: true, gratisReglas: reglaLegada({ alcance: "provincias", provincias: ["misiones"], minimo: null }) };
    expect((await (await POST(conProvincia())).json()).envio.motivo).toBe("sin_ubicacion");
    configEnvio = { domicilioActivo: false, gratisReglas: [] };
    expect((await (await POST(conProvincia("Misiones"))).json()).envio).toMatchObject({ disponible: false, motivo: "inactivo" });
  });
});

describe("POST /api/carrito/cotizar — envío gratis por localidad (change `envio-gratis-por-zona`)", () => {
  const regla = (minimo: number | null): ConfigEnvio["gratisReglas"][number] => ({
    id: "r-mdp",
    nombre: "Mar del Plata",
    minimo,
    orden: 0,
    destinos: [
      {
        tipo: "localidad",
        provinciaClave: "buenosaires",
        georefId: "0642",
        etiqueta: "Mar del Plata — Buenos Aires",
        nombreNorm: "mardelplata",
        abreviaturas: ["mdp"],
        bbox: { sur: -38.2, oeste: -57.8, norte: -37.9, este: -57.5 },
      },
    ],
  });
  const conDestino = (destino: Record<string, unknown>, items = [{ id: "1", qty: 2 }]) =>
    new Request("https://tienda.example/api/carrito/cotizar", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.51" },
      body: JSON.stringify({ items, entregaTipo: "envio", provincia: "Buenos Aires", destino }),
    });

  it("Mar del Plata sobre el mínimo: gratis; al navegador sólo viaja el mínimo final («gratisDesde»), sin la regla", async () => {
    configEnvio = { domicilioActivo: true, gratisReglas: [regla(1000)] };
    const { envio } = await (await POST(conDestino({ localidad: "Mar del Plata" }))).json();
    expect(envio).toMatchObject({ gratis: true, motivo: null, gratisDesde: 1210 });
    expect(envio).not.toHaveProperty("regla");
    expect(JSON.stringify(envio)).not.toContain("-57.8");
  });

  it("bajo el mínimo: faltante de la regla de la localidad", async () => {
    configEnvio = { domicilioActivo: true, gratisReglas: [regla(1500)] };
    const { envio } = await (await POST(conDestino({ localidad: "mdp" }))).json();
    expect(envio).toMatchObject({ gratis: false, motivo: "bajo_minimo", faltante: 500, gratisDesde: 1815 });
  });

  it("Bahía Blanca con el georefId de Mar del Plata: no aplica (el georefId del body no decide)", async () => {
    configEnvio = { domicilioActivo: true, gratisReglas: [regla(1)] };
    const { envio } = await (await POST(conDestino({ localidad: "Bahía Blanca", georefId: "0642" }))).json();
    expect(envio).toMatchObject({ gratis: false, motivo: "fuera_de_alcance" });
    expect(envio).not.toHaveProperty("gratisDesde");
  });

  it("sin localidad: sin_localidad (no promete)", async () => {
    configEnvio = { domicilioActivo: true, gratisReglas: [regla(1)] };
    const { envio } = await (await POST(conDestino({}))).json();
    expect(envio.motivo).toBe("sin_localidad");
  });

  it("carrito vacío: evalúa con la localidad del body", async () => {
    configEnvio = { domicilioActivo: true, gratisReglas: [regla(null)] };
    const { envio } = await (await POST(conDestino({ localidad: "Mar del Plata" }, []))).json();
    expect(envio).toMatchObject({ gratis: true, motivo: null });
    expect(envio).not.toHaveProperty("gratisDesde");
  });

  it("«Envío rápido» (gratisAplica apagado) en Mar del Plata con la regla cumplida: $0 con la tarifa de referencia", async () => {
    configEnvio = { domicilioActivo: true, gratisReglas: [regla(1000)], metodos: [{ ...metodoDePrueba(), gratisAplica: false }] };
    const { envio } = await (await POST(conDestino({ localidad: "Mar del Plata", cp: "7600" }))).json();
    expect(envio).toMatchObject({ gratis: true, costo: 0, metodo: { precio: 3000 } });
    configEnvio = { domicilioActivo: true, gratisReglas: [regla(1500)], metodos: [{ ...metodoDePrueba(), gratisAplica: false }] };
    const cobra = (await (await POST(conDestino({ localidad: "Mar del Plata", cp: "7600" }))).json()).envio;
    expect(cobra).toMatchObject({ gratis: false, costo: 3000, gratisDesde: 1815 });
  });
});
